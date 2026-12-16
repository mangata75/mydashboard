#!/bin/bash
# alert-aggregator.sh - 发送完整详细健康报告 v3.0
# 核心改进:发送详细分析内容,不是简略统计数字

DDINGTALK_USER="132028256339857868"
MESSAGE_FILE="/tmp/health-message-$(date +%Y%m%d).md"

log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1"
}

# ============================
# 生成完整详细报告
# ============================

generate_full_report() {
    # 报告日期应该是检查的日期(前一天),而不是发送日期
    local date_str=$(date -d "yesterday" '+%Y-%m-%d')

    cat > "$MESSAGE_FILE" << HEADER
# 📋 OpenClaw 健康检查详细报告
**检查日期**: $date_str

---

HEADER

    # ============================
    # 1. Session 归档(详细)
    # ============================
    echo "## 📦 Session 归档系统" >> "$MESSAGE_FILE"
    echo "" >> "$MESSAGE_FILE"
    if [ -f "/tmp/session-archive-$(date +%Y%m%d).log" ]; then
        grep -E "归档|保留|清理" "/tmp/session-archive-$(date +%Y%m%d).log" | tail -10 >> "$MESSAGE_FILE" 2>/dev/null || echo "- 无归档操作" >> "$MESSAGE_FILE"
    else
        echo "- 无归档日志" >> "$MESSAGE_FILE"
    fi
    echo "" >> "$MESSAGE_FILE"
    echo "---" >> "$MESSAGE_FILE"
    echo "" >> "$MESSAGE_FILE"

    # ============================
    # 2. 进程清理(详细)
    # ============================
    echo "## 🧹 进程清理系统" >> "$MESSAGE_FILE"
    echo "" >> "$MESSAGE_FILE"
    if [ -f "/tmp/process-clean-$(date +%Y%m%d).log" ]; then
        grep -E "僵尸|孤立|清理|Agent" "/tmp/process-clean-$(date +%Y%m%d).log" | tail -10 >> "$MESSAGE_FILE" 2>/dev/null || echo "- 无异常进程" >> "$MESSAGE_FILE"
    else
        echo "- 无清理日志" >> "$MESSAGE_FILE"
    fi
    echo "" >> "$MESSAGE_FILE"
    echo "---" >> "$MESSAGE_FILE"
    echo "" >> "$MESSAGE_FILE"

    # ============================
    # 3. 安全扫描(完整报告)
    # ============================
    echo "## 🔒 安全扫描系统" >> "$MESSAGE_FILE"
    echo "" >> "$MESSAGE_FILE"
    if [ -f "/tmp/security-report-$(date +%Y%m%d).md" ]; then
        # 直接包含完整安全报告
        grep -v "^#" "/tmp/security-report-$(date +%Y%m%d).md" | head -50 >> "$MESSAGE_FILE"
    else
        echo "- 无安全报告" >> "$MESSAGE_FILE"
    fi
    echo "" >> "$MESSAGE_FILE"
    echo "---" >> "$MESSAGE_FILE"
    echo "" >> "$MESSAGE_FILE"

    # ============================
    # 4. 插件与服务健康检查(Module 5)
    # ============================
    echo "## 🔌 插件与服务健康检查" >> "$MESSAGE_FILE"
    echo "" >> "$MESSAGE_FILE"
    if [ -f "/tmp/health-plugin-$(date +%Y%m%d).log" ]; then
        # 从 plugin 检查日志中提取关键信息
        local plugin_log="/tmp/health-plugin-$(date +%Y%m%d).log"
        # 提取各检查项的状态和详情
        while IFS= read -r line; do
            echo "- $line" >> "$MESSAGE_FILE"
        done < <(grep -E "(状态|详情)" "$plugin_log" | sed 's/^\[.*\] *//')
    else
        echo "- 无插件检查日志" >> "$MESSAGE_FILE"
    fi
    echo "" >> "$MESSAGE_FILE"
    echo "---" >> "$MESSAGE_FILE"
    echo "" >> "$MESSAGE_FILE"

    # ============================
    # 5. 日志分析(完整ERROR详情)
    # ============================
    echo "## 📊 日志分析系统" >> "$MESSAGE_FILE"
    echo "" >> "$MESSAGE_FILE"
    if [ -f "/tmp/log-details-$(date +%Y%m%d).md" ]; then
        # 包含完整日志详情
        cat "/tmp/log-details-$(date +%Y%m%d).md" >> "$MESSAGE_FILE"
    elif [ -f "/tmp/log-analysis-$(date +%Y%m%d).json" ]; then
        # 从JSON提取
        local raw=$(jq -r '.raw_errors // 0' "/tmp/log-analysis-$(date +%Y%m%d).json" 2>/dev/null)
        local filtered=$(jq -r '.noise_filtered // 0' "/tmp/log-analysis-$(date +%Y%m%d).json" 2>/dev/null)
        local real=$(jq -r '.real_errors // 0' "/tmp/log-analysis-$(date +%Y%m%d).json" 2>/dev/null)
        echo "- 原始ERROR: ${raw} 条" >> "$MESSAGE_FILE"
        echo "- 噪音过滤: ${filtered} 条(已忽略)" >> "$MESSAGE_FILE"
        echo "- 真实ERROR: ${real} 条" >> "$MESSAGE_FILE"
    else
        echo "- 无日志分析" >> "$MESSAGE_FILE"
    fi
    echo "" >> "$MESSAGE_FILE"
    echo "---" >> "$MESSAGE_FILE"
    echo "" >> "$MESSAGE_FILE"

    # ============================
    # 6. 问题追踪(完整报告)
    # ============================
    echo "## 📋 用户问题追踪" >> "$MESSAGE_FILE"
    echo "" >> "$MESSAGE_FILE"
    if [ -f "/tmp/skill-details-$(date +%Y%m%d).md" ]; then
        cat "/tmp/skill-details-$(date +%Y%m%d).md" >> "$MESSAGE_FILE"
    else
        echo "- 无问题追踪" >> "$MESSAGE_FILE"
    fi
    echo "" >> "$MESSAGE_FILE"
    echo "---" >> "$MESSAGE_FILE"
    echo "" >> "$MESSAGE_FILE"

    # ============================
    # 7. 总结
    # ============================
    echo "## ✅ 检查结论" >> "$MESSAGE_FILE"
    echo "" >> "$MESSAGE_FILE"

    local has_issue=false
    local critical_count=0
    local warn_count=0

    # 检查 Plugin 检查结果(从日志提取状态)
    if [ -f "/tmp/health-plugin-$(date +%Y%m%d).log" ]; then
        local plugin_log="/tmp/health-plugin-$(date +%Y%m%d).log"
        # 只看最后一轮检查(避免重复)
        local last_check_lines=$(grep -n "=== 插件与健康检查完成 ===" "$plugin_log" | tail -1 | cut -d: -f1)
        if [ -n "$last_check_lines" ]; then
            # 从最后一轮完成标记往前找开始标记
            local start_line=$(grep -n "=== 插件与服务健康检查启动 ===" "$plugin_log" | tail -1 | cut -d: -f1)
            if [ -n "$start_line" ]; then
                # 提取这一轮的状态
                local error_count=$(sed -n "${start_line},${last_check_lines}p" "$plugin_log" | grep -c "状态: ERROR" 2>/dev/null || echo 0)
                local warn_count_plugin=$(sed -n "${start_line},${last_check_lines}p" "$plugin_log" | grep -c "状态: WARN" 2>/dev/null || echo 0)
                error_count=$(echo "$error_count" | tr -d ' \n')
                warn_count_plugin=$(echo "$warn_count_plugin" | tr -d ' \n')
                if [ "${error_count:-0}" -gt 0 ]; then
                    echo "🚨 发现 $error_count 个 ERROR 问题!" >> "$MESSAGE_FILE"
                    critical_count=$((critical_count + error_count))
                    has_issue=true
                fi
                if [ "${warn_count_plugin:-0}" -gt 0 ]; then
                    echo "⚠️ 发现 $warn_count_plugin 个 WARN 问题" >> "$MESSAGE_FILE"
                    warn_count=$((warn_count + warn_count_plugin))
                    has_issue=true
                fi
            fi
        fi
    fi

    # 检查安全高风险
    if [ -f "/tmp/security-report-$(date +%Y%m%d).md" ]; then
        local high_risk=$(grep -c "🔴 高" "/tmp/security-report-$(date +%Y%m%d).md" 2>/dev/null || echo 0)
        high_risk=$(echo "$high_risk" | tr -d '\n')
        if [ "${high_risk:-0}" -gt 0 ]; then
            echo "🔴 发现 $high_risk 个高风险安全问题!" >> "$MESSAGE_FILE"
            has_issue=true
        fi
    fi

    # 检查真实ERROR
    if [ -f "/tmp/log-analysis-$(date +%Y%m%d).json" ]; then
        local real_err=$(jq -r '.real_errors // 0' "/tmp/log-analysis-$(date +%Y%m%d).json" 2>/dev/null)
        real_err=$(echo "$real_err" | tr -d '\n')
        if [ "${real_err:-0}" -gt 5 ]; then
            echo "⚠️ 发现 $real_err 个真实ERROR" >> "$MESSAGE_FILE"
            has_issue=true
        fi
    fi

    if [ "$has_issue" = false ]; then
        echo "✅ **系统健康**:所有检查项正常" >> "$MESSAGE_FILE"
    else
        echo "" >> "$MESSAGE_FILE"
        echo "**问题统计**: 🚨 $critical_count 个 ERROR / ⚠️ $warn_count 个 WARN" >> "$MESSAGE_FILE"
    fi

    echo "" >> "$MESSAGE_FILE"
    echo "---" >> "$MESSAGE_FILE"
    echo "*报告时间: $(date '+%Y-%m-%d %H:%M:%S')*" >> "$MESSAGE_FILE"
}

