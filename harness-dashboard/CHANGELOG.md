# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased] - 2026-10-28

### Changed（UI 统一 · A3 第一轮）
- **token 层现在真的被使用**：`src/components/workspace/*.tsx` + `ui/*.tsx` 中 **349 处硬编码 hex** 全部改为 `var(--ui-*)`；`index.css` 新增 20 个 `--ui-*` 语义变量（能指向 `--chat-*` 的一律 alias，同源）。改主题从此只改一层。
- **去紫色渐变**：`ChatPanel` 用户头像、`WorkbuddySidebar` 底部头像 `from-indigo-500 to-violet-500` → 纯 `var(--ui-accent)`；`TaskCreatePanel` 的 `purple-400/600` 交互态 → indigo。理由：WorkspaceLayout 自述规范为「品牌强调靛蓝，避免紫/青混色」。
- **圆角收敛**：4 处 `rounded-2xl`(16px) → `var(--chat-radius-lg)`(12px)。

### 回退说明
- 首轮做过的「近色合并」误改了画布底色（`#f5f5f5`→`#f4f4f5`，影响 61% 像素），已回退为独立 token（`--ui-canvas` / `--ui-bg-selected` / `--ui-border-mid` / `--ui-toggle-off`），恢复逐像素对齐。

### 验证
- `tsc && vite build` 零 TS 错误；产物 `index-nITW7GEd.css` / 368 kB JS。
- 登录态截图（1280×800、390×844）：**JS 错误 0，无横向溢出**。
- 改前后像素对比：差异 **0.096%**（1280）/ **0.296%**（390），bbox 集中在输入区与头像，其余零变化；同页 3 秒噪声底为 0.006%。
- 场景回归：专家 / 技能 / 资料库 / 工作流 四个面板切换渲染正常，0 JS 错误；输入框可输入（未真实发送消息）。

### Known
- `index.css` 里 `bg-[#111111] .markdown-body` 等选择器在构建时产生 Tailwind css-syntax 警告，**属既有问题**（本次未引入，未修改）。
- 仍存在第二套颜色来源：Tailwind 工具类 321 处（gray-131 / indigo-96 / emerald-25 / red-14 / amber-9）未走 token；字号仍有 10px(52 处)/11px(51)/xs(54)/sm(50) 四档混用。是否继续收拢待定。
- 视觉观感**未经独立评审**：本机 `image` 工具报 `UnsupportedModel`，无法读图。

## [1.3.4] - 2026-10-26

### Fixed
- **发送后不显示新对话（只有切走再切回才出现）**：服务端日志证实事件已广播（`Broadcast to session ... sent to 1 clients`），但前端 `handleChatEvent` 未把消息落到列表；任何一环（key 不匹配/事件缺失/渲染异常）都会导致「等待中消失 → 无新对话」
  - 新增**发送期间轮询兜底**：发送后每 1.5s 回源 `/messages`（与 WS 完全无关的独立通道），观察到本次发送之后的 assistant 消息即收尾；最多 40 次（~60s）
  - WS 兜底计时器不再要求 `sessionKey` 匹配（key 缺失/别名时仍会触发刷新），流式渲染本身仍按 key 过滤
  - 「等待中」状态不再由兜底刷新无条件关闭，改由「轮询观察到回复」或 `stopReason` 判定，避免回复未到动画先消失
  - 切换会话时停止轮询，防串台
- **dashboard 登录不上（重启即掉线）**：`SESSION_TOKENS` 原为纯内存，服务重启后用户保存的 URL 立刻 401
  - token 持久化到 `data/session-tokens.json`（启动加载、签发/清理时落盘、过期自动剔除）→ 重启不再踢人
  - 失效 token 不再返回裸 401：改为 `302 → /` 并清除失效 cookie，回登录页可重登（原 401 页把路径丢了，无处输入 token）
- **旧入口缓存导致白屏**：缺失的 `/assets/*`（构建哈希已变更）原会回退 `index.html`，浏览器把 HTML 当 JS 加载
  - `/assets/*` 缺失直接 404；`index.html` 加 `Cache-Control: no-store`；哈希资源 `immutable` 长缓存

