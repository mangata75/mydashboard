# 任务清单

> 项目: {project-name}
> 生成时间: {timestamp}
> 生成阶段: Plan

---

## 任务依赖图

```
{dependency-graph}
```

---

## Wave 1 (无依赖，可并行)

### T-001: {task-title}

**描述**: {description}

**类型**: `feature` | `bugfix` | `refactor` | `test` | `docs`

**优先级**: `P0` | `P1` | `P2`

**预估工时**: {hours} 小时

**依赖**: 无

**验收标准**:
- [ ] {acceptance-criteria-1}
- [ ] {acceptance-criteria-2}

**产出文件**:
- `{file-path}`

---

## Wave 2 (依赖 Wave 1)

### T-002: {task-title}

**描述**: {description}

**依赖**: T-001

**验收标准**:
- [ ] {acceptance-criteria}

---

## Wave 3 (依赖 Wave 2)

### T-003: {task-title}

**描述**: {description}

**依赖**: T-001, T-002

**验收标准**:
- [ ] {acceptance-criteria}

---

## 任务统计

| Wave | 任务数 | 并行度 | 预估工时 |
|------|--------|--------|----------|
| 1 | {count} | {parallelism} | {hours} |
| 2 | {count} | {parallelism} | {hours} |
| 3 | {count} | {parallelism} | {hours} |
| **总计** | **{total}** | - | **{total-hours}** |

---

## 执行顺序

1. **Wave 1**: T-001, ... (并行执行)
2. **Wave 2**: T-002, ... (等 Wave 1 完成后并行执行)
3. **Wave 3**: T-003 (等 Wave 2 完成后执行)

---

*由 Planner Agent 生成*
