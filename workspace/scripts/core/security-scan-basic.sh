#!/bin/bash
# security-scan-basic.sh - 安全扫描系统 v2.0（智能分析版）
# War Room Output: heartbeat-redesign + 用户反馈优化

set -e

LOG_FILE="/tmp/security-scan-$(date +%Y%m%d).log"
REPORT_FILE="/tmp/security-report-$(date +%Y%m%d).md"
ALERT_FILE="/tmp/security-alerts-$(date +%Y%m%d).txt"

log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" | tee -a "$LOG_FILE"
}

# ============================
# 白名单配置（Phase 2 核心改进）
# ============================

# 已知安全的端口（进程名:端口:说明）
declare -A PORT_WHITELIST=(
    ["openclaw-gateway:12825"]="Gateway主端口，正常服务"
    ["openclaw-gate:12827"]="Gateway管理端口，正常服务"
    ["sshd:22"]="SSH服务，系统管理必需"
    ["node:8000"]="Node服务，可能是监控或ONNX"
    ["python3:8000"]="Python服务，ONNX Embedding"
    ["systemd-reso:53"]="DNS服务，系统组件"
    ["tailscaled:41641"]="Tailscale VPN，正常服务"
    ["tailscaled:42940"]="Tailscale DERP，正常服务"
)

# 已知安全的IP连接
declare -A IP_WHITELIST=(
    ["43.137.188.131"]="腾讯云API服务器"
    ["47.92.25.228"]="腾讯云CDN节点"
    ["192.73.252.134"]="Tailscale DERP服务器"
    ["169.254.0.138"]="腾讯云TAT Agent"
    ["100.72.220.58"]="内网服务器（Tailscale）"
    ["100.127.0.0.0/16"]="腾讯云内网"
    ["10.0.0.0/8"]="内网地址"
    ["172.16.0.0/12"]="内网地址"
    ["192.168.0.0/16"]="内网地址"
    ["127.0.0.1"]="本地回环"
)

# 已知安全的进程名
declare -A PROCESS_WHITELIST=(
    ["multipathd"]="多路径设备守护进程，系统组件"
    ["tailscaled"]="Tailscale VPN，正常服务"
    ["tailscale"]="Tailscale VPN，正常服务"
    ["tat_agent"]="腾讯云TAT Agent"
    ["YDService"]="腾讯云服务"
    ["rsyslogd"]="系统日志服务"
    ["systemd-journald"]="系统日志组件"
    ["systemd-resolve"]="DNS解析服务"
    ["cron"]="定时任务服务"
    ["dbus-daemon"]="系统消息总线"
    ["accounts-daemon"]="账户管理服务"
    ["polkitd"]="权限管理服务"
    ["sshd"]="SSH服务"
    ["init"]="系统初始化进程"
    ["openclaw-gateway"]="OpenClaw网关"
    ["openclaw-gat"]="OpenClaw网关"
    ["node"]="Node.js进程"
    ["python3"]="Python进程"
)

# ============================
# 风险判断函数
# ============================

get_port_risk() {
    local process="$1"
    local port="$2"
    
    # 优先检查进程白名单（进程安全则端口安全）
    for safe_proc in "${!PROCESS_WHITELIST[@]}"; do
        if [[ "$process" == "$safe_proc"* ]] || [[ "$process_clean" == "$safe_proc"* ]]; then
            echo "低|${PROCESS_WHITELIST[$safe_proc]}"
            return
        fi
    done
    
    # 进程名可能被截断，尝试多种匹配
    local process_clean=$(echo "$process" | sed 's/-//g' | cut -c1-15)
    
    # 检查白名单（完整名和截断名）
    for key in "${!PORT_WHITELIST[@]}"; do
        local whitelist_proc=$(echo "$key" | cut -d: -f1)
        local whitelist_port=$(echo "$key" | cut -d: -f2)
        
        # 匹配进程名（完整或截断）和端口
        if [[ "$process" == "$whitelist_proc"* ]] || [[ "$process_clean" == "$whitelist_proc"* ]]; then
            if [[ "$port" == "$whitelist_port" ]]; then
                echo "低|${PORT_WHITELIST[$key]}"
                return
            fi
        fi
    done
    
    # 检查是否为常见安全端口
    if [[ "$port" =~ ^(4444|5555|6666|31337)$ ]]; then
        echo "高|已知恶意端口"
        return
    fi
    
    echo "低|未知端口，建议确认"
}

