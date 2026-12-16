---
name: harness-ship
description: 启动 Ship 阶段 - 发布部署
argument-hint: "[--no-tag] [--skip-tests]"
---

# Ship 阶段

启动发布部署阶段。

## 执行流程

```
1. 验证前置条件
   └── harness-guard-plugin 检查 Verify 是否 completed

2. 准备发布
   ├── 更新版本号（package.json）
   ├── 生成 CHANGELOG.md
   └── 创建 Git tag

3. 执行 Gate S 检查
   └── scripts/gates/ship-gate.sh

4. 处理 Gate 结果
   ├── PASS → 继续发布
   ├── FAIL → 阻断，等待修复
   └── BLOCKER → 设置阻塞，等待用户确认

5. 执行发布
   ├── npm publish / skill 发布
   ├── Git push --tags
   └── 归档项目文件

6. 更新状态
   └── 状态文件记录完成
```

## 使用示例

```
# 正常发布
/harness-ship

# 跳过 Git tag 创建
/harness-ship --no-tag
```

## Gate S 检查项

| ID | 检查项 | 级别 |
|----|--------|------|
| S-G01 | 版本号语义化 | WARN |
| S-G02 | CHANGELOG 更新 | WARN |
| S-G03 | 所有阶段完成 | ERROR |
| S-G04 | 发布审批 | **BLOCKER** |
| S-G05 | Gateway 重启审批 | **BLOCKER** |
| S-G06 | 回滚方案准备 | WARN |
| S-G07 | Git tag 创建 | WARN |

## 用户确认流程

### 发布审批（S-G04）

当 Gate S 检查到 BLOCKER 时：

1. 提示用户查看测试报告和变更日志
2. 用户确认后回复: "发布吧"
3. 执行 `./scripts/update-state.sh confirm release`
4. 重新执行 Gate S 检查

### Gateway 重启审批（S-G05）

**⚠️ 这是 USER.md 红线规则**

如果发布需要重启 Gateway：

1. 单独提示用户
2. 用户确认后回复: "同意重启 Gateway"
3. 执行 `./scripts/update-state.sh confirm gateway`
4. 重新执行 Gate S 检查

## 发布类型

| 类型 | 发布命令 | 说明 |
|------|----------|------|
| skill | clawhub publish | 发布到 ClawHub |
| plugin | 复制到 extensions/ | OpenClaw 插件 |
| config | Git push | 配置文件更新 |

## 产物文件

| 文件 | 用途 |
|------|------|
| CHANGELOG.md | 变更日志 |
| .harness/archive/*.zip | 归档文件 |
| .harness/HARNESS-STATE.md | 完成状态 |

---

@./workflows/ship.md