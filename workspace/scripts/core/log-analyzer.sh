#!/bin/bash
# log-analyzer.sh - 日志深度分析系统 v3.1
# 检查前一天的日志（06:00执行时检查昨天全天日志）
# 修复: 使用全局变量传递错误数量，避免 set -e 误判返回码

set -e

# 全局变量：存储提取的错误数量
REAL_ERROR_COUNT=0
# 全局变量：存储过滤后的真实错误内容（避免命令替换子shell导致全局变量失效）
FILTERED_ERRORS=""

# 使用前一天的日期（健康检查在 06:00 执行，检查昨天的日志）
YESTERDAY=$(date -d "yesterday" +%Y-%m-%d)
LOG_FILE="/tmp/openclaw/openclaw-${YESTERDAY}.log"
REPORT_FILE="/tmp/log-analysis-$(date +%Y%m%d).json"
DETAILS_FILE="/tmp/log-details-$(date +%Y%m%d).md"
ANALYSIS_LOG="/tmp/log-analyzer-$(date +%Y%m%d).log"
HISTORY_FILE="/root/.openclaw/workspace/memory/log-errors-history.json"

log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" | tee -a "$ANALYSIS_LOG"
}

# ============================
# 噪音过滤（Phase 1 核心改进）
# ============================

# 这些是正常日志，不是真正的ERROR
NOISE_PATTERNS=(
    "DeprecationWarning"
    "punycode"
    "DEP0040"
    "OPENCLAW_EXTENSION_API_DEPRECATED"
    "Already registered"
    "skipping duplicate"
    "node --trace-deprecation"
)

# ============================
# ERROR 分类（Phase 1 核心改进）
# ============================

# P0: 系统级故障（必须立即处理）
P0_PATTERNS=(
    "Gateway.*crashed"
    "Gateway.*shutdown"
    "FATAL"
    "SIGTERM"
    "SIGKILL"
    "memory.*overflow"
    "OutOfMemory"
)

# P1: 服务降级（影响功能）
P1_PATTERNS=(
    "ENOENT"
    "EISDIR"
    "ECONNREFUSED"
    "timeout"
    "failed.*connect"
    "LLM.*error"
    "API.*error"
    "embedding"
    "dimension"
    "mismatch"
    "vector"
    "falling back to local"
    "Using local embedding"
    "downgrade"
    "降级"
)

# ============================
# 降级检测（2026-09-04 新增）
# 背景: memory-tdai embedding 曾降级到 local(512) 而健康检查未发现
#       —— 根因: 仅检索 ERROR 级 + 关键词无 embedding/vector
# 触发场景: daily-health-check 日志分析阶段
# 说明: 降级类日志常记录为 INFO/WARN（如 "Using local embedding"），
#       因此本检测检索 ERROR+WARN+INFO 三级，弥补仅 ERROR 的盲区
# ============================

DEGRADATION_PATTERNS=(
    "Using local embedding"
    "falling back to local"
    "No remote embedding"
    "fallback to local"
    "dims=512"
    "dimensions=512"
    "Dimension mismatch"
    "dimension mismatch"
    "embedding.*fail"
    "embedding.*error"
    "降级"
    "downgrade"
)

detect_degradations() {
    local LOG_FILE="$1"
    local degradations=""

    if [ ! -f "$LOG_FILE" ]; then
        echo ""
        return 0
    fi

    # 从 ERROR + WARN + INFO 级别检索降级模式
    local pattern=$(IFS='|'; echo "${DEGRADATION_PATTERNS[*]}")
    degradations=$(grep -E '"logLevelName":"(ERROR|WARN|INFO)"' "$LOG_FILE" 2>/dev/null \
        | grep -iE "$pattern" || true)

    # 过滤正常噪音：remote 初始化成功不算降级；重复注册不算；
    # Optimizer 缓存降级(降级同步计算)与 HTTP 429 限流重试、对话日志均不算 embedding 降级
    degradations=$(echo "$degradations" \
        | grep -v "Using remote embedding" \
        | grep -v "Already registered" \
        | grep -v "skipping duplicate" \
        | grep -v "降级同步计算" \
        | grep -v "HTTP 429" \
        | grep -v "TooManyRequests" \
        | grep -v "收到消息" \
        | grep -v "harness-guard-plugin" \
        | grep -v "topic-manager" \
        | grep -v "computeRecall" || true)

    echo "$degradations"
}

# P2: 功能异常（不影响核心）
P2_PATTERNS=(
    "edit failed"
    "read failed"
    "tool.*failed"
    "Context overflow"
)

# ============================
# 提取真实 ERROR
# ============================