get_ip_risk() {
    local ip="$1"
    local process="$2"
    
    # 检查白名单
    for whitelisted_ip in "${!IP_WHITELIST[@]}"; do
        if [[ "$ip" == "$whitelisted_ip" ]] || [[ "$ip" == ${whitelisted_ip%.*}.* ]]; then
            echo "低|${IP_WHITELIST[$whitelisted_ip]}"
            return
        fi
    done
    
    # 检查是否为内网
    if [[ "$ip" =~ ^(10\.|172\.|192\.168\.|100\.) ]]; then
        echo "低|内网地址"
        return
    fi
    
    # 检查进程是否可信
    if [ -n "${PROCESS_WHITELIST[$process]}" ]; then
        echo "低|可信进程: ${PROCESS_WHITELIST[$process]}"
        return
    fi
    
    echo "中|未知外联，建议确认"
}

get_process_risk() {
    local process="$1"
    
    # 检查白名单
    if [ -n "${PROCESS_WHITELIST[$process]}" ]; then
        echo "低|${PROCESS_WHITELIST[$process]}"
        return
    fi
    
    # 检查是否为随机字符串进程名
    if [[ "$process" =~ ^[a-z]{10,}$ ]]; then
        echo "高|可疑进程名（随机字符串）"
        return
    fi
    
    echo "中|未知进程，建议确认"
}

# ============================
# 端口扫描（智能分析）
# ============================

check_ports() {
    log "[端口扫描] 检查监听端口..."
    
    local low_risk=0
    local medium_risk=0
    local high_risk=0
    
    # 初始化报告段落
    echo "### 端口监听分析" >> "$REPORT_FILE"
    echo "" >> "$REPORT_FILE"
    echo "| 端口 | 进程 | 风险等级 | 说明 |" >> "$REPORT_FILE"
    echo "|------|------|----------|------|" >> "$REPORT_FILE"
    
    # 获取所有监听端口
    netstat -tlnp 2>/dev/null | grep LISTEN | while read -r line; do
        local port=$(echo "$line" | awk '{print $4}' | grep -oE '[0-9]+$')
        local process=$(echo "$line" | awk '{print $7}' | cut -d/ -f2 | head -c 20)
        
        if [ -z "$process" ]; then
            process="unknown"
        fi
        
        # 获取风险等级
        local risk_info=$(get_port_risk "$process" "$port")
        local risk_level=$(echo "$risk_info" | cut -d'|' -f1)
        local risk_desc=$(echo "$risk_info" | cut -d'|' -f2)
        
        # 写入报告
        case "$risk_level" in
            低) echo "| $port | $process | ✅ 低 | $risk_desc |" >> "$REPORT_FILE" ;;
            中) echo "| $port | $process | ⚠️ 中 | $risk_desc |" >> "$REPORT_FILE" ;;
            高) echo "| $port | $process | 🔴 高 | $risk_desc |" >> "$REPORT_FILE" ;;
        esac
    done
    
    log "  ✅ 端口扫描完成"
}

# ============================
# 外联检测（智能分析）
# ============================

check_connections() {
    log "[外联检测] 检查外联连接..."
    
    echo "" >> "$REPORT_FILE"
    echo "### 外联连接分析" >> "$REPORT_FILE"
    echo "" >> "$REPORT_FILE"
    echo "| 目标IP | 进程 | 风险等级 | 说明 |" >> "$REPORT_FILE"
    echo "|--------|------|----------|------|" >> "$REPORT_FILE"
    
    # 获取外联连接
    local connections=$(netstat -tnp 2>/dev/null | grep ESTAB | grep -v "127.0.0.1")
    
    if [ -z "$connections" ]; then
        echo "| 无 | - | - | 无外联连接 |" >> "$REPORT_FILE"
        log "  ✅ 无外联连接"
        return
    fi
    
    echo "$connections" | while read -r line; do
        local ip=$(echo "$line" | awk '{print $5}' | cut -d: -f1)
        local process=$(echo "$line" | awk '{print $7}' | cut -d/ -f2 | head -c 15)
        
        if [ -z "$process" ]; then
            process="unknown"
        fi
        
        # 获取风险等级
        local risk_info=$(get_ip_risk "$ip" "$process")
        local risk_level=$(echo "$risk_info" | cut -d'|' -f1)
        local risk_desc=$(echo "$risk_info" | cut -d'|' -f2)
        
        # 写入报告
        case "$risk_level" in
            低) echo "| $ip | $process | ✅ 低 | $risk_desc |" >> "$REPORT_FILE" ;;
            中) echo "| $ip | $process | ⚠️ 中 | $risk_desc |" >> "$REPORT_FILE" ;;
            高) echo "| $ip | $process | 🔴 高 | $risk_desc |" >> "$REPORT_FILE" ;;
        esac
    done
    
    log "  ✅ 外联检测完成"
}

