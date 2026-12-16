# WorkBuddy AI 工作台

一个仿照 WorkBuddy 架构构建的 AI 工作台，包含四大核心系统：

- **网关系统** — 提示词增强管线 + 专家路由 + 知识库检索 + 记忆注入
- **任务系统** — 任务 CRUD + 状态流转 + 依赖管理 + 统计
- **专家系统** — 专家管理 + 关键词匹配路由 + 激活流程
- **知识库系统** — 文档管理 + TF-IDF 索引 + 倒排索引检索

## 快速启动

```bash
cd workbench

# 安装依赖
npm install

# 启动服务
node server.js

# 打开浏览器
# http://127.0.0.1:3210
```

## 配置 LLM

不配置 API Key 时自动进入模拟模式，可测试所有系统功能。

配置真实 LLM（OpenAI 兼容）：

```bash
export LLM_API_KEY="sk-..."
export LLM_API_BASE="https://api.openai.com/v1"
export LLM_MODEL="gpt-4o"
```

或在 Web 界面点击右上角齿轮图标配置。

## API 端点

| 模块 | 方法 | 路径 | 说明 |
|------|------|------|------|
| 对话 | POST | /api/chat/chat | 发送消息（核心入口） |
| 对话 | GET | /api/chat/conversations | 会话列表 |
| 对话 | GET | /api/chat/conversations/:id | 会话历史 |
| 对话 | POST | /api/chat/memories | 写入记忆 |
| 网关 | GET | /api/chat/gateway/status | 网关状态 |
| 任务 | POST | /api/tasks | 创建任务 |
| 任务 | GET | /api/tasks | 任务列表 |
| 任务 | GET | /api/tasks/:id | 获取任务 |
| 任务 | PUT | /api/tasks/:id | 更新任务 |
| 任务 | DELETE | /api/tasks/:id | 删除任务 |
| 任务 | POST | /api/tasks/:id/dependencies | 添加依赖 |
| 专家 | POST | /api/experts | 创建专家 |
| 专家 | GET | /api/experts | 专家列表 |
| 专家 | POST | /api/experts/route | 路由测试 |
| 专家 | POST | /api/experts/seed | 创建预置专家 |
| 知识库 | POST | /api/knowledge/documents | 创建文档 |
| 知识库 | GET | /api/knowledge/documents | 文档列表 |
| 知识库 | POST | /api/knowledge/search | 搜索知识 |
| 知识库 | GET | /api/knowledge/stats | 知识库统计 |
| 知识库 | POST | /api/knowledge/rebuild | 重建索引 |
| 系统 | GET | /api/system/config | 获取配置 |
| 系统 | PUT | /api/system/config | 更新配置 |

## 项目结构

```
workbench/
├── server.js                    # 主入口
├── package.json
├── src/
│   ├── config/index.js          # 配置管理
│   ├── db/
│   │   ├── connection.js        # SQLite 连接
│   │   └── schema.js           # 数据库表结构
│   ├── gateway/                 # 网关系统
│   │   ├── index.js             # 网关主模块（调度核心）
│   │   ├── promptEnhancer.js    # 提示词增强管线
│   │   ├── router.js            # 专家路由器
│   │   └── contextManager.js    # 上下文管理器
│   ├── tasks/
│   │   └── taskManager.js       # 任务管理器
│   ├── experts/
│   │   └── expertManager.js    # 专家管理器
│   ├── knowledge/
│   │   ├── knowledgeManager.js  # 知识库管理器
│   │   ├── indexer.js           # 索引器（分块+TF-IDF）
│   │   └── retriever.js         # 检索器
│   ├── llm/
│   │   └── client.js            # LLM 客户端（OpenAI兼容）
│   └── api/
│       └── routes.js            # API 路由层
├── public/                      # 前端
│   ├── index.html
│   ├── css/style.css
│   └── js/app.js
└── data/
    └── workbench.db             # SQLite 数据库
```

## 技术栈

- **后端**: Node.js 22 + Express + better-sqlite3
- **前端**: 原生 HTML/CSS/JS（无框架）
- **数据库**: SQLite
- **LLM**: OpenAI 兼容 API