### Added
- `window.__chatDiag` 补充 WS 事件记录（`ws:chat|ws:status` + `evKey/curKey/match/runId`），发送期间可定位「事件是否到、key 是否匹配」

### Technical
- 改动文件：`server.mjs` / `src/stores/chatStore.ts`
- 构建：`index-Cw7JTdY-.js`（360.04 kB）；备份 `*.bak-20261026-11xx` / `chatStore.ts.bak-*-v2`
- 实证：签发 token → 重启 → 同 token 仍 200；缺失 asset → 404；入口 `no-store`；`/messages` 热路径 70ms（轮询 1.5s 成本可忽略）；e2e 当前 31 条、`authoritative:true`

## [1.3.3] - 2026-10-26

### Fixed
- **发消息瞬间「上文 AI 回复消失，回复完又全回来」**：`refreshMessages` 原先无条件用远端结果整体替换本地 `messages`，而服务端存在多种「200 + 空/不完整」的合法返回（会话未初始化、transcript 未落盘、跨链聚合瞬时不全）。任意一次晚到/空/缩水的刷新都会抹掉本地历史
  - 刷新加请求序号：只采纳最后一次请求的响应；响应回来时若已切换会话则丢弃（防串台覆盖）
  - 非权威响应（`authoritative:false` 或带 `error`）一律不动本地，不再清屏
  - 远端为空但本地有内容 → 不覆盖
  - 远端条数比本地少 → 视为不完整快照，取并集（transcript 只增不减），绝不缩小
  - 发送中 → 以远端为主序合并本地未落盘的乐观/流式消息（按 role+正文去重，流式片段与最终全文按前缀视为同一条）
- **跨会话事件污染刷新计时器**：订阅本会话期间仍会收到钉钉等其它会话的 `session.message/status`（WS 采样实证），原先会重置静默计时器触发无谓刷新 → 现按 `sessionKey` 过滤，且仅在本会话 `sending` 时启动兜底刷新
- **服务端聚合丢链兜底**：workbench 聚合结果若少于「当前 transcript」，说明链条读取不全 → 以当前 transcript 为准做并集，并打印 `aggregate incomplete` 告警
- **transcript 未落盘瞬时读空**：`/messages` 在文件缺失时先做 ~120ms 短重试，仍未命中则返回 `authoritative:false` + `reason`
- **渲染健壮性**：消息 key 加入 `role/id`（防替换时 DOM 复用错乱）；`content` 非数组时归一化，避免 `.filter` 抛错导致整列表崩溃

### Added
- `window.__chatDiag` 诊断环（最近 40 次 messages 变更：tag/条数/末条角色/远端条数/原因），复现问题时可直接在控制台导出

### Technical
- 改动文件：`server.mjs` / `src/stores/chatStore.ts` / `src/server/api.ts` / `src/components/workspace/ChatPanel.tsx`
- 备份：`*.bak-20261026-1101` 可回退；新构建 `index-BGRhGOJ8.js`（359.66 kB）
- 实证：`/messages` 对不存在空间返回 `authoritative:false, reason:session-uninitialized`；e2e 连续三轮发送 25→27 条、assistant 内容零重复、聚合日志无 incomplete

## [1.3.2] - 2026-10-08

### Fixed
- **workbench 空间历史丢失（test-A/空间A-改）**：9/29 迁移把 workspaces.json 的 sessionKey 改为 `agent:main:workbench:{name}`，但 gateway sessions.json 未创建对应会话（迁移后未发消息），`resolveSessionRef` 返回 sessionId=null → 前端显示空历史
  - `resolveSessionRef` 增加 workbench legacy 回退：workbench key 未在 sessions.json 时，查 workspaces.json 旧 id → 旧 workspace key 反查 sessionId
  - `findLegacyWorkspaceKey` 大小写不敏感匹配
- **gateway sessionKey 小写归一化导致新旧会话分离**：空间名含大写（test-A）时，gateway 建 `agent:main:workbench:test-a`（小写）新会话，与旧历史（legacy）分离——读取各见一半
  - messages 端点 workbench 分支改为**多链聚合**：合并 legacy 旧链 + workbench 当前链（含小写变体）的当前 transcript + .reset 历史，去重排序
  - 前端 `switchToSession` 对 workbench key 统一小写归一化（与 gateway 行为对齐）；WorkbuddySidebar isCur 判断同步

