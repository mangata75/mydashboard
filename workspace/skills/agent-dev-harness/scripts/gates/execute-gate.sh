#!/bin/bash
# Gate E 检查脚本
# Execute 阶段结束时的 Gate 验证



HARNESS_DIR=".harness"
STATE_FILE="$HARNESS_DIR/HARNESS-STATE.md"

echo "=== Gate E 检查 ==="
echo ""

PASS=0; FAIL=0; WARN=0; BLOCK=0

# E-G01: 源代码/Skill 文件存在
if ls src/**/*.ts 1>/dev/null 2>&1 || ls src/*.ts 1>/dev/null 2>&1; then
  echo "✅ E-G01: 源代码文件存在"
  ((PASS++))
elif ls skills/*/SKILL.md 1>/dev/null 2>&1; then
  echo "✅ E-G01: Skill 文件存在"
  ((PASS++))
else
  echo "❌ E-G01: 未找到源代码或 Skill 文件"
  ((FAIL++))
fi

# E-G02: 无语法错误（如果有 lint 命令）
if [ -f "package.json" ] && grep -q "lint" package.json; then
  if npm run lint 2>/dev/null; then
    echo "✅ E-G02: Lint 检查通过"
    ((PASS++))
  else
    echo "❌ E-G02: Lint 检查失败"
    ((FAIL++))
  fi
else
  echo "⚠️ E-G02: 无 lint 命令，跳过语法检查"
  ((WARN++))
fi

# E-G03: 单元测试存在
if ls tests/**/*.test.ts 1>/dev/null 2>&1 || ls tests/*.test.ts 1>/dev/null 2>&1 || ls src/**/*.test.ts 1>/dev/null 2>&1; then
  echo "✅ E-G03: 单元测试文件存在"
  ((PASS++))
else
  echo "⚠️ E-G03: 未找到单元测试文件"
  ((WARN++))
fi

# E-G04: 无敏感信息（BLOCKER）
SENSITIVE_FILES=$(grep -r "password\s*=\|secret\s*=\|token\s*=\|api_key\s*=" src/ --include="*.ts" --include="*.js" 2>/dev/null || true)
if [ -z "$SENSITIVE_FILES" ]; then
  echo "✅ E-G04: 未发现敏感信息"
  ((PASS++))
else
  echo "🚫 E-G04: 发现敏感信息泄露风险（BLOCKER）"
  echo "$SENSITIVE_FILES"
  echo ""
  echo "请移除硬编码的敏感信息，使用环境变量或配置文件"
  ((BLOCK++))
  exit 2
fi

# E-G05: 无遗留 TODO
TODO_COUNT=$(grep -r "TODO\|FIXME\|XXX\|HACK" src/ --include="*.ts" --include="*.js" 2>/dev/null | wc -l || echo 0)
if [ "$TODO_COUNT" -eq 0 ]; then
  echo "✅ E-G05: 无遗留 TODO"
  ((PASS++))
else
  echo "⚠️ E-G05: 发现 $TODO_COUNT 个 TODO/FIXME"
  grep -r "TODO\|FIXME\|XXX\|HACK" src/ --include="*.ts" --include="*.js" 2>/dev/null | head -5
  ((WARN++))
fi

# E-G06: 任务完成率
if [ -f ".harness/TASKS.md" ]; then
  TOTAL_TASKS=$(grep -c "^### T-" .harness/TASKS.md 2>/dev/null || echo "0")
  COMPLETED_TASKS=$(grep -c "✅" .harness/TASKS.md 2>/dev/null || echo "0")
  if [ "$TOTAL_TASKS" -gt 0 ]; then
    COMPLETION=$((COMPLETED_TASKS * 100 / TOTAL_TASKS))
    if [ "$COMPLETION" -ge 80 ]; then
      echo "✅ E-G06: 任务完成率 $COMPLETION%"
      ((PASS++))
    else
      echo "⚠️ E-G06: 任务完成率 $COMPLETION%（建议 >= 80%）"
      ((WARN++))
    fi
  fi
fi

# E-G07: Git commit 完成
if git diff --quiet 2>/dev/null; then
  echo "✅ E-G07: Git 工作区干净"
  ((PASS++))
else
  echo "⚠️ E-G07: 存在未提交的变更"
  git status --short 2>/dev/null | head -5
  ((WARN++))
fi

echo ""
echo "=== Gate E 结果 ==="
echo "✅ PASS: $PASS"
echo "❌ FAIL: $FAIL"
echo "⚠️  WARN: $WARN"
echo "🚫 BLOCK: $BLOCK"

if [ $FAIL -gt 0 ]; then
  exit 1
fi

echo ""
echo "✅ Gate E 通过"
exit 0
