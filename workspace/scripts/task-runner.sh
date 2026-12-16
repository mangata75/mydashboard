#!/bin/bash
# OpenClaw 每日任务执行脚本

set -e

export PATH="/root/.nvm/versions/node/v22.22.2/bin:/root/.local/share/pnpm:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
export OPENCLAW_CONFIG_PATH="/root/.openclaw/openclaw.json"

LOG_FILE="/tmp/openclaw-task-runner.log"
DDINGTALK_USER="132028256339857868"

log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" | tee -a "$LOG_FILE"
}

# 获取当前时间
HOUR=$(date +%H)

# 钉钉发送带重试 + 随机抖动（避开整点 QPS 限流）
send_dingtalk() {
    local msg="$1"
    local attempt=1
    local max_attempts=4
    # 首次发送前随机等待 0-3 秒，错开整点高峰
    sleep $((RANDOM % 4))

    while [ "$attempt" -le "$max_attempts" ]; do
        if /root/.local/share/pnpm/openclaw message send \
            --channel ddingtalk \
            --target "$DDINGTALK_USER" \
            --message "$msg" \
            2>> "$LOG_FILE"; then
            return 0
        fi
        log "消息发送失败 (第 ${attempt}/${max_attempts} 次)，${attempt}s 后重试..."
        sleep "$attempt"
        attempt=$((attempt + 1))
    done
    log "消息发送失败 (已重试 ${max_attempts} 次，放弃)"
    return 1
}

# 根据时间决定执行哪个任务
send_task_notification() {
    local task_name="$1"
    local task_desc="$2"
    
    log "发送任务提醒: $task_name"
    
    send_dingtalk "⏰ $task_name 时间到！\n\n$task_desc\n\n请回复「执行 $task_name」开始任务"
}

case "$HOUR" in
    06)
        send_task_notification "📚 LLM Course" "今天是矩阵基础学习"
        ;;
    09)
        send_task_notification "📰 新闻简报" "互联网科技/经济/AI/智能眼镜/智能汽车"
        ;;
    14)
        log "执行 GitHub Trending 任务"
        bash /root/.openclaw/workspace/scripts/github-trending.sh
        ;;
    20)
        log "执行性格分析任务"
        bash /root/.openclaw/workspace/scripts/personality-analysis.sh
        ;;
    *)
        log "未知时间: $HOUR"
        exit 1
        ;;
esac

log "任务提醒已发送"
