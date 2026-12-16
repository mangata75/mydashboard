# 三框架架构对比分析

> 生成时间：2026-04-14
> 分析对象：Hermes Agent、Claude Code、OpenClaw

---

## 一、核心架构对比

| 维度 | Hermes Agent | Claude Code | OpenClaw |
|------|-------------|-------------|----------|
| 架构模式 | 父子层级 + delegate_task | Coordinator + Worker 分层 | main → orchestrator → leaf 三层 |
| 并行方式 | ThreadPoolExecutor (max 3) | StreamingToolExecutor 抢跑并发 | Push-based 异步回传 |
| 上下文隔离 | skip_context + skip_memory | Fork 继承缓存 + 隔离探索 | spawnDepth + controlScope |
| 结果回传 | 结构化 JSON | `<task-notification>` XML | frozenResultText 推送 |
| 权限控制 | 工具黑名单 | 四层递进权限链 | tool-policy allow/deny |
| 深度限制 | MAX_DEPTH = 2 | 无明确限制 | maxSpawnDepth 可配置 |
| 缓存机制 | 无特殊设计 | 静态/动态分段缓存 | 无特殊设计 |

---

## 二、各框架优点

### Hermes Agent

- **子代理隔离彻底**：`skip_context_files=True` + `skip_memory=True`，中间过程不污染父对话
- **权限控制严格**：`DELEGATE_BLOCKED_TOOLS` 硬编码阻止递归委托、用户交互、记忆写入
- **资源管理完善**：独立迭代预算、30秒心跳防超时、结束后主动清理
- **结果回传标准化**：status、summary、tokens、tool_trace 结构化 JSON

### Claude Code

- **Prompt Cache 分段设计**：静态段（系统身份）+ 动态段（Git 状态），缓存命中率极高，节省 ~10% token
- **per-invocation 并发判断**：`isConcurrencySafe(input)` 按参数粒度决定并发，而非工具类型一刀切
- **四层权限链**：Config Rules → Tool checkPermissions → Classifier（小模型判断）→ Interactive UI
- **遥测 UX 信号**：追踪用户诅咒频率、"continue" 输入次数作为停滞预警

### OpenClaw

- **三层角色系统**：main → orchestrator → leaf，leaf 自动禁止继续 spawn
- **Push-based 回传**：spawn 后无需轮询，结果自动推送
- **插件系统全覆盖**：30+ 种 Hook，工具/渠道/Provider/HTTP 路由均可扩展
- **记忆系统完整**：向量 + 文本混合检索，增量同步

---

## 三、各框架缺点

| 框架 | 主要缺点 |
|------|----------|
| Hermes | 同步架构限制扩展性；MAX_DEPTH=2 过严；全局状态管理有风险 |
| Claude Code | 单文件巨型化（QueryEngine 46K 行）；Fork 深度无限制；模型单点依赖 |
| OpenClaw | 子代理结果传递复杂；配置项过多；Hooks 类型系统庞大 |

---

## 四、OpenClaw 可借鉴的优化项

### 高优先级（建议实施）

| 来源 | 优化项 | 说明 |
|------|--------|------|
| Claude Code | **静态/动态分段缓存** | 将稳定系统提示与易变上下文分离，缓存命中率提升 ~10% |
| Claude Code | **per-invocation 并发判断** | `isConcurrencySafe(input)` 按参数决定并发，而非工具类型一刀切 |
| Claude Code | **结论 XML 回传** | 子 Agent 只回传提炼结论，不复制全部历史，减少上下文污染 |
| Hermes | **工具黑名单机制** | 硬编码阻止递归委托、用户交互等危险操作，防止权限提升 |
| Hermes | **心跳机制** | 子 Agent 执行时定期 touch 父会话，防止 Gateway 空闲超时 |
| Hermes | **结构化结果返回** | 标准 JSON（status、summary、tokens、tool_trace），便于审计 |

### 中优先级（可选实施）

| 来源 | 优化项 | 说明 |
|------|--------|------|
| Claude Code | **四层权限链** | Config → Tool → Classifier（小模型判断）→ UI，比纯规则更灵活 |
| Claude Code | **遥测 UX 预警** | 诅咒频率、"continue" 次数作为行为质量前置信号 |
| Hermes | **凭证租约机制** | 子 Agent 使用临时凭证，执行完毕自动释放 |
| Hermes | **迭代预算独立** | 子代理拥有独立迭代预算（默认50），不占用父代理额度 |

### 低优先级（长期优化）

| 来源 | 优化项 | 说明 |
|------|--------|------|
| Claude Code | **Feature Flag 编译消除** | 未发布功能不入生产包，迭代与发布解耦 |
| Claude Code | **ToolSearch 按需加载** | 非核心工具延迟加载，减少 token 膨胀 |
| Hermes | **进度回调标准化** | CLI 树形显示 + Gateway 批量汇总 |

---

## 五、实施建议

### Phase 1：子代理增强（1-2周）

1. 引入工具黑名单机制（参考 Hermes `DELEGATE_BLOCKED_TOOLS`）
2. 标准化子代理结果返回格式（JSON + tool_trace）
3. 添加心跳机制防止 Gateway 超时

### Phase 2：缓存优化（2-3周）

1. 实现 Prompt 静态/动态分段
2. 引入 per-invocation 并发判断
3. 子代理结论回传改用精简格式

### Phase 3：权限与遥测（长期）

1. 四层权限链（引入小模型 Classifier）
2. 遥测 UX 预警指标
3. Feature Flag 机制

---

## 六、详细分析来源

- Hermes Agent：https://github.com/NousResearch/HerMES-Agent
- Claude Code：Gitee 搜索 Claude-Code-Source-Leaked-Backup
- OpenClaw：~/.openclaw 源码 + https://github.com/openclaw/openclaw

---

*生成时间：2026-04-14 10:42*
*分析方式：3 个子 Agent 并行分析*
