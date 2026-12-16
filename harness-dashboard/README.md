# Harness Dashboard

> Harness 框架可视化状态面板 - 实时监控和管理开发流程

## 功能特性

- ✅ **四阶段流程图** - Plan → Execute → Verify → Ship 可视化
- ✅ **Gate 检查卡片** - 实时显示通过/失败状态
- ✅ **任务进度追踪** - 按状态分组、进度百分比
- ✅ **暗色主题** - 自动跟随系统偏好
- ✅ **响应式布局** - 支持桌面和移动端

## 技术栈

| 技术 | 版本 | 用途 |
|------|------|------|
| React | 18.x | 前端框架 |
| TypeScript | 5.x | 类型安全 |
| Vite | 5.x | 构建工具 |
| Tailwind CSS | 3.x | 样式框架 |

## 快速开始

```bash
# 安装依赖
npm install

# 开发模式
npm run dev

# 构建生产版本
npm run build

# 预览生产版本
npm run preview
```

## 项目结构

```
harness-dashboard/
├── src/
│   ├── components/        # React 组件
│   │   ├── Layout/        # 布局组件
│   │   ├── FlowDiagram/   # 流程图
│   │   ├── GateCard/      # Gate 卡片
│   │   └── TaskList/      # 任务列表
│   ├── hooks/             # 自定义 Hooks
│   ├── utils/             # 工具函数
│   ├── types/             # TypeScript 类型
│   └── App.tsx            # 入口组件
│
├── public/
│   └── mock-data/         # Mock 数据（开发用）
│
├── docs/                  # 文档
└── .harness/              # Harness 状态文件
```

## 部署

### Cloudflare Pages（推荐）

1. 连接 Git 仓库到 Cloudflare Pages
2. 配置构建设置：
   - Build command: `npm run build`
   - Build output directory: `dist`
3. 部署完成！

### 静态托管

```bash
npm run build
# 将 dist/ 目录部署到任意静态托管服务
```

## 使用说明

### 查看流程状态

- 流程图显示四个阶段的当前状态
- 当前阶段高亮显示并带有脉冲动画
- 点击阶段节点可查看该阶段的 Gate 详情

### 查看 Gate 检查结果

- 每个 Gate 显示通过/失败状态
- 点击卡片展开查看详细信息
- 必需的 Gate 会有橙色标签标识

### 追踪任务进度

- 右侧面板显示所有任务列表
- 按状态自动分组（进行中、阻塞、待开始、已完成）
- 进度条显示整体完成百分比

## 配置

### 环境变量

暂无环境变量配置需求（纯静态前端）

### 主题

自动跟随系统主题偏好，也可手动切换（点击右上角图标）

## 开发说明

### 添加新组件

1. 在 `src/components/` 下创建组件目录
2. 编写组件代码
3. 在 `src/components/index.ts` 中导出

### 自定义样式

编辑 `tailwind.config.js` 添加自定义主题色：

```js
theme: {
  extend: {
    colors: {
      harness: {
        plan: '#3B82F6',
        execute: '#10B981',
        verify: '#F59E0B',
        ship: '#8B5CF6',
      }
    }
  }
}
```

## 许可证

MIT

---

**创建时间**: 2026-05-12  
**作者**: AI Assistant via Harness Framework
