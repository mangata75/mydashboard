# workbench-bridge-plugin v1.0.0

《WorkBench完整技术方案-应用层架构v2定稿》§6 的 OpenClaw 桥接层 —— **本方案对 OpenClaw 世界的唯一接触点**。

## 定位

- workbench = 任务/产物/协调主权的产品层（应用层派，路线 D）
- OpenClaw = 对话流 + L0-L3 记忆 + mode + hook 协调的引擎层
- 本插件把两者连起来，**不修改任何 OpenClaw 现有代码**

## 三个 hook

| hook | priority | 职责 | 铁律 |
|---|---|---|---|
| `agent_end` | **-100（最低，最后执行）** | 任务进度上报 → workbench touch 续期 + 心跳 | 只消费事件，不改变事件流 |
| `before_prompt_build` | -100 | 工作空间上下文注入（active task 的标题/digest/产物清单/未决问题） | 只 `appendSystemContext` 追加，预算由 workbench 侧 R2 裁剪 |
| `after_tool_call` | -100 | write/edit 类工具成功调用 → 产物自动捕获（ephemeral） | 只读结果，不拦截不阻塞；配额超限丢弃记日志 |

**不注册** `before_dispatch` / `before_tool_call`（那条链上已有 harness-guard(100) / recovery / memory-tdai-optimizer / session-mode 协作，新注册者会破坏链路）。

## 失败模式（全部静默降级）

| 故障 | 影响 |
|---|---|
| workbench 进程挂 | 注入跳过、上报放弃，OpenClaw 对话完全正常 |
| HTTP 超时（默认 2s） | 该次 hook no-op，不重试 |
| 配额超限 / M2 前缀违规 | 产物丢弃，记 debug 日志 |

## 灰度开关

配置入口：`openclaw.json` → `plugins.entries."workbench-bridge".config`

```json
{
  "plugins": {
    "allow": ["workbench-bridge", "..."],
    "entries": {
      "workbench-bridge": {
        "enabled": true,
        "config": {
          "enabled": true,
          "mode": "allowlist",
          "sessionKeys": ["agent:main:dingtalk:测试会话key"],
          "workbenchUrl": "http://127.0.0.1:3210"
        }
      }
    }
  }
}
```

- `enabled=false`（默认）：装上也不生效
- `mode=allowlist`（默认）+ 空 `sessionKeys`：对谁都不生效 —— 上线第一步先加 1 个测试会话
- `mode=all`：全量
- 一键回滚：从 `plugins.allow` 移除 `workbench-bridge` → 重启 gateway → 完全回到现状

## workbench 侧端点（本插件的依赖）

| 端点 | 对应 hook | 说明 |
|---|---|---|
| `GET /api/bridge/injection/:sessionKey` | before_prompt_build | 返回预算内注入文本（R2） |
| `POST /api/bridge/report` | agent_end | touch 续期（R3）+ 任务心跳 |
| `POST /api/bridge/artifact` | after_tool_call | 产物落 workspace_artifacts（ephemeral） |

## 部署

```bash
# 1. 拷贝到服务器扩展目录
scp -r bridge/workbench-bridge <server>:/root/.openclaw/extensions/workbench-bridge

# 2. openclaw.json plugins.allow 追加 "workbench-bridge"，entries 加配置（enabled 默认 false）

# 3. workbench 先启动（同机，端口 3210）

# 4. 重启 gateway —— 灰度验证无副作用后逐步放量
```

## 已知边界（P2 范围）

- bridge 不写任何 OpenClaw 状态（mode_state / sessions / L1-L3）
- 注入预算（总 6000 字符 / digest 2500 / 产物 8 条 / 未决问题 5）在 workbench 侧单点执行
- agent_end 上报不做 auto-park 等策略动作（避免隐式状态漂移，后续按需）
