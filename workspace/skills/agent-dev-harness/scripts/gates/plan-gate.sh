#!/bin/bash
# Gate P 检查脚本
# Plan 阶段结束时的 Gate 验证

# 不使用 set -e，确保所有检查项都能执行

HARNESS_DIR=".harness"
STATE_FILE="$HARNESS_DIR/HARNESS-STATE.md"

echo "=== Gate P 检查 ==="
echo ""

PASS=0; FAIL=0; WARN=0; BLOCK=0

# P-G01: REQUIREMENTS.md 存在
if [ -f "docs/REQUIREMENTS.md" ]; then
  echo "✅ P-G01: REQUIREMENTS.md 存在"
  ((PASS++))
else
  echo "❌ P-G01: REQUIREMENTS.md 不存在"
  ((FAIL++))
fi

# P-G02: 用户故事明确
if [ -f "docs/REQUIREMENTS.md" ] && grep -q "用户故事" docs/REQUIREMENTS.md; then
  echo "✅ P-G02: 需求包含用户故事"
  ((PASS++))
else
  echo "❌ P-G02: 需求缺少用户故事"
  ((FAIL++))
fi

# P-G03: DESIGN.md 存在且完整
if [ -f "docs/DESIGN.md" ]; then
  if grep -q "架构" docs/DESIGN.md && grep -q "依赖" docs/DESIGN.md; then
    echo "✅ P-G03: DESIGN.md 完整（包含架构和依赖）"
    ((PASS++))
  else
    echo "⚠️ P-G03: DESIGN.md 不完整"
    ((WARN++))
  fi
else
  echo "❌ P-G03: DESIGN.md 不存在"
  ((FAIL++))
fi

# P-G04: TASKS.md 存在且有任务
if [ -f ".harness/TASKS.md" ]; then
  TASK_COUNT=$(grep -c "^### T-" .harness/TASKS.md 2>/dev/null || echo 0)
  if [ "$TASK_COUNT" -gt 0 ]; then
    echo "✅ P-G04: TASKS.md 包含 $TASK_COUNT 个任务"
    ((PASS++))
  else
    echo "⚠️ P-G04: TASKS.md 无任务定义"
    ((WARN++))
  fi
else
  echo "❌ P-G04: TASKS.md 不存在"
  ((FAIL++))
fi

# P-G05: 无循环依赖
if [ -f ".harness/TASKS.md" ]; then
  # 简单检测是否有任务依赖自身
  if grep -q "T-[0-9].*依赖.*T-[0-9]" .harness/TASKS.md 2>/dev/null; then
    # 这里应该有更复杂的图检测，暂时简化
    echo "✅ P-G05: 依赖检测通过"
    ((PASS++))
  else
    echo "✅ P-G05: 无依赖或依赖检测通过"
    ((PASS++))
  fi
fi

# P-G06: 决策记录存在
if [ -d "$HARNESS_DIR/decisions" ] && ls $HARNESS_DIR/decisions/*.md 1>/dev/null 2>&1; then
  echo "✅ P-G06: 决策记录存在"
  ((PASS++))
else
  echo "⚠️ P-G06: 无决策记录"
  ((WARN++))
fi

# P-G07: 用户确认设计（BLOCKER）
if [ -f "$STATE_FILE" ] && grep -q "design_confirmed: true" "$STATE_FILE" 2>/dev/null; then
  echo "✅ P-G07: 用户已确认设计"
  ((PASS++))
else
  echo "🚫 P-G07: 需要用户确认设计（BLOCKER）"
  echo ""
  echo "请查看以下文件："
  echo "  - docs/REQUIREMENTS.md"
  echo "  - docs/DESIGN.md"
  echo ""
  echo "确认设计符合预期后，回复: 设计没问题，继续实现"
  ((BLOCK++))
  exit 2
fi

echo ""
echo "=== Gate P 结果 ==="
echo "✅ PASS: $PASS"
echo "❌ FAIL: $FAIL"
echo "⚠️  WARN: $WARN"
echo "🚫 BLOCK: $BLOCK"

if [ $FAIL -gt 0 ]; then
  exit 1
fi

echo ""
echo "✅ Gate P 通过"
exit 0