extract_real_errors() {
    if [ ! -f "$LOG_FILE" ]; then
        log "  ⚠️  日志文件不存在"
        REAL_ERROR_COUNT=0
        return 0
    fi
    
    # 提取所有 ERROR 级别日志
    local all_errors=$(grep '"logLevelName":"ERROR"' "$LOG_FILE" 2>/dev/null || true)
    
    # 过滤噪音
    local filtered_errors="$all_errors"
    for pattern in "${NOISE_PATTERNS[@]}"; do
        filtered_errors=$(echo "$filtered_errors" | grep -v "$pattern" || true)
    done
    
    # 计算过滤后的数量
    REAL_ERROR_COUNT=$(echo "$filtered_errors" | wc -l | tr -d ' ')
    # 同步到全局变量（供 main 直接读取，规避命令替换子 shell 问题）
    FILTERED_ERRORS="$filtered_errors"
    
    echo "$filtered_errors"
    return 0
}

# ============================
# ERROR 分类与详情提取
# ============================

classify_and_extract_details() {
    local errors="$1"
    local p0_count=0
    local p1_count=0
    local p2_count=0
    
    # 初始化详情文件
    cat > "$DETAILS_FILE" << 'HEADER'
## 📊 ERROR 日志详情分析

HEADER
    
    if [ -z "$errors" ] || [ "$errors" == "" ]; then
        echo "$DETAILS_FILE" >> "$DETAILS_FILE"
        return 0
    fi
    
    # 分析每条ERROR
    echo "$errors" | while read -r line; do
        if [ -z "$line" ]; then continue; fi
        
        # 提取时间
        local time=$(echo "$line" | grep -oE '"time":"[^"]+"' | sed 's/"time":"//;s/"//' | head -1)
        
        # 提取内容
        local content=$(echo "$line" | jq -r '.["0"]' 2>/dev/null || echo "$line" | grep -oE '"0":"[^"]+"' | sed 's/"0":"//;s/"//')
        
        # 提取文件路径（如果有）
        local filepath=$(echo "$content" | grep -oE '/[^ ]+\.ts|/[^ ]+\.md|/[^ ]+\.json' | head -1)
        
        # 分类并生成报告
        local priority="P3"
        local root_cause=""
        local suggestion=""
        local status=""
        
        # P0 检测
        for pattern in "${P0_PATTERNS[@]}"; do
            if echo "$content" | grep -qi "$pattern"; then
                priority="P0"
                break
            fi
        done
        
        # P1 检测
        if [ "$priority" == "P3" ]; then
            for pattern in "${P1_PATTERNS[@]}"; do
                if echo "$content" | grep -qi "$pattern"; then
                    priority="P1"
                    break
                fi
            done
        fi
        
        # P2 检测
        if [ "$priority" == "P3" ]; then
            for pattern in "${P2_PATTERNS[@]}"; do
                if echo "$content" | grep -qi "$pattern"; then
                    priority="P2"
                    break
                fi
            done
        fi
        
        # 根因分析和修复建议
        case "$priority" in
            P0)
                root_cause="系统级故障，可能影响服务稳定性"
                suggestion="立即检查Gateway状态，必要时重启服务"
                status="🔴 需立即处理"
                ;;
            P1)
                if echo "$content" | grep -q "ENOENT"; then
                    root_cause="文件不存在：$filepath"
                    suggestion="检查文件路径是否正确，确认文件是否被误删"
                    status="🟡 需确认文件状态"
                elif echo "$content" | grep -q "EISDIR"; then
                    root_cause="尝试读取目录而非文件"
                    suggestion="检查代码中的路径处理逻辑"
                    status="🟡 代码逻辑问题"
                elif echo "$content" | grep -qi "timeout|connect"; then
                    root_cause="网络连接超时或拒绝"
                    suggestion="检查目标服务是否正常运行"
                    status="🟡 服务依赖问题"
                else
                    root_cause="服务功能异常"
                    suggestion="检查相关服务配置"
                    status="🟡 需排查"
                fi
                ;;
            P2)
                if echo "$content" | grep -q "edit failed"; then
                    root_cause="文件编辑失败，可能是参数缺失或文本不匹配"
                    suggestion="检查oldText参数是否正确"
                    status="🟢 工具调用问题"
                elif echo "$content" | grep -q "Context overflow"; then
                    root_cause="上下文超过模型限制"
                    suggestion="等待context-optimizer插件自动精简"
                    status="🟢 已有自动处理机制"
                else
                    root_cause="功能执行失败"
                    suggestion="检查具体错误内容"
                    status="🟢 可忽略或手动处理"
                fi
                ;;
            *)
                root_cause="一般告警"
                suggestion="视情况处理"
                status="⚪ 信息"
                ;;
        esac
        
        # 写入详情文件
        echo "" >> "$DETAILS_FILE"
        echo "### [$priority] $time" >> "$DETAILS_FILE"
        echo "**状态**: $status" >> "$DETAILS_FILE"
        echo "**内容**: ${content:0:200}..." >> "$DETAILS_FILE"
        echo "**根因**: $root_cause" >> "$DETAILS_FILE"
        echo "**建议**: $suggestion" >> "$DETAILS_FILE"
        
        # 输出计数（通过文件传递）
        echo "$priority" >> /tmp/error-priority-count.tmp
    done
}

