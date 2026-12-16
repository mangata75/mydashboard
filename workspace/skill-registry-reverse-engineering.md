# Skill 注册记录 · reverse-engineering

- **注册时间**: 2026-10-21 12:00 (GMT+8)
- **Slug**: `reverse-engineering` (ClawHub)
- **版本**: 1.0.0
- **来源**: `clawhub.ai` 官方 registry (`origin.json` 校验)
- **安装位置**: `/root/.openclaw/workspace/skills/reverse-engineering/` (workspace 优先级最高)
- **状态**: `✓ ready` (openclaw-workspace)

## 安全审查结论 (ClawHavoc 事件后标准)

| 检查项 | 结果 |
|---|---|
| 形态 | ✅ 纯 markdown 文档型 (10 md + _meta, 无 scripts/可执行文件) |
| 恶意命令模式 (curl|sh / base64 -d / /dev/tcp / reverse-shell / exfil) | ✅ 无 |
| 敏感文件访问 (.ssh/.aws/.env/credentials) | ✅ 无 (匹配均为防御性文本) |
| 数据外泄声明 | ✅ SKILL.md 明确 "Nothing by default" + "不窃取凭据/不绕过授权/不隐藏活动" |
| 持久化边界 | ✅ 只存偏好/边界到 `~/reverse-engineering/`, 不存 secrets/凭据 |

## 功能定位

逆向二进制/API/协议/工作流: TRACE 协议 + 证据阶梯 (observed/likely/possible) + 接口地图 + 可证伪假设 + 交付模板 (brief/interface map/hypothesis ledger/repro/unknowns)。

## 与当前项目关联

- 与 WorkBuddy 逆向/TuringShieldSDK 深拆方法论高度契合 (证据阶梯 = 与 REA Evidence 分级同构)
- 触发语: 逆向/反编译/未文档化 API/协议解码/遗留系统
- 相关 skill 生态 (按需): analysis/api/architecture/bash/cybersecurity

## 治理备注

- 双通道交付: 本地 workspace 可随时删; 如需钉钉独立包可另行打包
- 更新: `openclaw skills update` / `clawhub sync`
- 卸载: `rm -rf /root/.openclaw/workspace/skills/reverse-engineering` + 重启 gateway