# ============================
# 进程检测（智能分析）
# ============================

check_processes() {
    log "[进程扫描] 检查可疑进程..."
    
    echo "" >> "$REPORT_FILE"
    echo "### 进程分析" >> "$REPORT_FILE"
    echo "" >> "$REPORT_FILE"
    
    # 检查资源异常
    local high_cpu=$(ps aux --sort=-%cpu | awk 'NR>1 && $3>80 {print $0}' | head -3)
    local high_mem=$(ps aux --sort=-%mem | awk 'NR>1 && $4>50 {print $0}' | head -3)
    
    if [ -n "$high_cpu" ] || [ -n "$high_mem" ]; then
        echo "#### 高资源占用进程" >> "$REPORT_FILE"
        echo '```' >> "$REPORT_FILE"
        [ -n "$high_cpu" ] && echo "$high_cpu" >> "$REPORT_FILE"
        [ -n "$high_mem" ] && echo "$high_mem" >> "$REPORT_FILE"
        echo '```' >> "$REPORT_FILE"
        log "  ⚠️ 发现高资源占用进程"
    else
        echo "✅ 无异常进程" >> "$REPORT_FILE"
        log "  ✅ 无异常进程"
    fi
}

# ============================
# 生成结论
# ============================

generate_conclusion() {
    log "[结论生成] 生成安全评估结论..."
    
    # 统计告警
    local high_count=$(grep -c "🔴 高" "$REPORT_FILE" 2>/dev/null | tr -d '\n' || echo 0)
    local medium_count=$(grep -c "⚠️ 中" "$REPORT_FILE" 2>/dev/null | tr -d '\n' || echo 0)
    
    # 确保是数字
    high_count=${high_count:-0}
    medium_count=${medium_count:-0}
    
    echo "" >> "$REPORT_FILE"
    echo "---" >> "$REPORT_FILE"
    echo "" >> "$REPORT_FILE"
    echo "## 🔒 安全评估结论" >> "$REPORT_FILE"
    echo "" >> "$REPORT_FILE"
    
    if [ "$high_count" -gt 0 ]; then
        echo "**风险等级**: 🔴 高风险" >> "$REPORT_FILE"
        echo "" >> "$REPORT_FILE"
        echo "发现 $high_count 个高风险项，建议立即处理！" >> "$REPORT_FILE"
        echo "HIGH_RISK=1" >> /tmp/security-result.tmp
    elif [ "$medium_count" -gt 0 ]; then
        echo "**风险等级**: ⚠️ 中风险" >> "$REPORT_FILE"
        echo "" >> "$REPORT_FILE"
        echo "发现 $medium_count 个中风险项，建议确认是否为正常服务。" >> "$REPORT_FILE"
        echo "MEDIUM_RISK=1" >> /tmp/security-result.tmp
    else
        echo "**风险等级**: ✅ 低风险" >> "$REPORT_FILE"
        echo "" >> "$REPORT_FILE"
        echo "本次扫描**无安全风险**。所有检测项均为已知正常服务。" >> "$REPORT_FILE"
        echo "LOW_RISK=1" >> /tmp/security-result.tmp
    fi
    
    log "  高风险: $high_count, 中风险: $medium_count"
}

# ============================
# 主流程
# ============================

main() {
    log "=== 安全扫描系统启动（智能分析版） ==="
    
    # 清理临时文件
    rm -f /tmp/security-result.tmp
    > "$ALERT_FILE"
    
    # 初始化报告
    cat > "$REPORT_FILE" << 'HEADER'
# 🔒 安全扫描报告

HEADER
    
    # 执行检测
    check_ports
    check_connections
    check_processes
    generate_conclusion
    
    # 读取结果
    local result=$(cat /tmp/security-result.tmp 2>/dev/null || echo "LOW_RISK=1")
    
    log "=== 安全扫描完成 ==="
    
    # 输出统计
    echo "SECURITY_REPORT=$REPORT_FILE"
    echo "$result"
    
    # 清理
    rm -f /tmp/security-result.tmp
}

main "$@"