# ============================
# 检查历史错误是否已修复
# ============================

check_fix_status() {
    log "[修复状态] 检查历史错误是否已修复..."
    
    if [ ! -f "$HISTORY_FILE" ]; then
        log "  无历史错误记录"
        return
    fi
    
    local today=$(date +%Y-%m-%d)
    local history=$(cat "$HISTORY_FILE")
    
    echo "" >> "$DETAILS_FILE"
    echo "---" >> "$DETAILS_FILE"
    echo "" >> "$DETAILS_FILE"
    echo "## 📌 历史问题修复状态" >> "$DETAILS_FILE"
    
    # 检查每个历史问题
    echo "$history" | jq -r '.issues[] | @base64' 2>/dev/null | while read -r issue_b64; do
        local issue=$(echo "$issue_b64" | base64 -d)
        local issue_id=$(echo "$issue" | jq -r '.id')
        local issue_desc=$(echo "$issue" | jq -r '.description')
        local issue_date=$(echo "$issue" | jq -r '.created_at')
        local issue_file=$(echo "$issue" | jq -r '.file // "unknown"')
        
        # 检查今天是否还出现相同错误
        local still_exists=false
        if [ -f "$LOG_FILE" ]; then
            if grep -q "$issue_file" "$LOG_FILE" 2>/dev/null; then
                still_exists=true
            fi
        fi
        
        if [ "$still_exists" == true ]; then
            echo "❌ **$issue_id**: $issue_desc - 未修复（今日仍有出现）" >> "$DETAILS_FILE"
        else
            echo "✅ **$issue_id**: $issue_desc - 已修复（今日未出现）" >> "$DETAILS_FILE"
            
            # 更新历史文件状态
            # (后续处理)
        fi
    done
}

# ============================
# 更新历史记录
# ============================

update_history() {
    local today_errors="$1"
    
    mkdir -p /root/.openclaw/workspace/memory
    
    # 初始化或读取历史
    if [ ! -f "$HISTORY_FILE" ]; then
        echo '{"issues": []}' > "$HISTORY_FILE"
    fi
    
    # 提取今天的错误文件路径作为新问题
    local new_files=$(echo "$today_errors" | grep -oE '/[^ ]+\.ts|/[^ ]+\.md|/[^ ]+\.json' | sort -u)
    
    for filepath in $new_files; do
        local issue_id="ISSUE-$(date +%Y%m%d)-$(echo "$filepath" | md5sum | head -c 8)"
        
        # 检查是否已存在于历史中
        if ! grep -q "$issue_id" "$HISTORY_FILE" 2>/dev/null; then
            local new_issue=$(cat << EOF
{
    "id": "$issue_id",
    "description": "文件错误: $filepath",
    "file": "$filepath",
    "created_at": "$(date -Iseconds)",
    "status": "NEW"
}
EOF
)
            # 添加到历史
            local tmp=$(mktemp)
            jq ".issues += [$new_issue]" "$HISTORY_FILE" > "$tmp" 2>/dev/null || echo '{"issues": []}' > "$tmp"
            mv "$tmp" "$HISTORY_FILE"
        fi
    done
}

# ============================
# 主流程
# ============================

