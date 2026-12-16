#!/bin/bash
# process-cleaner.sh - 进程清理系统
# War Room Output: heartbeat-redesign

set -e

LOG_FILE="/tmp/process-clean-$(date +%Y%m%d).log"

log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" | tee -a "$LOG_FILE"
}

# 解析运行时长到秒（支持纯秒 / MM:SS / HH:MM:SS / D-HH:MM:SS）
# 修复：10# 强制十进制，避免带前导零的分钟被 bash 当八进制解析（如 09:30 → 报错）
runtime_to_seconds() {
    local runtime="$1"
    [ -z "$runtime" ] && { echo 0; return; }
    if echo "$runtime" | grep -q ':'; then
        local days=0
        if [[ "$runtime" == *-* ]]; then
            days=$((10#${runtime%%-*}))
            runtime="${runtime#*-}"
        fi
        local hh=0 mm=0 ss=0 fields
        IFS=':' read -r -a fields <<< "$runtime"
        case "${#fields[@]}" in
            2) mm=$((10#${fields[0]})); ss=$((10#${fields[1]})) ;;
            3) hh=$((10#${fields[0]})); mm=$((10#${fields[1]})); ss=$((10#${fields[2]})) ;;
            *) echo 0; return ;;
        esac
        echo $((days * 86400 + hh * 3600 + mm * 60 + ss))
    else
        echo $((10#$runtime))
    fi
}

# 清理僵尸进程（sleep 测试进程 > 2400s）
clean_zombies() {
    log "[僵尸进程] 检查 sleep 测试进程..."
    
    local cleaned=0
    
    # 查找长时间运行的 sleep 进程
    while IFS= read -r line; do
        if [ -z "$line" ]; then
            continue
        fi
        
        local pid=$(echo "$line" | awk '{print $2}')
        local runtime=$(echo "$line" | awk '{print $10}')
        
        # 转换时间格式（MM:SS / HH:MM:SS / 纯秒 / D-HH:MM:SS）
        local seconds=$(runtime_to_seconds "$runtime")
        
        if [ "$seconds" -gt 2400 ] 2>/dev/null; then
            log "  🧹 清理僵尸进程: PID=$pid (运行 ${seconds}s)"
            kill -9 "$pid" 2>/dev/null || true
            ((cleaned++))
        fi
    done < <(ps aux | awk '/sleep/ {print}' 2>/dev/null)
    
    if [ "$cleaned" -eq 0 ]; then
        log "  ✅ 无僵尸进程"
    fi
    
    echo "ZOMBIES_CLEANED=$cleaned"
}

# 清理孤立进程（无父进程的 retry-wrapper）
clean_orphans() {
    log "[孤立进程] 检查孤立的 retry-wrapper..."
    
    local cleaned=0
    
    # 查找 retry-wrapper 进程
    while IFS= read -r line; do
        if [ -z "$line" ]; then
            continue
        fi
        
        local pid=$(echo "$line" | awk '{print $2}')
        local ppid=$(echo "$line" | awk '{print $3}')
        
        # 检查父进程是否存在
        if ! ps -p "$ppid" > /dev/null 2>&1; then
            log "  🧹 清理孤立进程: PID=$pid (父进程 $ppid 已不存在)"
            kill "$pid" 2>/dev/null || true
            ((cleaned++))
        fi
    done < <(ps aux | awk '/retry-wrapper/ {print}' 2>/dev/null)
    
    if [ "$cleaned" -eq 0 ]; then
        log "  ✅ 无孤立进程"
    fi
    
    echo "ORPHANS_CLEANED=$cleaned"
}

# 警告长时间运行的 agent（不自动清理）
warn_long_agents() {
    log "[长时间 Agent] 检查长时间运行的 agent..."
    
    local warned=0
    
    while IFS= read -r line; do
        if [ -z "$line" ]; then
            continue
        fi
        
        local pid=$(echo "$line" | awk '{print $2}')
        local runtime=$(echo "$line" | awk '{print $10}')
        
        # 转换时间格式（MM:SS / HH:MM:SS / 纯秒 / D-HH:MM:SS）
        local seconds=$(runtime_to_seconds "$runtime")
        
        local hours=$((seconds / 3600))
        
        if [ "$seconds" -gt 3600 ] 2>/dev/null; then
            log "  ⚠️  长时间运行的 agent: PID=$pid (运行 ${hours}h)"
            ((warned++))
        fi
    done < <(ps aux | awk '/openclaw-agent/ {print}' 2>/dev/null)
    
    if [ "$warned" -eq 0 ]; then
        log "  ✅ 无长时间运行的 agent"
    fi
    
    echo "AGENTS_WARNED=$warned"
}

# 主流程
main() {
    log "=== 进程清理系统启动 ==="
    
    local zombies=$(clean_zombies)
    local orphans=$(clean_orphans)
    local agents=$(warn_long_agents)
    
    log "=== 进程清理完成 ==="
    
    # 输出统计
    echo "$zombies"
    echo "$orphans"
    echo "$agents"
}

main "$@"
