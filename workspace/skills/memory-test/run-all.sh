#!/bin/bash
# Memory-TDAI 全量测试执行脚本

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TESTS_DIR="$SCRIPT_DIR/tests"

# 颜色输出
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

echo ""
echo "=========================================="
echo "   Memory-TDAI 系统测试套件 v2.0"
echo "=========================================="
echo ""

START_TIME=$(date +%s)
START_TIME_STR=$(date '+%Y-%m-%d %H:%M:%S')

echo "测试开始时间: $START_TIME_STR"
echo ""

# 测试结果
TOTAL_PASS=0
TOTAL_FAIL=0
TOTAL_WARN=0
RESULTS=()

# 执行测试函数
run_test() {
    local name=$1
    local script=$2
    
    echo -e "${BLUE}▶ 执行 $name${NC}"
    echo "----------------------------------------"
    
    output=$($script 2>&1)
    exit_code=$?
    
    echo "$output"
    echo ""
    
    # 解析结果
    pass_count=$(echo "$output" | grep -oP '通过: \K\d+' | tail -1)
    fail_count=$(echo "$output" | grep -oP '失败: \K\d+' | tail -1)
    warn_count=$(echo "$output" | grep -oP '警告: \K\d+' | tail -1)
    
    TOTAL_PASS=$((TOTAL_PASS + pass_count))
    TOTAL_FAIL=$((TOTAL_FAIL + fail_count))
    TOTAL_WARN=$((TOTAL_WARN + warn_count))
    
    if [ $exit_code -eq 0 ]; then
        RESULTS+=("✅ $name: 通过")
    else
        RESULTS+=("❌ $name: 失败")
    fi
}

# 执行各模块测试
run_test "M1 数据层测试" "$TESTS_DIR/M1-data-layer.sh"
run_test "M2 写入流程测试" "$TESTS_DIR/M2-write-flow.sh"
run_test "M3 检索流程测试" "$TESTS_DIR/M3-retrieve-flow.sh"
run_test "M4 L2/L3 层测试" "$TESTS_DIR/M4-l2-l3.sh"
run_test "M5 端到端测试" "$TESTS_DIR/M5-end-to-end.sh"

# 计算耗时
END_TIME=$(date +%s)
ELAPSED=$((END_TIME - START_TIME))
MINUTES=$((ELAPSED / 60))
SECONDS=$((ELAPSED % 60))

# 输出汇总报告
echo ""
echo "=========================================="
echo "           测试汇总报告"
echo "=========================================="
echo ""
echo "执行时间: ${MINUTES}分${SECONDS}秒"
echo ""
echo "各模块结果:"
for result in "${RESULTS[@]}"; do
    echo "  $result"
done
echo ""
echo "统计汇总:"
echo "  ✅ 通过: $TOTAL_PASS"
echo "  ❌ 失败: $TOTAL_FAIL"
echo "  ⚠️  警告: $TOTAL_WARN"
echo ""

if [ "$TOTAL_FAIL" -eq 0 ]; then
    echo -e "${GREEN}=========================================="
    echo "   ✅ 全部测试通过"
    echo "==========================================${NC}"
    exit 0
else
    echo -e "${RED}=========================================="
    echo "   ❌ 存在失败项，请检查"
    echo "==========================================${NC}"
    exit 1
fi
