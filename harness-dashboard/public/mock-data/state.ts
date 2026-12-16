import type { HarnessState } from '../../src/types/harness'

export const mockHarnessState: HarnessState = {
  project: {
    name: 'harness-dashboard',
    type: 'webapp',
    directory: '/workspace/harness-dashboard',
    createdAt: new Date('2026-05-12T00:20:58+08:00'),
  },
  currentStage: 'execute',
  stages: [
    {
      type: 'plan',
      status: 'completed',
      gates: [
        { id: 'P-G01', name: 'REQUIREMENTS.md 存在', status: 'passed', required: true },
        { id: 'P-G02', name: 'DESIGN.md 存在', status: 'passed', required: true },
        { id: 'P-G05', name: 'TASKS.md 存在', status: 'passed', required: true },
        { id: 'P-G07', name: '用户确认设计', status: 'passed', required: true, message: '已确认' },
      ],
      startedAt: new Date('2026-05-12T00:20:58+08:00'),
      completedAt: new Date('2026-05-12T08:15:00+08:00'),
    },
    {
      type: 'execute',
      status: 'active',
      gates: [
        { id: 'E-G01', name: '源代码存在', status: 'pending', required: true },
        { id: 'E-G02', name: '任务完成率 ≥ 80%', status: 'pending', required: false },
        { id: 'E-G03', name: '无 BLOCKER 级阻塞', status: 'pending', required: true },
      ],
      startedAt: new Date('2026-05-12T08:15:00+08:00'),
    },
    {
      type: 'verify',
      status: 'pending',
      gates: [
        { id: 'V-G01', name: '测试覆盖率 ≥ 60%', status: 'pending', required: false },
        { id: 'V-G02', name: '无 FAILED Gate', status: 'pending', required: true },
        { id: 'V-G03', name: '性能达标', status: 'pending', required: false },
      ],
    },
    {
      type: 'ship',
      status: 'pending',
      gates: [
        { id: 'S-G01', name: 'CHANGELOG 更新', status: 'pending', required: true },
        { id: 'S-G04', name: '发布审批', status: 'pending', required: true },
        { id: 'S-G05', name: 'Gateway 重启审批', status: 'pending', required: true },
      ],
    },
  ],
  tasks: [
    { id: 'T-001', title: '初始化 Vite + React + TypeScript 项目', wave: 0, status: 'in_progress', priority: 'P0', estimate: 0.5, dependencies: [] },
    { id: 'T-002', title: '配置 Tailwind CSS 和基础样式', wave: 0, status: 'pending', priority: 'P0', estimate: 0.5, dependencies: ['T-001'] },
    { id: 'T-003', title: '配置 ESLint + Prettier', wave: 0, status: 'pending', priority: 'P0', estimate: 0.25, dependencies: ['T-001'] },
    { id: 'T-004', title: '创建目录结构和基础组件骨架', wave: 0, status: 'pending', priority: 'P0', estimate: 0.5, dependencies: ['T-002'] },
    { id: 'T-005', title: '设置 Mock 数据和类型定义', wave: 0, status: 'pending', priority: 'P0', estimate: 0.5, dependencies: ['T-004'] },
    { id: 'T-006', title: '实现 FlowDiagram 流程图组件', wave: 1, status: 'pending', priority: 'P0', estimate: 2, dependencies: ['T-005'] },
    { id: 'T-007', title: '实现 StageNode 阶段节点组件', wave: 1, status: 'pending', priority: 'P0', estimate: 1, dependencies: ['T-006'] },
    { id: 'T-008', title: '实现 GateCard 卡片组件', wave: 1, status: 'pending', priority: 'P0', estimate: 1.5, dependencies: ['T-005'] },
    { id: 'T-009', title: '实现 GateStatus 状态指示器', wave: 1, status: 'pending', priority: 'P0', estimate: 0.5, dependencies: ['T-008'] },
    { id: 'T-010', title: '实现 GateDetail 详情展开组件', wave: 1, status: 'pending', priority: 'P0', estimate: 1, dependencies: ['T-008'] },
    { id: 'T-011', title: '实现 TaskList 任务列表组件', wave: 2, status: 'pending', priority: 'P0', estimate: 2, dependencies: ['T-005'] },
    { id: 'T-012', title: '实现 TaskItem 任务项组件', wave: 2, status: 'pending', priority: 'P0', estimate: 1, dependencies: ['T-011'] },
    { id: 'T-013', title: '实现 ProgressBar 进度条组件', wave: 2, status: 'pending', priority: 'P0', estimate: 0.5, dependencies: ['T-011'] },
    { id: 'T-014', title: '实现 TaskFilter 筛选组件', wave: 2, status: 'pending', priority: 'P1', estimate: 1, dependencies: ['T-011'] },
    { id: 'T-015', title: '实现 Markdown 解析器', wave: 3, status: 'pending', priority: 'P0', estimate: 2, dependencies: ['T-004'] },
    { id: 'T-016', title: '实现 useHarnessData Hook', wave: 3, status: 'pending', priority: 'P0', estimate: 1.5, dependencies: ['T-015'] },
    { id: 'T-017', title: '集成数据到各组件', wave: 3, status: 'pending', priority: 'P0', estimate: 1.5, dependencies: ['T-016', 'T-010', 'T-013'] },
    { id: 'T-018', title: '整体样式优化和响应式适配', wave: 4, status: 'pending', priority: 'P1', estimate: 2, dependencies: ['T-017'] },
  ],
  lastUpdated: new Date(),
}
