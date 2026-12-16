#!/bin/bash
# 元认知层：知识盲区扫描脚本
# 功能：分析对话日志，发现知识盲区，扫描完成后立即通知用户

export PATH="/root/.nvm/versions/node/v22.22.2/bin:/root/.local/share/pnpm:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
export IMA_OPENAPI_CLIENTID="34e21f3bd32e5c4e8576e2b4062c27dd"
export IMA_OPENAPI_APIKEY="4s4RHRfsvh6iB/Lu9hanvCdhJ/T39DeeAMJ8FE51+OdO7vjQk6PuNWj5fo+RVLTLkVJl5tM4FQ=="

LOG_FILE="/tmp/meta-cognition.log"
DATE=$(date +%Y-%m-%d)
OUTPUT_DIR="/root/.openclaw/workspace/meta-cognition"
DDINGTALK_USER="132028256339857868"

log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" | tee -a "$LOG_FILE"
}

# 发送钉钉通知
notify_user() {
    local message="$1"
    /root/.local/share/pnpm/openclaw message send \
        --channel ddingtalk \
        --target "$DDINGTALK_USER" \
        --message "$message" 2>> "$LOG_FILE"
}

# 扫描盲区
scan_blind_spots() {
    log "开始元认知扫描..."
    
    local output_file="${OUTPUT_DIR}/blind-spots/daily-${DATE}.md"
    
    # 扫描 Gateway 日志中的"不确定"表达
    local uncertain_count=$(grep -h "不确定\|不知道\|无法确定\|可能需要\|建议咨询" /tmp/openclaw/openclaw-2026-*.log 2>/dev/null | wc -l || echo "0")
    
    # 扫描错误表达
    local error_count=$(grep -h "error\|Error\|失败\|fail" /tmp/openclaw/openclaw-2026-*.log 2>/dev/null | wc -l || echo "0")
    
    # 扫描超时
    local timeout_count=$(grep -h "timeout\|Timeout" /tmp/openclaw/openclaw-2026-*.log 2>/dev/null | wc -l || echo "0")
    
    # 生成报告
    cat > "$output_file" << EOF
# 每日盲区扫描 - ${DATE}

## 统计

- 不确定表达次数：${uncertain_count}
- 错误次数：${error_count}
- 超时次数：${timeout_count}

## 潜在盲区

（需要进一步分析的具体问题）

## 改进建议

1. 记录具体盲区
2. 制定优化目标

---
*由小思自动生成*
EOF

    log "盲区扫描完成: $output_file"
    
    # 立即通知用户
    local notify_msg="🧠 元认知扫描完成

📊 今日统计：
- 不确定表达：${uncertain_count} 次
- 错误次数：${error_count} 次
- 超时次数：${timeout_count} 次

📁 报告已生成：${output_file}

是否需要分析具体盲区并优化？"
    
    notify_user "$notify_msg"
    
    echo "$output_file"
}

# 执行
scan_blind_spots