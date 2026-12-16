#!/bin/bash
# OpenClaw Session Mode Plugin 测试套件 — 一键运行
# 用法: sudo bash run-all.sh
set -u
cd "$(dirname "$0")"

# 定位 node (优先 PATH, 回退 nvm 安装路径)
if command -v node >/dev/null 2>&1; then
  NODE=$(command -v node)
else
  NODE=/root/.nvm/versions/node/v22.22.2/bin/node
fi
echo "node: $($NODE --version 2>/dev/null || echo MISSING)"
[ -x "$NODE" ] || { echo "FATAL: node not found"; exit 1; }

TOTAL_PASS=0; TOTAL_FAIL=0

run_suite() {
  local name="$1" file="$2" extra="${3:-}"
  echo ""
  echo "========== $name =========="
  local out
  out=$($NODE $extra "$file" 2>&1)
  local rc=$?
  echo "$out" | tail -40
  local line
  line=$(echo "$out" | grep -E '^===== [0-9]+ passed' | tail -1)
  echo "$line"
  local p f
  p=$(echo "$line" | sed -E 's/^===== ([0-9]+) passed.*/\1/')
  f=$(echo "$line" | sed -E 's/.*passed, ([0-9]+) failed.*/\1/')
  TOTAL_PASS=$((TOTAL_PASS + ${p:-0})); TOTAL_FAIL=$((TOTAL_FAIL + ${f:-0}))
  [ $rc -eq 0 ] && echo "SUITE RESULT: PASS (exit=$rc)" || echo "SUITE RESULT: FAIL (exit=$rc)"
}

run_suite "1/3 单元测试: 只读命令白名单判定" test-whitelist.mts "--experimental-strip-types"
run_suite "2/3 集成测试: QA 模式真实 hook" qa-hook-test.mjs
run_suite "3/3 集成测试: Plan 状态机全生命周期" plan-mode-test.mjs

echo ""
echo "============================================="
echo "TOTAL: $TOTAL_PASS passed, $TOTAL_FAIL failed"
echo "============================================="
[ "$TOTAL_FAIL" -eq 0 ]
