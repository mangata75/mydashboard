# NAVIGATION — 全局导航（唯一总入口）

> 作用：**小思接任务时，从这里定位"什么东西在哪里找"。**
> 原则：任何东西必须能经本表 ≤2 步找到。找不到 = 没归档好。

## 一、系统与知识

| 要找什么 | 去哪 | 备注 |
|---|---|---|
| 系统架构（唯一真相源） | `docs/ARCHITECTURE.md` | 分层/钩子矩阵/数据流/运维 |
| 文档目录 | `docs/README.md` | |
| 钩子治理（插件协作） | `docs/hooks-governance.md` | 顺序/冲突/模式 |
| 配置管理 | `docs/config-management.md` | 快照/changelog/规范 |
| 今日/每日操作记录 | `memory/YYYY-MM-DD.md` | 追加式日志 |
| 长期记忆 | `MEMORY.md` | 启动注入 |
| 记忆规范 | `memory/README.md` | 命名/红线 |

## 二、能力资产

| 要找什么 | 去哪 | 备注 |
|---|---|---|
| 脚本库 | `scripts/README.md` | 分类索引 + 引用关系 |
| 技能库 | `skills/SKILLS.md` | 34 技能分类 |
| 插件清单 | `~/openclaw/extensions/README.md` | 含测试状态 |
| 审计账本 | `memory/audit/*.jsonl` | append-only |

## 三、项目与源码

| 要找什么 | 去哪 | 备注 |
|---|---|---|
| 外部项目源码 | `~/projects/<name>/` | 如 codex/ |
| 该项目分析 | `~/projects/<name>-analysis/` | 如 codex-analysis/ |
| 独立研究知识 | `workspace/memory/topics/` | 不伴随源码 |
| 本地项目总览 | `~/projects/README.md` | |

## 四、历史与归档

| 要找什么 | 去哪 | 备注 |
|---|---|---|
| 历史归档总览 | `~/archive/README.md` | |
| 历史实验/决策 | `~/archive/{experiments,war-rooms,gsd}/` | |
| 归档技能 | `~/archive/skills/` | |
| 旧架构文档 | `docs/archive/` | 如 ARCHITECTURE-v2.0 |

## 五、Git 仓库拓扑

| 仓库 | 位置 | 覆盖 |
|---|---|---|
| workspace | `/root/.openclaw/workspace/.git` | 运行资产 + 文档 + 记忆 |
| extensions | `/root/.openclaw/extensions/.git` | 插件层 |
| projects | `/root/projects/.git` | 分析 + 原型源码 |
| harness-dashboard | 独立 git | 面板 |
| codex | 克隆仓库 | 源码只读 |

## 维护纪律（全链路有效性验收）

> **一次改动/归档的完成标准 = 从上游使用到下游产出的整条链路都有效：**
> ① **上游**：所有引用方/依赖方路径已更新、可调用、行为一致
> ② **本体**：可读、可执行、可回溯、本表入口可达（≤2 步）
> ③ **下游**：产出实际生效、依赖资源存在且路径正确
>
> 只验证"入口能找到"或"自身能跑"都不算验收。任何一环断了 → 未完成。
> 2026-08-24 建立：教训——分类整理 ≠ 完成；可发现性只是入口，全链路有效性才是闭环。
