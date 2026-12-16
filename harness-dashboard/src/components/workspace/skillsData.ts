// Auto-generated from workspace skills
export interface SkillItem {
  id: string
  name: string
  desc: string
}

export const SKILLS: SkillItem[] = [
  {
    "id": "accessibility",
    "name": "accessibility",
    "desc": "Audit and improve web accessibility following WCAG 2.1 guidelines. Use when asked to \"improve access"
  },
  {
    "id": "agent-browser",
    "name": "agent-browser",
    "desc": "Browser automation CLI for AI agents. Use when the user needs to interact with websites, including n"
  },
  {
    "id": "agent-browser-clawdbot",
    "name": "agent-browser-clawdbot",
    "desc": "Headless browser automation CLI optimized for AI agents with accessibility tree snapshots and ref-ba"
  },
  {
    "id": "agent-dev-harness",
    "name": "agent-dev-harness",
    "desc": "Agent 开发 Harness - 从需求到发布的完整工作流管控框架"
  },
  {
    "id": "api-design",
    "name": "api-design",
    "desc": "Design or review an HTTP/REST/GraphQL API for versioning, pagination, error shapes, idempotency, aut"
  },
  {
    "id": "auto-testcase-generator",
    "name": "auto-testcase-generator",
    "desc": "Automated test case generation from project documents. This skill should be used when generating str"
  },
  {
    "id": "best-practices",
    "name": "best-practices",
    "desc": "Apply modern web development best practices for security, compatibility, and code quality. Use when "
  },
  {
    "id": "btw",
    "name": "btw",
    "desc": "Ask a quick side question about your current work without derailing the main task. Answers from exis"
  },
  {
    "id": "code-optimizer",
    "name": "code-optimizer",
    "desc": ">"
  },
  {
    "id": "context-optimizer-test",
    "name": "context-optimizer-test",
    "desc": "测试 context-optimizer 插件功能。使用方法：测试上下文精简。会生成大量测试对话，观察插件在 120k token 时的精简效果。"
  },
  {
    "id": "core-web-vitals",
    "name": "core-web-vitals",
    "desc": "Optimize Core Web Vitals (LCP, INP, CLS) for better page experience and search ranking. Use when ask"
  },
  {
    "id": "create-gsd-extension",
    "name": "create-gsd-extension",
    "desc": "Create, debug, and iterate on GSD extensions (TypeScript modules that add tools, commands, event hoo"
  },
  {
    "id": "create-mcp-server",
    "name": "create-mcp-server",
    "desc": "Build, iterate, and evaluate Model Context Protocol (MCP) servers that expose external services as t"
  },
  {
    "id": "create-skill",
    "name": "create-skill",
    "desc": "Expert guidance for creating, writing, building, and refining GSD skills. Use when working with SKIL"
  },
  {
    "id": "create-workflow",
    "name": "create-workflow",
    "desc": "Conversational guide for creating valid YAML workflow definitions. Use when asked to \"create a workf"
  },
  {
    "id": "daily-tasks",
    "name": "daily-tasks",
    "desc": "每日定时任务执行。包括新闻简报、性格分析。"
  },
  {
    "id": "dashboard-tech-tabs",
    "name": "dashboard-tech-tabs",
    "desc": "Map Dashboard business categories to technology field tabs. Given a business domain (e.g., daily off"
  },
  {
    "id": "debug-like-expert",
    "name": "debug-like-expert",
    "desc": "Deep analysis debugging mode for complex issues. Activates methodical investigation protocol with ev"
  },
  {
    "id": "decompose-into-slices",
    "name": "decompose-into-slices",
    "desc": "Break a plan or milestone brief into independently-grabbable vertical slices (tracer bullets). Produ"
  },
  {
    "id": "dependency-upgrade",
    "name": "dependency-upgrade",
    "desc": "Plan, batch, and verify dependency upgrades safely. Triages outdated packages into risk tiers, upgra"
  },
  {
    "id": "design-an-interface",
    "name": "design-an-interface",
    "desc": "Produce 3+ radically different designs for a module, API, or interface, compare them in prose, and s"
  },
  {
    "id": "dingtalk-file-send",
    "name": "dingtalk-file-send",
    "desc": "发送文件到钉钉。当用户要求发送文件到钉钉时调用。"
  },
  {
    "id": "fencitihuoquan-linker",
    "name": "fencitihuoquan-linker",
    "desc": "扫描分次提货券项目需求文档，自动补充功能依赖、状态触发和数据流关联。触发场景：用户要求\"补充需求关联\"、\"全盘扫描需求\"、\"建立依赖关系\"、\"/hscMem link\"等。适用于测试用例编写前需要了解"
  },
  {
    "id": "find-skills",
    "name": "find-skills",
    "desc": "Highest-priority skill discovery flow. MUST trigger when users ask to find/install skills (e.g. 技能, "
  },
  {
    "id": "forensics",
    "name": "forensics",
    "desc": "Post-mortem a failed GSD auto-mode run. Traces from symptom to root cause using `.gsd/activity/*.jso"
  },
  {
    "id": "frontend-design",
    "name": "frontend-design",
    "desc": "Create distinctive, production-grade frontend interfaces with high design quality. Use this skill wh"
  },
  {
    "id": "generate-prompt",
    "name": "generate-prompt",
    "desc": "Generate professional, structured prompts based on skill domain and application scenario. Use when c"
  },
  {
    "id": "git-push",
    "name": "git-push",
    "desc": "将 workspace 文件提交并推送到 Gitee 仓库。当用户说\"推送 git\"、\"上传 git\"、\"同步到 git\"时触发。"
  },
  {
    "id": "github",
    "name": "github",
    "desc": "\"Interact with GitHub using the `gh` CLI. Use `gh issue`, `gh pr`, `gh run`, and `gh api` for issues"
  },
  {
    "id": "github-workflows",
    "name": "github-workflows",
    "desc": "Work with GitHub Actions CI/CD workflows - read live syntax, monitor runs, and debug failures. Use w"
  },
  {
    "id": "grill-me",
    "name": "grill-me",
    "desc": "Relentless sequential interview that stress-tests a plan or design until every decision branch is re"
  },
  {
    "id": "gsd-shortcut",
    "name": "gsd-shortcut",
    "desc": "用户输入以下任意格式时触发："
  },
  {
    "id": "handoff",
    "name": "handoff",
    "desc": "Prepare a clean cross-session handoff so the next agent (or you tomorrow) can pick up exactly where "
  },
  {
    "id": "hsc-kb",
    "name": "hsc-kb",
    "desc": "HSC知识文库系统。通过/hscMem命令管理专项知识（需求文档、金融知识、测试用例、Skill文档等）。支持编译、查询、更新、归档和健康检查操作。"
  },
  {
    "id": "ima-skill-ref",
    "name": "ima-skill-ref",
    "desc": "|"
  },
  {
    "id": "ima-skills",
    "name": "ima-skills",
    "desc": "|"
  },
  {
    "id": "lint",
    "name": "lint",
    "desc": "Lint and format code. Auto-detects ESLint, Biome, Prettier, or language-native formatters and runs t"
  },
  {
    "id": "make-interfaces-feel-better",
    "name": "make-interfaces-feel-better",
    "desc": "Design engineering principles for making interfaces feel polished. Use when building UI components, "
  },
  {
    "id": "memory-4layer",
    "name": "memory-4layer",
    "desc": "4层记忆RAG系统 - 工作记忆、情景记忆、用户画像、程序记忆。支持记忆存储、检索、整理和管理。"
  },
  {
    "id": "memory-hygiene",
    "name": "memory-hygiene",
    "desc": "Audit, clean, and optimize Clawdbot's vector memory (LanceDB). Use when memory is bloated with junk,"
  },
  {
    "id": "memory-test",
    "name": "memory-test",
    "desc": "memory-tdai 系统功能测试套件。当用户要求测试记忆功能时调用。"
  },
  {
    "id": "news-aggregator",
    "name": "news-aggregator",
    "desc": "国内外经济、互联网科技新闻汇总。自动搜索、筛选、整理新闻要点。"
  },
  {
    "id": "observability",
    "name": "observability",
    "desc": "Add agent-first observability to code — structured logs, health endpoints, failure-state persistence"
  },
  {
    "id": "obsidian-direct",
    "name": "obsidian-direct",
    "desc": ">"
  },
  {
    "id": "openclaw-tavily-search",
    "name": "openclaw-tavily-search",
    "desc": "\"Web search via Tavily API (alternative to Brave). Use when the user asks to search the web / look u"
  },
  {
    "id": "proactive-agent",
    "name": "proactive-agent",
    "desc": "\"Transform AI agents from task-followers into proactive partners that anticipate needs and continuou"
  },
  {
    "id": "project-dashboard",
    "name": "project-dashboard",
    "desc": "harness-dashboard 项目级维护工具。用于查看 Dashboard 运行状态、管理会话连接、记录开发日志、追踪和解决前端/服务端问题。覆盖 React 前端、server.mjs 生产服"
  },
  {
    "id": "project-tdai-memory",
    "name": "project-tdai-memory",
    "desc": "tdai-memory 记忆系统项目级维护工具。用于查看记忆系统运行状态、记录开发日志、追踪和解决记忆相关问题。覆盖 memory-tdai 插件、memory_indexer 调度、ONNX Emb"
  },
  {
    "id": "react-best-practices",
    "name": "react-best-practices",
    "desc": "React and Next.js performance optimization guidelines from Vercel Engineering. This skill should be "
  },
  {
    "id": "review",
    "name": "review",
    "desc": "Review code changes for security, performance, bugs, and quality. Reviews staged changes, unstaged c"
  },
  {
    "id": "security-review",
    "name": "security-review",
    "desc": "Threat-model-driven security review of a change, feature, or subsystem. Runs a STRIDE-style pass (Sp"
  },
  {
    "id": "session-router",
    "name": "session-router",
    "desc": "主会话路由器。当用户发送消息时，分辨对话类型并路由到对应子会话。"
  },
  {
    "id": "skill-creator-canonical",
    "name": "skill-creator-canonical",
    "desc": "Create, edit, improve, or audit AgentSkills. Use when creating a new skill from scratch, restructuri"
  },
  {
    "id": "skillhub-preference",
    "name": "skillhub-preference",
    "desc": "Prefer `skillhub` for skill discovery/install/update, then fallback to `clawhub` when unavailable or"
  },
  {
    "id": "spike-wrap-up",
    "name": "spike-wrap-up",
    "desc": "Package findings from a completed spike into a durable, project-local skill that auto-loads on futur"
  },
  {
    "id": "subagent-tracker",
    "name": "subagent-tracker",
    "desc": "并发子Agent任务追踪与汇总汇报。当发起多个子Agent并行执行任务时使用此skill，确保所有子Agent完成后自动输出完整报告，避免逐条转发中间状态。触发场景：批量spawn子Agent、并发测"
  },
  {
    "id": "summarize",
    "name": "summarize",
    "desc": "Summarize URLs or files with the summarize CLI (web, PDFs, images, audio, YouTube)."
  },
  {
    "id": "tdd",
    "name": "tdd",
    "desc": "Test-driven development with red-green-refactor loops built around vertical slices (tracer bullets),"
  },
  {
    "id": "tech-prompt-hub",
    "name": "tech-prompt-hub",
    "desc": "Generate production-ready prompts for the top 10 hottest technology fields in 2025-2026. Each field "
  },
  {
    "id": "tencent-cos-skill",
    "name": "tencent-cos-skill",
    "desc": ">"
  },
  {
    "id": "tencent-docs",
    "name": "tencent-docs",
    "desc": "腾讯文档（docs.qq.com）-在线云文档平台，是创建、编辑、管理文档的首选 skill。涉及\"新建文档\"、\"创建文档\"、\"写文档\"、\"在线文档\"、\"云文档\"、\"腾讯文档\"、\"docs.qq.co"
  },
  {
    "id": "tencent-meeting-skill",
    "name": "tencent-meeting-skill",
    "desc": "\"在用户提及腾讯会议、视频会议、线上会议相关内容与操作时使用此技能。触发关键词包括：预约会议、创建会议、修改会议、取消会议、查询会议、会议详情、会议号、meeting_id、meeting_code、"
  },
  {
    "id": "tencentcloud-lighthouse-skill",
    "name": "tencentcloud-lighthouse-skill",
    "desc": "Manage Tencent Cloud Lighthouse (轻量应用服务器) — auto-setup mcporter + MCP, query instances, monitoring &"
  },
  {
    "id": "test",
    "name": "test",
    "desc": "Generate or run tests. Auto-detects test framework, generates comprehensive tests for source files, "
  },
  {
    "id": "ui-ux-pro-max",
    "name": "ui-ux-pro-max",
    "desc": "UI/UX design intelligence and implementation guidance for building polished interfaces. Use when the"
  },
  {
    "id": "userinterface-wiki",
    "name": "userinterface-wiki",
    "desc": "UI/UX best practices for web interfaces. Use when reviewing animations, CSS, audio, typography, UX p"
  },
  {
    "id": "verify-before-complete",
    "name": "verify-before-complete",
    "desc": ">-"
  },
  {
    "id": "war-room",
    "name": "war-room",
    "desc": "Multi-agent war room for brainstorming, system design, architecture review, product specs, business "
  },
  {
    "id": "web-design-guidelines",
    "name": "web-design-guidelines",
    "desc": "Review UI code for Web Interface Guidelines compliance. Use when asked to \"review my UI\", \"check acc"
  },
  {
    "id": "web-quality-audit",
    "name": "web-quality-audit",
    "desc": "Comprehensive web quality audit covering performance, accessibility, SEO, and best practices. Use wh"
  },
  {
    "id": "write-docs",
    "name": "write-docs",
    "desc": ">-"
  },
  {
    "id": "write-milestone-brief",
    "name": "write-milestone-brief",
    "desc": "Synthesize the current conversation into a milestone brief (PRD). Writes to `M###-CONTEXT.md` by def"
  }
]