# ============================
# 推送到钉钉
# ============================

push_to_ddingtalk() {
    local message="$1"

    CLIENT_ID="dingrq0f9cmarzaxi26d"
    CLIENT_SECRET="u03mM9OzhVRs_7QanuBoNtwISKU343a80HwZ58d2ORy2V13E0bLGo5XClupJTWbp"

    ACCESS_TOKEN=$(curl -s "https://oapi.dingtalk.com/gettoken?appkey=$CLIENT_ID&appsecret=$CLIENT_SECRET" | jq -r '.access_token')

    if [ -z "$ACCESS_TOKEN" ] || [ "$ACCESS_TOKEN" = "null" ]; then
        log "错误: 获取 access_token 失败"
        return 1
    fi

    # 修复(2026-08-22):
    # 1) msgParam 必须是 JSON 字符串({title,text} 的 tojson),传对象会被拒为 MissingmsgParam
    # 2) 消息经文件 + --rawfile 传入 jq,避免 --arg/--argjson 的 ARG_MAX(单参~128KB) 限制
    # 3) curl 用 --data-binary @file 读 body,避免 -d 走 argv 再次触发 ARG_MAX
    local tmpfile=$(mktemp)
    local payload_file=$(mktemp)
    printf '%s' "$message" > "$tmpfile"

    jq -n \
        --arg robotCode "$CLIENT_ID" \
        --argjson userIds '["132028256339857868"]' \
        --arg msgKey "sampleMarkdown" \
        --arg title "健康检查报告" \
        --rawfile msgText "$tmpfile" \
        '{robotCode: $robotCode, userIds: $userIds, msgKey: $msgKey, msgParam: (({title: $title, text: $msgText}) | tojson)}' > "$payload_file"

    rm -f "$tmpfile"

    local result=$(curl -s -X POST "https://api.dingtalk.com/v1.0/robot/oToMessages/batchSend" \
        -H "Content-Type: application/json" \
        -H "x-acs-dingtalk-access-token: $ACCESS_TOKEN" \
        --data-binary @"$payload_file")

    rm -f "$payload_file"

    # 成功判定:响应中必须存在 invalidStaffIdList 且为空;错误响应(无该字段/失败码)判为失败
    # 修复(2026-08-22): 原判断对空/错误响应会误报成功
    local success=$(echo "$result" | jq -r 'if (.invalidStaffIdList? != null) and ((.invalidStaffIdList | length) == 0) then "0" else "1" end' 2>/dev/null)
    if [ "$success" = "0" ]; then
        log "✅ 钉钉消息发送成功"
        return 0
    else
        log "⚠️ 钉钉发送结果: $result"
        return 1
    fi
}