### Technical
- 改动文件：server.mjs / src/stores/chatStore.ts / src/components/workspace/WorkbuddySidebar.tsx
- 备份：`*.bak-20261008-1416`（server.mjs）、`*.bak-20261008-1422`（前端）可回退
- 实证：test-A 历史恢复 44 条（旧 40 + 新 4，大小写访问一致）；空间A-改 22 条；test11111/测试/e2e 回归无影响

## [1.3.1] - 2026-09-17

### Changed
- **构建产物统一到 projects 版自包含**：server.mjs `DIST_DIR` 从 `/root/.openclaw/workspace/harness-dashboard/dist` 改为 `/root/projects/harness-dashboard/dist`
  - 消除「源码在 projects、dist 在 workspace、服务跨目录读」的脆弱链路（8/26-27 两次故障根因）
  - 源码 + 构建 + 服务三合一，以 projects 版为唯一事实源；后续构建无需再同步 workspace 版

## [1.3.0] - 2026-09-07

### Added
- **专家/专家团整合到「新建任务」+「会话框」**（去掉独立「工作台」栏目）
  - 新建任务 / 会话框左下角专家下拉 → 真实专家包（test-case-designer 单专家 / api-test-squad 团队）
  - 发送时携带 expertPack + expertMode，编排由 orchestrator.js 程序化生成（非软约束）
- **程序化编排注入**（server.mjs `/api/sessions/:ref/send`）
  - 检测 expertPack → `await import()` orchestrator → `orchestrate()` 生成 run_id/taskId + `buildExecutionPlan()` 结构化动作 → 注入消息（失败不阻断发送）
  - 审计落盘 `logs/orchestration/<run_id>.jsonl`
- **统一「工作区」**（侧边栏 + SpacesPanel 单组，不再分旧空间/工作台两组）
  - `/api/workbench/spaces` 合并返回 workbench 空间 + legacy 旧空间（kind/sessionKey）
  - 会话 key：旧空间 `agent:main:workspace:{id}`（历史保留）/ 新空间 `agent:main:workbench:{name}`
- **工作台历史可见**：`/api/sessions/:ref/messages` 对 workbench 会话合并 `.reset` 历史（与旧空间同机制）
- **新建/删除统一新路径**：POST `/api/workbench/spaces`（创建）；DELETE `/api/workbench/spaces/:name`（workbench 归档 + legacy 删记录）
- **会话框空间选择器**：左下角合并 workbench 空间（e2e/test-loop 可切换）
- **空间三点删除菜单**：侧边栏所有空间（含 workbench）三点 → 删除 → 归档 + 前端即时移除
- **专家多级菜单**：会话框专家下拉 1/2/3 级 **右侧 flyout**（单个专家 / 专家团 / 成员），纯文字 + 箭头 ▸，flyout 自适应宽度（`min-w-[11rem] whitespace-nowrap`）
- **聊天气泡**：自己的消息改为白色背景 + 黑色字体

### Fixed
- 侧边栏点击 workbench 空间误用 `switchSession`（参数被当 workspaceId → 「工作空间不存在」+ 历史不显示）→ 改用 `switchToSession`
- 侧边栏三点菜单 `left-full` 超出 w-48 导致横向滑块 + 菜单被裁剪 → 改 `right-0 top-full`（当前栏位内展示）
- 专家 flyout 第二/三级向下展开超出屏幕底部 → 改 `bottom-0`（向上展开）
- 工作区数量统计 4→6（`workspaces.length` 未计入 workbench 空间）

### Technical
- 新增 `src/hooks/useExpertPacks.ts`（真实专家包 + expertPackMeta）
- chatStore `sendMessage` 扩展 opts：expertPack / expertMode / spaceName
- `WorkbuddySidebar` / `SpacesPanel` / `ChatPanel` / `TaskCreatePanel` 接入真实专家包与统一空间列表
- 备份：`*.bak-20260907-110153`（改前快照可回退）

## [1.2.0] - 2026-09-04

