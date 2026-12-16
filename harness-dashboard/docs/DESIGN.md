# Harness Dashboard - 技术设计文档

## 1. 架构概述

### 1.1 整体架构

采用 **SPA（单页应用）** 架构，纯前端静态部署，无需后端服务。

```
┌─────────────────────────────────────────────────────────┐
│                    Browser (SPA)                        │
├─────────────────────────────────────────────────────────┤
│  React App                                              │
│  ├── Router (React Router)                              │
│  ├── State Management (Zustand / React Context)         │
│  └── Components                                         │
│      ├── FlowDiagram (流程图)                            │
│      ├── GateCard (Gate 卡片)                           │
│      ├── TaskList (任务列表)                             │
│      └── StatusViewer (状态查看器)                       │
├─────────────────────────────────────────────────────────┤
│  Data Layer                                             │
│  ├── 状态文件解析器 (Markdown Parser)                    │
│  └── 数据缓存层                                          │
└─────────────────────────────────────────────────────────┘
```

### 1.2 数据流

```
.harness/ 目录 → 文件读取 → 解析器 → React State → UI 渲染
                     ↑
                  定时刷新/手动刷新
```

---

## 2. 技术选型

### 2.1 核心技术栈

| 技术 | 版本 | 选型理由 |
|------|------|----------|
| **React** | 18.x | 主流前端框架，组件生态丰富，适合单页应用 |
| **TypeScript** | 5.x | 类型安全，提升代码质量和可维护性 |
| **Vite** | 5.x | 快速开发体验，原生 ESM 支持，Live Reload |
| **Tailwind CSS** | 3.x | 原子化 CSS，快速原型开发，易于定制 |

### 2.2 辅助库

| 库 | 用途 | 版本 |
|----|------|------|
| `react-router-dom` | 客户端路由 | 6.x |
| `zustand` | 轻量状态管理 | 4.x |
| `marked` | Markdown 解析 | 12.x |
| `lucide-react` | 图标库 | 最新 |
| `clsx` | 条件样式 | 2.x |

### 2.3 开发工具

| 工具 | 用途 |
|------|------|
| ESLint | 代码检查 |
| Prettier | 代码格式化 |
| TypeScript | 类型检查 |

---

## 3. 模块设计

### 3.1 组件划分

```
src/
├── components/
│   ├── Layout/
│   │   ├── Header.tsx          # 顶部导航栏
│   │   ├── Sidebar.tsx         # 侧边栏（可选）
│   │   └── Layout.tsx          # 布局容器
│   │
│   ├── FlowDiagram/
│   │   ├── FlowDiagram.tsx     # 流程图主组件
│   │   ├── StageNode.tsx       # 阶段节点
│   │   └── StageConnector.tsx  # 连接线
│   │
│   ├── GateCard/
│   │   ├── GateCard.tsx        # Gate 卡片
│   │   ├── GateStatus.tsx      # 状态指示器
│   │   └── GateDetail.tsx      # 详情展开
│   │
│   ├── TaskList/
│   │   ├── TaskList.tsx        # 任务列表
│   │   ├── TaskItem.tsx        # 任务项
│   │   ├── TaskFilter.tsx      # 筛选器
│   │   └── ProgressBar.tsx     # 进度条
│   │
│   └── StatusViewer/
│       ├── StatusViewer.tsx    # 状态查看器
│       └── StatusCard.tsx      # 状态卡片
│
├── hooks/
│   ├── useHarnessData.ts       # Harness 数据管理
│   └── useFileParser.ts        # 文件解析
│
├── utils/
│   ├── parser.ts               # Markdown 解析器
│   └── formatter.ts            # 数据格式化
│
└── types/
    └── harness.ts              # TypeScript 类型定义
```

### 3.2 核心组件设计

#### FlowDiagram 组件

```typescript
interface FlowDiagramProps {
  stages: Stage[];
  currentStage: 'plan' | 'execute' | 'verify' | 'ship';
  onStageClick: (stage: Stage) => void;
}

interface Stage {
  id: string;
  name: string;
  status: 'pending' | 'active' | 'completed' | 'blocked';
  gates: Gate[];
}
```

#### GateCard 组件

```typescript
interface GateCardProps {
  gate: Gate;
  expanded: boolean;
  onToggle: () => void;
}

interface Gate {
  id: string;
  name: string;
  status: 'passed' | 'failed' | 'pending' | 'skipped';
  message?: string;
  checkedAt?: Date;
}
```

#### TaskList 组件

```typescript
interface TaskListProps {
  tasks: Task[];
  filter?: TaskFilter;
  onTaskClick?: (task: Task) => void;
}

interface Task {
  id: string;
  title: string;
  status: 'pending' | 'in_progress' | 'completed' | 'blocked';
  wave: number;
  assignee?: string;
  estimate?: string;
  dependencies?: string[];
}
```

---

## 4. 数据模型

### 4.1 Harness 状态数据结构

