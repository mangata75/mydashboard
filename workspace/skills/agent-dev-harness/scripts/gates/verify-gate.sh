#!/bin/bash
# Gate V 检查脚本
# Verify 阶段结束时的 Gate 验证



HARNESS_DIR=".harness"
STATE_FILE="$HARNESS_DIR/HARNESS-STATE.md"
TEST_REPORT="$HARNESS_DIR/TEST-REPORT.md"

echo "=== Gate V 检查 ==="
echo ""

PASS=0; FAIL=0; WARN=0; BLOCK=0

# V-G01: 测试报告存在
if [ -f "$TEST_REPORT" ]; then
  echo "✅ V-G01: TEST-REPORT.md 存在"
  ((PASS++))
else
  echo "❌ V-G01: TEST-REPORT.md 不存在"
  ((FAIL++))
fi

# V-G02: 核心功能验收通过
if [ -f "$TEST_REPORT" ]; then
  if grep -q "失败.*0\|failed.*0\|✗.*0" "$TEST_REPORT" 2>/dev/null; then
    echo "✅ V-G02: 核心功能验收通过（无失败测试）"
    ((PASS++))
  else
    FAILED=$(grep -c "✗\|失败\|FAIL" "$TEST_REPORT" 2>/dev/null || echo "未知数量")
    echo "❌ V-G02: 存在失败的测试"
    ((FAIL++))
  fi
fi

# V-G03: 边界条件处理
if [ -f "$TEST_REPORT" ] && grep -q "边界" "$TEST_REPORT" 2>/dev/null; then
  echo "✅ V-G03: 边界条件已测试"
  ((PASS++))
else
  echo "⚠️ V-G03: 边界条件测试不完整"
  ((WARN++))
fi

# V-G04: 无破坏性影响（回归测试）
if [ -f "package.json" ] && grep -q "test:regression" package.json; then
  if npm run test:regression 2>/dev/null; then
    echo "✅ V-G04: 回归测试通过，无破坏性影响"
    ((PASS++))
  else
    echo "❌ V-G04: 回归测试失败"
    ((FAIL++))
  fi
else
  echo "⚠️ V-G04: 无回归测试，跳过"
  ((WARN++))
fi

# V-G05: 代码覆盖率
if [ -f "$TEST_REPORT" ]; then
  COVERAGE=$(grep "覆盖率\|coverage" "$TEST_REPORT" 2>/dev/null | grep -o "[0-9]\+%" | head -1 | tr -d '%' || echo "0")
  COVERAGE=${COVERAGE:-0}  # 确保非空
  if [ "$COVERAGE" -ge 80 ] 2>/dev/null; then
    echo "✅ V-G05: 代码覆盖率 ${COVERAGE}%"
    ((PASS++))
  elif [ "$COVERAGE" -ge 60 ] 2>/dev/null; then
    echo "⚠️ V-G05: 代码覆盖率 ${COVERAGE}%（建议 >= 80%）"
    ((WARN++))
  else
    echo "⚠️ V-G05: 代码覆盖率 ${COVERAGE}%（过低）"
    ((WARN++))
  fi
fi

# V-G06: 用户验收确认（BLOCKER）
if [ -f "$STATE_FILE" ] && grep -q "user_acceptance: true" "$STATE_FILE" 2>/dev/null; then
  echo "✅ V-G06: 用户已验收确认"
  ((PASS++))
else
  echo "🚫 V-G06: 需要用户验收确认（BLOCKER）"
  echo ""
  echo "请查看测试报告: .harness/TEST-REPORT.md"
  echo ""
  echo "确认功能符合预期后，回复: 功能没问题，可以发布"
  ((BLOCK++))
  exit 2
fi

echo ""
echo "=== Gate V 结果 ==="
echo "✅ PASS: $PASS"
echo "❌ FAIL: $FAIL"
echo "⚠️  WARN: $WARN"
echo "🚫 BLOCK: $BLOCK"

if [ $FAIL -gt 0 ]; then
  exit 1
fi

echo ""
echo "✅ Gate V 通过"
exit 0