### Added
- **工作台（Workbench）面板** - 把真实专家团能力（/root/workbench/）接入 dashboard UI
  - 空间管理：列出 spaces/、新建空间（建目录+初始化）、删除→异步归档到 archive/
  - 专家清单：动态读 experts/*/plugin.json（真实专家/团队包，含成员/编排声明）
  - 空间内专家配置：勾选专家入团 → 写 spaces/<name>/team.json
  - 空间任务查看：递归列出任务产出文件 + 文件内容读取
  - 空间内对话入口：绑定 agent:main:workbench:<space> 会话 → 切入 chat（可编排专家团）
- **Workbench API**（server.mjs + api.ts）
  - GET /api/workbench/experts - 专家包清单
  - GET/POST /api/workbench/spaces - 空间列表/创建
  - DELETE /api/workbench/spaces/:name - 异步归档
  - GET /api/workbench/spaces/:name/tasks - 任务列表（递归产出文件）
  - GET /api/workbench/spaces/:name/file?path= - 读空间文件（防路径穿越）
  - GET/POST /api/workbench/space-team?space= - 读写空间专家配置
- 侧边栏新增"工作台"导航 + scene 接线

### Technical
- 新增 WorkbenchPanel 组件（src/components/workspace/WorkbenchPanel.tsx）
- server.mjs 扩展 fs import（mkdirSync/renameSync/writeFileSync）
- 与真实 workbench 打通：空间/专家/产出均读 /root/workbench/（非假数据）

## [1.1.1] - 2026-05-17

### Fixed
- **关键修复**: 会话列表无法显示历史记录问题
  - `getSessions()` 从 sessions.json 动态读取 sessionId，移除硬编码
  - messages API 从 sessions.json 动态获取正确的 sessionId
  - 移除 `sessions.ts` 中过期的硬编码 sessionId
  - 根因：三处 sessionId 不一致（`965be3ee...` vs `9bd3a861...` vs 实际值）

### Changed
- Dashboard 不再硬编码 sessionId，全部从 sessions.json 动态获取
- 支持自动适应 session ID 变化（如会话重置后）

## [1.1.0] - 2026-05-13

### Added
- WebSocket 实时消息推送 - 实现双向通信，消息实时送达
- 断线自动重连（最多 5 次）- 指数退避策略，提升连接稳定性
- HTTP 轮询降级策略 - WebSocket 不可用时自动切换轮询模式
- 消息状态指示器 - 支持发送中/已发送/已读/错误四种状态
- 自动滚动 + "跳转到最新"按钮 - 新消息自动滚动，用户滚动时显示跳转按钮
- 连接状态显示组件 - 实时显示 WebSocket 连接状态

### Changed
- 重构 ChatPanel 为实时消息面板 - 集成 WebSocket 连接和消息状态管理
- 优化消息缓存管理 - 自动清理超过 100 条消息，支持去重

### Technical
- 新增 MessageCache 模块 (`src/server/messageCache.mjs`) - 内存消息缓存，支持 TTL 和自动清理
- 新增 WebSocketServer 模块 (`src/server/websocket.mjs`) - WebSocket 服务器实现
- 新增 GatewayEventHandler 模块 (`src/server/gatewayEventHandler.mjs`) - Gateway 事件处理
- 新增 useRealtimeChat hook (`src/hooks/useRealtimeChat.ts`) - WebSocket 连接管理
- 新增 useAutoScroll hook (`src/hooks/useAutoScroll.ts`) - 自动滚动逻辑
- 新增 Zustand chatStore (`src/stores/chatStore.ts`) - 消息状态管理
- 新增 ConnectionStatus 组件 (`src/components/ui/ConnectionStatus.tsx`) - 连接状态 UI

### Fixed
- 修复 Lucide 图标 title 属性不支持问题
- 修复 TypeScript 类型索引错误
- 修复 ESLint case 块词法声明问题
- 清理未使用变量

## [1.0.0] - 2026-05-12

### Added
- Initial release
- Dashboard 基础框架
- 会话列表组件
- 消息历史展示
- Gateway 集成
- Vite + React + TypeScript 构建配置
- TailwindCSS 样式系统
- Radix UI 组件库集成