```typescript
// types/harness.ts

/** 项目整体状态 */
interface HarnessState {
  project: ProjectInfo;
  stages: Stage[];
  currentStage: StageType;
  tasks: Task[];
  lastUpdated: Date;
}

/** 项目信息 */
interface ProjectInfo {
  name: string;
  type: 'webapp' | 'cli' | 'library' | 'api';
  directory: string;
  createdAt: Date;
}

/** 阶段类型 */
type StageType = 'plan' | 'execute' | 'verify' | 'ship';

/** 阶段 */
interface Stage {
  type: StageType;
  status: StageStatus;
  gates: Gate[];
  startedAt?: Date;
  completedAt?: Date;
}

type StageStatus = 'pending' | 'active' | 'completed' | 'blocked';

/** Gate 检查 */
interface Gate {
  id: string;
  name: string;
  status: GateStatus;
  required: boolean;
  message?: string;
  details?: Record<string, unknown>;
}

type GateStatus = 'passed' | 'failed' | 'pending' | 'skipped';

/** 任务 */
interface Task {
  id: string;
  title: string;
  description?: string;
  wave: number;
  status: TaskStatus;
  priority: 'P0' | 'P1' | 'P2';
  assignee?: string;
  estimate?: number; // 小时
  dependencies: string[];
  startedAt?: Date;
  completedAt?: Date;
}

type TaskStatus = 'pending' | 'in_progress' | 'completed' | 'blocked';

/** 任务筛选 */
interface TaskFilter {
  status?: TaskStatus[];
  wave?: number[];
  assignee?: string[];
}
```

### 4.2 状态文件映射

| 文件 | 字段 | 解析方式 |
|------|------|----------|
| `.harness/TASKS.md` | tasks[] | Markdown 表格解析 |
| `.harness/STATUS.json` | 整体状态 | JSON 直接解析 |
| `docs/REQUIREMENTS.md` | project 信息 | Markdown frontmatter |
| `docs/DESIGN.md` | 技术栈信息 | Markdown 解析 |

---

## 5. 目录结构

```
harness-dashboard/
├── .harness/                    # Harness 状态文件
│   ├── TASKS.md
│   └── STATUS.json
│
├── docs/                        # 文档目录
│   ├── REQUIREMENTS.md
│   └── DESIGN.md
│
├── public/                      # 静态资源
│   ├── favicon.ico
│   └── mock-data/              # Mock 数据（开发用）
│       ├── tasks.json
│       └── status.json
│
├── src/
│   ├── components/             # React 组件
│   │   ├── Layout/
│   │   ├── FlowDiagram/
│   │   ├── GateCard/
│   │   ├── TaskList/
│   │   └── StatusViewer/
│   │
│   ├── hooks/                  # 自定义 Hooks
│   │   ├── useHarnessData.ts
│   │   └── useFileParser.ts
│   │
│   ├── utils/                  # 工具函数
│   │   ├── parser.ts
│   │   └── formatter.ts
│   │
│   ├── types/                  # TypeScript 类型
│   │   └── harness.ts
│   │
│   ├── App.tsx                 # 根组件
│   ├── main.tsx               # 入口文件
│   └── index.css               # 全局样式
│
├── package.json
├── tsconfig.json
├── vite.config.ts
├── tailwind.config.js
├── .eslintrc.cjs
└── README.md
```

---

## 6. 部署方案

### 6.1 方案 A：Cloudflare Pages（推荐）

**优势：**
- 免费额度充足
- 自动 HTTPS
- 全球 CDN 加速
- 支持自定义域名
- 与 GitHub/GitLab 集成，自动部署

**部署步骤：**

```bash
# 1. 构建生产版本
npm run build

# 2. 输出目录为 dist/

# 3. 连接 Git 仓库到 Cloudflare Pages
# - 访问 https://dash.cloudflare.com/
# - Pages → Create a project → Connect to Git
# - 选择仓库，配置：
#   - Build command: npm run build
#   - Build output directory: dist
#   - Root directory: /
```

**自定义域名配置：**
```
harness.yourdomain.com → CNAME → *.pages.dev
```

### 6.2 方案 B：nginx 自托管

**适用场景：**
- 内网环境部署
- 已有服务器资源
- 需要完全控制

**nginx 配置：**

```nginx
server {
    listen 80;
    server_name harness.yourdomain.com;
    
    root /var/www/harness-dashboard/dist;
    index index.html;
    
    # SPA 路由支持
    location / {
        try_files $uri $uri/ /index.html;
    }
    
    # 静态资源缓存
    location ~* \.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2)$ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }
    
    # gzip 压缩
    gzip on;
    gzip_types text/plain text/css application/json application/javascript text/xml application/xml;
}
```

### 6.3 开发环境配置

**Vite 配置（vite.config.ts）：**

```typescript
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    open: true,
    // Live Reload 已默认启用
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
```

---

## 7. 开发规范

### 7.1 Git 分支策略

```
main (生产)
  └── develop (开发)
        ├── feature/flow-diagram
        ├── feature/gate-card
        └── feature/task-list
```

### 7.2 代码规范

- **命名约定**：组件使用 PascalCase，函数使用 camelCase
- **文件命名**：组件文件与组件名一致（如 `FlowDiagram.tsx`）
- **样式**：优先使用 Tailwind 工具类，复杂样式使用 CSS Modules

### 7.3 提交规范

```
feat: 添加流程图组件
fix: 修复 Gate 状态显示错误
docs: 更新部署文档
style: 调整间距样式
refactor: 重构数据解析逻辑
```

---

## 8. 性能优化策略

### 8.1 加载优化

- **代码分割**：按路由懒加载
- **Tree Shaking**：Vite 自动优化
- **资源压缩**：图片使用 WebP 格式

### 8.2 渲染优化

- **虚拟列表**：任务列表使用 react-window（任务数量 > 100 时）
- **Memo 优化**：复杂组件使用 React.memo
- **状态管理**：避免不必要的重渲染

---

**文档版本**: v1.0  
**创建日期**: 2026-05-12  
**作者**: Planner Agent
