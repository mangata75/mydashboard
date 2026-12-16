#!/bin/bash
# Session 清理脚本
# 清理僵尸进程和不活跃的 session

LOG_FILE="/tmp/session-cleanup.log"
TIMESTAMP=$(date '+%Y-%m-%d %H:%M:%S')
SESSION_DIR="/root/.openclaw/agents/main/sessions"
MAIN_SESSION_ID="97250351-cbfd-4eba-8844-b44e89ab3a44"

echo "[$TIMESTAMP] === Session 清理检查开始 ===" >> "$LOG_FILE"

# 1. 检查并清理测试僵尸进程（sleep 超过 2400 秒 = 40 分钟）
echo "[$TIMESTAMP] [1] 检查测试僵尸进程..." >> "$LOG_FILE"
ZOMBIE_PIDS=$(pgrep -f "sleep [0-9]+")
if [ -n "$ZOMBIE_PIDS" ]; then
    echo "[$TIMESTAMP] 发现测试僵尸进程: $ZOMBIE_PIDS" >> "$LOG_FILE"
    for pid in $ZOMBIE_PIDS; do
        ELAPSED=$(ps -o etimes= -p "$pid" 2>/dev/null | tr -d ' ')
        if [ -n "$ELAPSED" ] && [ "$ELAPSED" -gt 2400 ]; then
            kill -9 "$pid" 2>/dev/null && echo "[$TIMESTAMP] ✅ 清理僵尸进程 PID: $pid (运行 ${ELAPSED}s)" >> "$LOG_FILE"
        else
            echo "[$TIMESTAMP] ⏭️ 跳过 PID: $pid (运行 ${ELAPSED}s < 2400s，不满足清理条件)" >> "$LOG_FILE"
        fi
    done
else
    echo "[$TIMESTAMP] 未发现测试僵尸进程" >> "$LOG_FILE"
fi

# 2. 检查孤立的 retry-wrapper 进程
echo "[$TIMESTAMP] [2] 检查孤立的 retry-wrapper 进程..." >> "$LOG_FILE"
ORPHAN_WRAPPERS=$(pgrep -f "retry-wrapper.sh")
if [ -n "$ORPHAN_WRAPPERS" ]; then
    for pid in $ORPHAN_WRAPPERS; do
        PARENT_PID=$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')
        if [ -z "$PARENT_PID" ] || [ "$PARENT_PID" = "1" ]; then
            kill -9 "$pid" 2>/dev/null && echo "[$TIMESTAMP] ✅ 清理孤立的 wrapper PID: $pid" >> "$LOG_FILE"
        else
            echo "[$TIMESTAMP] ⏭️ 跳过 wrapper PID: $pid (有父进程 $PARENT_PID)" >> "$LOG_FILE"
        fi
    done
else
    echo "[$TIMESTAMP] 未发现孤立的 wrapper 进程" >> "$LOG_FILE"
fi

# 3. 检查孤立的 openclaw-agent 进程（运行超过 1 小时告警）
echo "[$TIMESTAMP] [3] 检查孤立的 openclaw-agent 进程..." >> "$LOG_FILE"
AGENT_PIDS=$(pgrep -f "openclaw-agent")
if [ -n "$AGENT_PIDS" ]; then
    for pid in $AGENT_PIDS; do
        ELAPSED=$(ps -o etimes= -p "$pid" 2>/dev/null | tr -d ' ')
        if [ -n "$ELAPSED" ] && [ "$ELAPSED" -gt 3600 ]; then
            echo "[$TIMESTAMP] ⚠️ 发现长时间运行的 agent PID: $pid (运行 ${ELAPSED}s)，需人工确认" >> "$LOG_FILE"
        else
            echo "[$TIMESTAMP] ⏭️ agent PID: $pid 运行 ${ELAPSED}s < 3600s，保留" >> "$LOG_FILE"
        fi
    done
else
    echo "[$TIMESTAMP] 未发现孤立的 agent 进程" >> "$LOG_FILE"
fi

# 4. 清理不活跃的 session 文件（超过 24 小时，非主会话）
echo "[$TIMESTAMP] [4] 检查不活跃的 session 文件..." >> "$LOG_FILE"
CLEANED_COUNT=0
KEPT_COUNT=0

for f in "$SESSION_DIR"/*.jsonl; do
    [ -f "$f" ] || continue
    
    filename=$(basename "$f")
    session_id="${filename%.jsonl}"
    
    # 跳过主会话
    if [ "$session_id" = "$MAIN_SESSION_ID" ]; then
        KEPT_COUNT=$((KEPT_COUNT + 1))
        echo "[$TIMESTAMP] 🔒 主会话保留: $session_id" >> "$LOG_FILE"
        continue
    fi
    
    # 跳过 reset 文件（已归档）
    if [[ "$filename" == *.reset.* ]] || [[ "$filename" == *.deleted.* ]]; then
        continue
    fi
    
    # 计算不活跃时间
    mtime=$(stat -c %Y "$f")
    now=$(date +%s)
    age=$((now - mtime))
    age_hours=$((age / 3600))
    
    # 超过 24 小时（86400 秒）清理
    if [ $age -gt 86400 ]; then
        # 移动到归档目录而不是直接删除
        mkdir -p "$SESSION_DIR/archive"
        mv "$f" "$SESSION_DIR/archive/${filename}.archived.$(date +%Y%m%d%H%M%S)"
        echo "[$TIMESTAMP] 🗑️ 清理不活跃 session: $session_id (不活跃 ${age_hours}h)" >> "$LOG_FILE"
        CLEANED_COUNT=$((CLEANED_COUNT + 1))
    else
        KEPT_COUNT=$((KEPT_COUNT + 1))
        echo "[$TIMESTAMP] ⏭️ 保留: $session_id (不活跃 ${age_hours}h < 24h)" >> "$LOG_FILE"
    fi
done

echo "[$TIMESTAMP] Session 清理统计: 清理 $CLEANED_COUNT 个, 保留 $KEPT_COUNT 个" >> "$LOG_FILE"

echo "[$TIMESTAMP] === Session 清理检查完成 ===" >> "$LOG_FILE"

# 输出日志（最后 25 行）
echo ""
echo "=== 清理日志 ==="
tail -25 "$LOG_FILE"
