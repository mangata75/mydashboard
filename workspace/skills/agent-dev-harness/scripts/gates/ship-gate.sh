#!/bin/bash
# Gate S 检查脚本
# Ship 阶段结束时的 Gate 验证



HARNESS_DIR=".harness"
STATE_FILE="$HARNESS_DIR/HARNESS-STATE.md"

echo "=== Gate S 检查 ==="
echo ""

PASS=0; FAIL=0; WARN=0; BLOCK=0

# S-G01: 版本号符合语义化
if [ -f "package.json" ]; then
  VERSION=$(grep '"version"' package.json | cut -d'"' -f4)
  if [[ $VERSION =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[a-zA-Z0-9]+)?$ ]]; then
    echo "✅ S-G01: 版本号格式正确: $VERSION"
    ((PASS++))
  else
    echo "⚠️ S-G01: 版本号格式不规范: $VERSION"
    ((WARN++))
  fi
else
  echo "⚠️ S-G01: 无 package.json，跳过版本检查"
  ((WARN++))
fi

# S-G02: CHANGELOG 更新
if [ -f "CHANGELOG.md" ]; then
  if [ -f "package.json" ]; then
    VERSION=$(grep '"version"' package.json | cut -d'"' -f4)
    if grep -q "$VERSION" CHANGELOG.md 2>/dev/null; then
      echo "✅ S-G02: CHANGELOG 已更新"
      ((PASS++))
    else
      echo "⚠️ S-G02: CHANGELOG 未包含当前版本"
      ((WARN++))
    fi
  else
    echo "⚠️ S-G02: 无法验证 CHANGELOG 版本"
    ((WARN++))
  fi
else
  echo "⚠️ S-G02: CHANGELOG.md 不存在"
  ((WARN++))
fi

# S-G03: 所有阶段完成
if [ -f "$STATE_FILE" ]; then
  # 检查阶段历史中的 completed_at 字段
  PLAN_DONE=$(grep -A20 "^### plan" "$STATE_FILE" 2>/dev/null | grep "completed_at:" | grep -v "null" | wc -l || echo "0")
  EXEC_DONE=$(grep -A20 "^### execute" "$STATE_FILE" 2>/dev/null | grep "completed_at:" | grep -v "null" | wc -l || echo "0")
  VERIFY_DONE=$(grep -A20 "^### verify" "$STATE_FILE" 2>/dev/null | grep "completed_at:" | grep -v "null" | wc -l || echo "0")
  
  PLAN_DONE=${PLAN_DONE:-0}
  EXEC_DONE=${EXEC_DONE:-0}
  VERIFY_DONE=${VERIFY_DONE:-0}
  
  if [ "$PLAN_DONE" -gt 0 ] && [ "$EXEC_DONE" -gt 0 ] && [ "$VERIFY_DONE" -gt 0 ]; then
    echo "✅ S-G03: 所有前置阶段已完成"
    ((PASS++))
  else
    # 备用检查：检查阶段历史中的 status 字段
    PLAN_STATUS=$(sed -n '/^### plan/,/^### execute/p' "$STATE_FILE" 2>/dev/null | grep "status:" | head -1 | sed 's/status: *//' | tr -d '"' || echo "")
    EXEC_STATUS=$(sed -n '/^### execute/,/^### verify/p' "$STATE_FILE" 2>/dev/null | grep "status:" | head -1 | sed 's/status: *//' | tr -d '"' || echo "")
    VERIFY_STATUS=$(sed -n '/^### verify/,/^### ship/p' "$STATE_FILE" 2>/dev/null | grep "status:" | head -1 | sed 's/status: *//' | tr -d '"' || echo "")
    
    if [ "$PLAN_STATUS" = "completed" ] && [ "$EXEC_STATUS" = "completed" ] && [ "$VERIFY_STATUS" = "completed" ]; then
      echo "✅ S-G03: 所有前置阶段已完成"
      ((PASS++))
    else
      echo "❌ S-G03: 前置阶段未完成"
      echo "  Plan: $PLAN_STATUS"
      echo "  Execute: $EXEC_STATUS"
      echo "  Verify: $VERIFY_STATUS"
      ((FAIL++))
    fi
  fi
fi

# S-G04: 发布审批通过（BLOCKER）
if [ -f "$STATE_FILE" ] && grep -q "release_approved: true" "$STATE_FILE" 2>/dev/null; then
  echo "✅ S-G04: 发布已审批通过"
  ((PASS++))
else
  echo "🚫 S-G04: 需要发布审批（BLOCKER）"
  echo ""
  echo "请确认发布："
  echo "  - 查看测试报告: .harness/TEST-REPORT.md"
  echo "  - 查看变更日志: CHANGELOG.md"
  echo ""
  echo "确认后回复: 发布吧"
  ((BLOCK++))
  exit 2
fi

# S-G05: Gateway 重启审批（BLOCKER）- USER.md 红线
# 如果发布需要重启 Gateway，需要单独审批
if [ -f "$STATE_FILE" ]; then
  NEED_GATEWAY_RESTART=$(grep "need_gateway_restart:" "$STATE_FILE" 2>/dev/null | awk '{print $2}')
  if [ "$NEED_GATEWAY_RESTART" = "true" ]; then
    if grep -q "gateway_restart_approved: true" "$STATE_FILE" 2>/dev/null; then
      echo "✅ S-G05: Gateway 重启已审批"
      ((PASS++))
    else
      echo "🚫 S-G05: 需要 Gateway 重启审批（BLOCKER）"
      echo ""
      echo "⚠️ 根据 USER.md 规则，Gateway 重启需要单独审批"
      echo ""
      echo "确认后回复: 同意重启 Gateway"
      ((BLOCK++))
      exit 2
    fi
  else
    echo "✅ S-G05: 无需重启 Gateway"
    ((PASS++))
  fi
fi

# S-G06: 回滚方案准备
if [ -f "ROLLBACK.md" ] || [ -f ".harness/ROLLBACK.md" ]; then
  echo "✅ S-G06: 回滚方案已准备"
  ((PASS++))
else
  echo "⚠️ S-G06: 建议准备回滚方案"
  ((WARN++))
fi

# S-G07: Git tag 创建
if [ -f "package.json" ]; then
  VERSION=$(grep '"version"' package.json | cut -d'"' -f4)
  if git tag | grep -q "v$VERSION" 2>/dev/null; then
    echo "✅ S-G07: Git tag v$VERSION 已创建"
    ((PASS++))
  else
    echo "⚠️ S-G07: Git tag 未创建"
    ((WARN++))
  fi
fi

echo ""
echo "=== Gate S 结果 ==="
echo "✅ PASS: $PASS"
echo "❌ FAIL: $FAIL"
echo "⚠️  WARN: $WARN"
echo "🚫 BLOCK: $BLOCK"

if [ $FAIL -gt 0 ]; then
  exit 1
fi

echo ""
echo "✅ Gate S 通过，可以发布"
exit 0