main() {
    log "=== 日志深度分析启动 ==="
    log "检查日期: $YESTERDAY（前一天）"
    
    # 清理临时文件
    rm -f /tmp/error-priority-count.tmp
    
    # 检查日志文件是否存在
    if [ ! -f "$LOG_FILE" ]; then
        log "  ⚠️  前一天日志文件不存在: $LOG_FILE"
        log "  可能原因: Gateway 当天未运行或日志被清理"
        
        # 输出环境变量（空值）
        echo "LOG_RAW_ERRORS=0"
        echo "LOG_NOISE_FILTERED=0"
        echo "LOG_REAL_ERRORS=0"
        echo "LOG_P0=0"
        echo "LOG_P1=0"
        echo "LOG_P2=0"
        echo "DETAILS_FILE=$DETAILS_FILE"
        echo "REPORT_FILE=$REPORT_FILE"
        
        # 生成空报告
        cat > "$REPORT_FILE" << EOF
{
    "date": "$YESTERDAY",
    "log_file_exists": false,
    "raw_errors": 0,
    "note": "前一天日志文件不存在，可能是Gateway未运行"
}
EOF
        
        log "=== 日志深度分析完成（无数据） ==="
        return
    fi
    
    # 统计日志行数（用于健康检查判断）
    if ! log_lines=$(wc -l < "$LOG_FILE" 2>/dev/null); then log_lines=0; fi
    log "  日志总行数: $log_lines 行"
    
    # 1. 提取真实ERROR
    # 注意：必须直接调用函数（非命令替换），否则子 shell 中设置的全局变量
    # REAL_ERROR_COUNT / FILTERED_ERRORS 无法传回父 shell，导致真实错误永远计为 0
    log "[ERROR提取] 过滤噪音，提取真实错误..."
    extract_real_errors >/dev/null
    local real_errors="${FILTERED_ERRORS:-}"
    local real_count=${REAL_ERROR_COUNT:-0}
    
    # 同时统计原始数量（用于对比）
    # 注意：grep -c 无匹配时退出码为1，不能用 || echo 0（会输出两次）
    if ! raw_errors=$(grep -c '"logLevelName":"ERROR"' "$LOG_FILE" 2>/dev/null); then
        raw_errors=0
    fi
    local noise_count=$((raw_errors - real_count))
    
    log "  原始ERROR: $raw_errors 条"
    log "  噪音过滤: $noise_count 条（已忽略）"
    log "  真实ERROR: $real_count 条"
    
    # 2. 分类并生成详情
    log "[ERROR分类] 按优先级分类并生成详情..."
    classify_and_extract_details "$real_errors"

    # 2.5 降级检测（2026-09-04 新增：扩大检索至 WARN/INFO 级，捕获 embedding/vector 降级）
    log "[降级检测] 检索 ERROR/WARN/INFO 级 embedding/vector 降级..."
    local degradations="$(detect_degradations "$LOG_FILE")"
    local deg_count=0
    if [ -n "$degradations" ]; then
        deg_count=$(echo "$degradations" | grep -c . || true)
        echo "" >> "$DETAILS_FILE"
        echo "---" >> "$DETAILS_FILE"
        echo "" >> "$DETAILS_FILE"
        echo "## ⚠️ 服务降级检测（WARN/INFO 级，原 ERROR 扫描盲区）" >> "$DETAILS_FILE"
        echo "$degradations" | head -10 | while IFS= read -r line; do
            local dtime=$(echo "$line" | grep -oE '"time":"[^"]+"' | sed 's/"time":"//;s/"//' | head -1)
            local dmsg=$(echo "$line" | python3 -c "
import sys, json
try:
    d = json.loads(sys.stdin.read())
    m = d.get('1','')
    print(str(m)[:200])
except:
    print('(解析失败)')
" 2>/dev/null || echo "$line" | grep -oE '"1":"[^"]+"' | sed 's/"1":"//;s/"//')
            echo "- **[$dtime]** $dmsg" >> "$DETAILS_FILE"
        done
        log "  ⚠️ 发现 $deg_count 条降级记录"
    else
        log "  无降级记录"
    fi
    
    # 统计各级别数量
    # 注意：grep -c 无匹配时退出码为1，不能用 || echo 0（会输出两次）
    if ! p0_count=$(grep -c "P0" /tmp/error-priority-count.tmp 2>/dev/null); then p0_count=0; fi
    if ! p1_count=$(grep -c "P1" /tmp/error-priority-count.tmp 2>/dev/null); then p1_count=0; fi
    if ! p2_count=$(grep -c "P2" /tmp/error-priority-count.tmp 2>/dev/null); then p2_count=0; fi
    
    log "  P0系统级: $p0_count 条"
    log "  P1服务降级: $p1_count 条"
    log "  P2功能异常: $p2_count 条"
    
    # 3. 检查历史修复状态
    check_fix_status
    
    # 4. 更新历史记录
    update_history "$real_errors"
    
    # 5. 生成汇总报告
    cat > "$REPORT_FILE" << EOF
{
    "date": "$YESTERDAY",
    "log_lines": $log_lines,
    "raw_errors": $raw_errors,
    "noise_filtered": $noise_count,
    "real_errors": $real_count,
    "degradations": $deg_count,
    "classification": {
        "p0_system": $p0_count,
        "p1_service": $p1_count,
        "p2_function": $p2_count
    },
    "details_file": "$DETAILS_FILE"
}
EOF
    
    # 输出环境变量
    echo "LOG_RAW_ERRORS=$raw_errors"
    echo "LOG_NOISE_FILTERED=$noise_count"
    echo "LOG_REAL_ERRORS=$real_count"
    echo "LOG_DEGRADATIONS=$deg_count"
    echo "LOG_P0=$p0_count"
    echo "LOG_P1=$p1_count"
    echo "LOG_P2=$p2_count"
    echo "DETAILS_FILE=$DETAILS_FILE"
    echo "REPORT_FILE=$REPORT_FILE"
    
    # 清理临时文件
    rm -f /tmp/error-priority-count.tmp
    
    log "=== 日志深度分析完成 ==="
}

main "$@"