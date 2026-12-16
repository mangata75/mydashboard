# 测试报告

> 项目: {project-name}
> 生成时间: {timestamp}
> 生成阶段: Verify

---

## 概览

| 指标 | 值 |
|------|------|
| 测试总数 | {total-tests} |
| 通过 | {passed} |
| 失败 | {failed} |
| 跳过 | {skipped} |
| 覆盖率 | {coverage}% |

---

## 单元测试

| 模块 | 测试数 | 通过 | 失败 | 耗时 |
|------|--------|------|------|------|
| {module} | {count} | {passed} | {failed} | {duration} |

### 失败详情

#### {test-name}

**文件**: `{file}:{line}`

**错误**:
```
{error-message}
```

---

## 集成测试

| 测试场景 | 结果 | 耗时 | 备注 |
|----------|------|------|------|
| {scenario} | ✓ / ✗ | {duration} | {note} |

---

## 边界条件测试

| 边界条件 | 预期结果 | 实际结果 | 状态 |
|----------|----------|----------|------|
| {condition} | {expected} | {actual} | ✓ / ✗ |

---

## 性能测试

| 接口 | 响应时间 | 并发数 | 错误率 |
|------|----------|--------|--------|
| {endpoint} | {latency}ms | {concurrency} | {error-rate}% |

---

## 覆盖率详情

```
{coverage-report}
```

---

## 建议

- {suggestion-1}
- {suggestion-2}

---

*由 Verifier Agent 生成*
