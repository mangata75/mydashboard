# 安全运维记录（Security Notes）

> 长期安全运维与加固记录，跨会话复用。
> 归档于 workspace/docs/，与 scripts/security-scan-basic.sh 关联。

---

## 2026-08-13 Fail2Ban preauth 盲区修复（SSH 暴力破解绕过）

### 背景

安全扫描报告标记中风险"外联"：`51.89.42.211 → sshd`。调查确认：

- **IP 归属**：OVH 法兰克福 VPS（AS16276 OVH SAS，hostname `ns3160084.ip-51-89-42.eu`）
- **行为**：SSH root 暴力破解，分两阶段
  - **8/9 凌晨**：传统密码爆破，每波约 10 次 → 被 fail2ban 正常拦截（4 次 Ban，每波封 10 分钟）
  - **8/13 04:26-06:44**：升级为"握手即断"攻击，每 3 秒一次，持续 2h18m，累计 **2500+ 次**
    - 全部记录为 `Connection closed by authenticating user root <IP> port N [preauth]`
    - **0 条 Failed password、0 条 Accepted**（未入侵成功）
    - fail2ban **零 Found、零 Ban**（完全漏过）

### 根因（架构层）

- fail2ban sshd filter 在 `mode=normal` 下，将 `Connection closed by authenticating user ... [preauth]` 标记为 `<F-NOFAIL>`（**不计失败**）
- 算失败的版本 `mdre-ddos-other` 仅在 `mode=ddos/aggressive` 下启用
- 攻击者 8/13 切换为"握手即断"策略：不真正发送密码（不产生 `Failed password` 日志），只建立连接 → preauth 阶段断开
- 结果：2500 次攻击稀释掉所有可被 normal 模式检测的特征，绕过 fail2ban

### 修复（已完成并验证）

1. **手动封禁** 51.89.42.211（应急，10 分钟封禁后到期）
2. **sshd jail 切换 `mode = aggressive`**（`/etc/fail2ban/jail.d/sshd-local.conf`）
   - 启用 `mdre-ddos-other`：preauth 握手断开计为失败
3. **bantime 调大 600 → 604800（7 天）**
   - 原因：攻击源反复回来（8/9、8/13），10 分钟封禁形同虚设

### 验证结果

- reload OK（仅无害 `allowipv6` 警告）
- failregex 条数 22 → 32（aggressive 模式）
- `bantime=604800` 生效
- **运行中 filter 正则实测**：匹配 `Connection closed by authenticating user root 51.89.42.211 port 48946 [preauth]`，提取 IP=51.89.42.211，无 nofail 标记 → 确认算失败

### 踩坑记录（fail2ban 1.0.2）

`customfailregex` 经两种方式均验证**不生效**，最终弃用改用官方 `mode=aggressive`：

| 尝试方式 | 结果 |
|---------|------|
| jail 顶层 `customfailregex = ...` | 不生效（正则未加载） |
| filter 参数含 `\]` | 解析错误（`]` 被当参数结束符） |
| filter 参数用裸 `]` | 仍解析错误 |
| filter 参数用单引号包裹 | 语法通过但正则未加载 |

### 当前状态

- 51.89.42.211 **未手动封禁**（按用户决策等其下次攻击时由 aggressive 规则自动封禁 7 天）
- **后续待做（第 3 步根治）**：SSH 改非标端口、禁 root 密码登录、Tailscale 替代公网暴露

### 关联结论

- **同报告误报**：`openclaw-message`（95% CPU / 605MB）实为 `openclaw message send` CLI 命令的瞬时冷启动进程（Node CLI 每次发钉钉消息起新进程），非异常进程、非内存泄漏，发完即退
- **扫描脚本语义偏差**：把"外部 IP → 本机 sshd"连接标为"外联"（outbound），实际是入站攻击，方向语义需修正
- **备份**：`/tmp/fail2ban-jail.d-backup-20260813`