# ============================
# 主流程
# ============================

main() {
    log "=== 生成完整详细报告 ==="
    
    generate_full_report
    
    if [ -f "$MESSAGE_FILE" ]; then
        local message=$(cat "$MESSAGE_FILE")
        log "报告长度: ${#message} 字符"
        
        # 如果消息太长，分段发送
        if [ ${#message} -gt 15000 ]; then
            log "消息较长，分段发送..."
            
            local workdir=$(mktemp -d)
            # 修复(2026-08-22): 原实现 head -100/tail 仅切两段，仍超钉钉单条上限(~20K字符)被拒。
            # 改用 split -C 12000 按行边界切成 ≤12000 字节的小段（不切断 UTF-8 多字节字符）。
            split -C 12000 -d "$MESSAGE_FILE" "$workdir/part-" || { log "⚠️ 分段失败"; rm -rf "$workdir"; return 1; }
            
            local part_files=("$workdir"/part-*)
            local total=${#part_files[@]}
            local ok=0
            local i=1
            for pf in "${part_files[@]}"; do
                local pmsg=$(cat "$pf")
                log "发送分段 $i/$total (${#pmsg} 字符)..."
                if push_to_ddingtalk "$pmsg"; then
                    ok=$((ok+1))
                fi
                sleep 1
                i=$((i+1))
            done
            rm -rf "$workdir"
            log "✅ 分段发送完成: $ok/$total"
        else
            push_to_ddingtalk "$message"
        fi
        
        log "✅ 完整详细报告已发送"
    else
        log "⚠️ 报告文件未生成"
    fi
    
    log "=== 告警聚合完成 ==="
}

main "$@"