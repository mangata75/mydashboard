#!/bin/bash
# skill-optimizer.sh - 用户问题追踪系统 v2.0
# 重构目标：检测用户指出的问题是否被正确修复

# 不要在遇到错误时立即退出，我们需要自己处理错误
# set -e

LOG_FILE="/tmp/openclaw/openclaw-$(date +%Y-%m-%d).log"
REPORT_FILE="/tmp/skill-analysis-$(date +%Y%m%d).json"
DETAILS_FILE="/tmp/skill-details-$(date +%Y%m%d).md"
ANALYSIS_LOG="/tmp/skill-optimizer-$(date +%Y%m%d).log"
ISSUE_TRACKER="/root/.openclaw/workspace/memory/issue-tracker.json"

log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" | tee -a "$ANALYSIS_LOG"
}

# ============================
# 用户反馈检测模式（Phase 3 核心）
# ============================

# 用户指出问题的典型表达模式
FEEDBACK_PATTERNS=(
    "只报告.*数量.*不分析"
    "没有.*分析.*具体"
    "问题.*反复.*出现"
    "指出.*没有.*修复"
    "错误.*没看.*内容"
    "修复.*方案.*给"
    "全面.*细心.*一次性"
    "不足.*没有.*修改"
)

# ============================
# 初始化问题追踪器
# ============================

init_tracker() {
    mkdir -p /root/.openclaw/workspace/memory
    
    if [ ! -f "$ISSUE_TRACKER" ]; then
        cat > "$ISSUE_TRACKER" << 'EOF'
{
    "issues": [],
    "last_scan": null,
    "version": "2.0"
}
EOF
        log "[初始化] 创建问题追踪器"
    fi
}

# ============================
# 扫描用户反馈（Phase 3 核心功能）
# ============================

scan_user_feedback() {
    log "[用户反馈] 扫描用户指出的问题..."
    
    if [ ! -f "$LOG_FILE" ]; then
        log "  ⚠️  日志文件不存在"
        return
    fi
    
    local new_issues=0
    
    # 提取用户消息（钉钉来源）- 只提取消息文本，排除元数据
    local user_messages=$(grep "DingTalk.*收到消息" "$LOG_FILE" | \
        sed 's/.*| //' | grep -v '^$' | grep -v '^\{' | tail -50 || true)
    
    if [ -z "$user_messages" ]; then
        log "  未找到用户消息"
        return
    fi
    
    # 检测每个反馈模式
    for pattern in "${FEEDBACK_PATTERNS[@]}"; do
        local matches=$(echo "$user_messages" | grep -iE "$pattern" || true)
        
        if [ -n "$matches" ]; then
            # 创建问题ID
            local issue_id="ISSUE-$(date +%Y%m%d)-$(echo "$pattern" | md5sum | head -c 8)"
            
            # 检查是否已存在
            if ! grep -q "$issue_id" "$ISSUE_TRACKER" 2>/dev/null; then
                # 添加新问题
                local description=$(echo "$matches" | head -1 | cut -c1-100)
                
                local tmp=$(mktemp)
                jq ".issues += [{
                    \"id\": \"$issue_id\",
                    \"pattern\": \"$pattern\",
                    \"description\": \"$description\",
                    \"created_at\": \"$(date -Iseconds)\",
                    \"status\": \"NEW\",
                    \"verified\": false,
                    \"regression_count\": 0
                }]" "$ISSUE_TRACKER" > "$tmp" 2>/dev/null
                mv "$tmp" "$ISSUE_TRACKER"
                
                log "  📌 发现新问题: $pattern"
                log "     描述: $description"
                ((new_issues++))
            fi
        fi
    done
    
    if [ "$new_issues" -eq 0 ]; then
        log "  ✅ 无新问题反馈"
    else
        log "  📌 发现 $new_issues 个新问题"
    fi
    
    echo "NEW_ISSUES=$new_issues"
}

# ============================
# 验证问题修复状态（Phase 3 核心功能）
# ============================

verify_fixes() {
    log "[修复验证] 检查问题是否已修复..."
    
    if [ ! -f "$ISSUE_TRACKER" ]; then
        log "  无问题追踪记录"
        return
    fi
    
    local fixed_count=0
    local pending_count=0
    local regression_count=0
    
    # 初始化详情文件
    cat > "$DETAILS_FILE" << 'HEADER'
## 📋 用户问题追踪报告

HEADER
    
    # 读取所有问题
    local issues=$(jq -r '.issues[] | @base64' "$ISSUE_TRACKER" 2>/dev/null || true)
    
    if [ -z "$issues" ]; then
        echo "暂无追踪中的问题。" >> "$DETAILS_FILE"
        return
    fi
    
    echo "" >> "$DETAILS_FILE"
    echo "### 问题状态" >> "$DETAILS_FILE"
    echo "" >> "$DETAILS_FILE"
    echo "| 问题ID | 描述 | 状态 | 创建时间 |" >> "$DETAILS_FILE"
    echo "|--------|------|------|----------|" >> "$DETAILS_FILE"
    
    # 检查每个问题
    echo "$issues" | while read -r issue_b64; do
        local issue=$(echo "$issue_b64" | base64 -d 2>/dev/null || echo "{}")
        local issue_id=$(echo "$issue" | jq -r '.id // "unknown"')
        local pattern=$(echo "$issue" | jq -r '.pattern // ""')
        local desc=$(echo "$issue" | jq -r '.description // ""' | cut -c1-50)
        local created=$(echo "$issue" | jq -r '.created_at // ""')
        local status=$(echo "$issue" | jq -r '.status // "NEW"')
        
        # 检查今天是否还有相同反馈
        local today_feedback=$(grep "DingTalk.*收到消息" "$LOG_FILE" | grep -iE "$pattern" | wc -l)
        
        if [ "$today_feedback" -gt 0 ] && [ "$status" == "FIXED" ]; then
            # 回归：用户再次提出相同问题
            status="REGRESSION"
            echo "| $issue_id | $desc... | 🔴 回归 | $created |" >> "$DETAILS_FILE"
        elif [ "$status" == "FIXED" ]; then
            echo "| $issue_id | $desc... | ✅ 已修复 | $created |" >> "$DETAILS_FILE"
        elif [ "$status" == "FIXING" ]; then
            echo "| $issue_id | $desc... | 🔧 修复中 | $created |" >> "$DETAILS_FILE"
        else
            echo "| $issue_id | $desc... | 📌 待修复 | $created |" >> "$DETAILS_FILE"
        fi
    done
    
    log "  验证完成"
}

# ============================
# 检测可优化项
# ============================

detect_optimizations() {
    log "[优化检测] 分析可优化项..."
    
    echo "" >> "$DETAILS_FILE"
    echo "---" >> "$DETAILS_FILE"
    echo "" >> "$DETAILS_FILE"
    echo "### 优化建议" >> "$DETAILS_FILE"
    echo "" >> "$DETAILS_FILE"
    
    local suggestions=0
    
    # 检测1：工具调用失败率（精确统计）
    # 只统计 [tools] 标记的工具调用日志
    # 注意：grep -c 无匹配时退出码为1，不能用 || echo 0（会输出两次）
    local tool_calls
    local tool_failures
    if ! tool_calls=$(grep "\[tools\]" "$LOG_FILE" 2>/dev/null | grep -cv "failed\|error"); then tool_calls=0; fi
    if ! tool_failures=$(grep "\[tools\].*failed" "$LOG_FILE" 2>/dev/null | wc -l); then tool_failures=0; fi
    
    # 确保是数字
    tool_calls=${tool_calls:-0}
    tool_failures=${tool_failures:-0}
    
    if [ "$tool_calls" -gt 0 ]; then
        # 失败率 = 失败次数 / (成功+失败)
        local total=$((tool_calls + tool_failures))
        local failure_rate=$((tool_failures * 100 / total))
        
        # 只在失败率真正偏高时报告（>30%）
        if [ "$failure_rate" -gt 30 ]; then
            echo "- ⚠️ **工具调用失败**: ${tool_failures} 次（共 ${total} 次调用）" >> "$DETAILS_FILE"
            
            # 分析失败原因
            local enoent=$(grep "\[tools\].*ENOENT" "$LOG_FILE" | wc -l)
            local eisdir=$(grep "\[tools\].*EISDIR" "$LOG_FILE" | wc -l)
            local edit_fail=$(grep "\[tools\].*edit failed" "$LOG_FILE" | wc -l)
            
            if [ "$enoent" -gt 0 ]; then
                echo "  - ENOENT（文件不存在）: ${enoent} 次 - 可能是临时文件被清理" >> "$DETAILS_FILE"
            fi
            if [ "$eisdir" -gt 0 ]; then
                echo "  - EISDIR（读取目录）: ${eisdir} 次 - 检查路径处理逻辑" >> "$DETAILS_FILE"
            fi
            if [ "$edit_fail" -gt 0 ]; then
                echo "  - edit failed（编辑失败）: ${edit_fail} 次 - 检查文本匹配" >> "$DETAILS_FILE"
            fi
            suggestions=$((suggestions + 1))
        fi
    fi
    
    # 检测2：高频文件读取（精确统计）
    # 只统计 read 工具调用
    local read_calls
    if ! read_calls=$(grep "\[tools\] read" "$LOG_FILE" 2>/dev/null | wc -l); then read_calls=0; fi
    read_calls=${read_calls:-0}
    
    if [ "$read_calls" -gt 20 ]; then
        # 检查是否有同一个文件被多次读取
        local top_files=$(grep "\[tools\] read" "$LOG_FILE" 2>/dev/null | \
            grep -oE "/[^ ]+\.(md|json|ts|js|py|sh)" | sort | uniq -c | sort -rn | head -3 || true)
        
        if [ -n "$top_files" ]; then
            local top_file=$(echo "$top_files" | head -1)
            local count=$(echo "$top_file" | awk '{print $1}')
            local file=$(echo "$top_file" | awk '{print $2}')
            
            if [ "${count:-0}" -gt 5 ]; then
                echo "- 💡 **高频文件读取**: ${file} 被读取 ${count} 次" >> "$DETAILS_FILE"
                echo "  - 建议：考虑缓存文件内容或优化读取逻辑" >> "$DETAILS_FILE"
                suggestions=$((suggestions + 1))
            fi
        fi
    fi
    
    # 检测3：未使用的Skill
    local skill_mentions
    local skill_uses
    if ! skill_mentions=$(grep -ci "skill" "$LOG_FILE" 2>/dev/null); then skill_mentions=0; fi
    if ! skill_uses=$(grep -c "SKILL.md\|read.*skill" "$LOG_FILE" 2>/dev/null); then skill_uses=0; fi
    skill_mentions=${skill_mentions:-0}
    skill_uses=${skill_uses:-0}
    
    if [ "$skill_mentions" -gt 5 ] && [ "$skill_uses" -eq 0 ]; then
        echo "- 📚 **Skill提及但未使用**: 建议检查是否需要加载相关Skill" >> "$DETAILS_FILE"
        suggestions=$((suggestions + 1))
    fi
    
    if [ "${suggestions:-0}" -eq 0 ]; then
        echo "- ✅ 无明显优化建议" >> "$DETAILS_FILE"
    fi
    
    log "  建议: $suggestions 项"
}

# ============================
# 生成汇总报告
# ============================

generate_summary() {
    log "[报告生成] 生成汇总报告..."
    
    # 统计问题数量
    local total=$(jq '.issues | length' "$ISSUE_TRACKER" 2>/dev/null || echo 0)
    local new=$(jq '[.issues[] | select(.status=="NEW")] | length' "$ISSUE_TRACKER" 2>/dev/null || echo 0)
    local fixing=$(jq '[.issues[] | select(.status=="FIXING")] | length' "$ISSUE_TRACKER" 2>/dev/null || echo 0)
    local fixed=$(jq '[.issues[] | select(.status=="FIXED")] | length' "$ISSUE_TRACKER" 2>/dev/null || echo 0)
    
    # 确保是数字
    total=${total:-0}
    new=${new:-0}
    fixing=${fixing:-0}
    fixed=${fixed:-0}
    
    # 更新追踪器时间戳
    local tmp=$(mktemp)
    jq ".last_scan = \"$(date -Iseconds)\"" "$ISSUE_TRACKER" > "$tmp" 2>/dev/null
    mv "$tmp" "$ISSUE_TRACKER"
    
    # 生成JSON报告
    cat > "$REPORT_FILE" << EOF
{
    "date": "$(date +%Y-%m-%d)",
    "total_issues": $total,
    "new_issues": $new,
    "fixing_issues": $fixing,
    "fixed_issues": $fixed,
    "details_file": "$DETAILS_FILE"
}
EOF
    
    echo "TOTAL_ISSUES=$total"
    echo "NEW_ISSUES=$new"
    echo "FIXING_ISSUES=$fixing"
    echo "FIXED_ISSUES=$fixed"
    echo "DETAILS_FILE=$DETAILS_FILE"
    echo "REPORT_FILE=$REPORT_FILE"
}

# ============================
# 主流程
# ============================

main() {
    log "=== 用户问题追踪系统启动 ==="
    
    # 1. 初始化
    init_tracker
    
    # 2. 扫描用户反馈
    scan_user_feedback
    
    # 3. 验证修复状态
    verify_fixes
    
    # 4. 检测优化项
    detect_optimizations
    
    # 5. 生成汇总
    generate_summary
    
    log "=== 用户问题追踪完成 ==="
}

main "$@"