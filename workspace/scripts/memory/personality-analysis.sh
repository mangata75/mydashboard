#!/bin/bash
# 性格分析自动推送脚本

set -e

export PATH="/root/.nvm/versions/node/v22.22.2/bin:/root/.local/share/pnpm:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

LOG_FILE="/tmp/openclaw-task-runner.log"
DDINGTALK_USER="132028256339857868"
DATE=$(date +%Y-%m-%d)

log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" | tee -a "$LOG_FILE"
}

# 钉钉发送带重试（避开整点 QPS 限流）
send_dingtalk() {
    local msg="$1"
    local attempt=1
    local max_attempts=4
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

log "开始执行性格分析推送..."

# 读取今日 memory 文件
MEM_FILE="/root/.openclaw/workspace/memory/${DATE}.md"
if [ ! -f "$MEM_FILE" ]; then
    log "今日记忆文件不存在: $MEM_FILE"
    send_dingtalk "⚠️ 今日（${DATE}）暂无对话记录，性格分析跳过。"
    exit 0
fi

# 提取性格分析部分（从 "## 性格特点" 到文件末尾）
ANALYSIS=$(sed -n '/## 性格特点/,$p' "$MEM_FILE" 2>/dev/null)

if [ -z "$ANALYSIS" ]; then
    log "未找到性格分析内容"
    send_dingtalk "⚠️ 今日记忆文件中没有性格分析内容。"
    exit 0
fi

# 格式化输出
FORMATTED=$(echo "$ANALYSIS" | python3 -c "
import sys
lines = sys.stdin.read().split('\n')
output = f'---\\n## 🧑‍🏫 {sys.argv[1]} 性格与能力分析\\n'
for line in lines:
    line = line.strip()
    if not line:
        continue
    # 处理标题
    if line.startswith('### '):
        title = line[4:]
        emoji = {'优点': '✅', '缺点': '⚠️', '建议': '💡'}.get(title, '•')
        output += f'\\n### {emoji} {title}\\n'
    elif line.startswith('## '):
        title = line[3:]
        output += f'\\n## {title}\\n'
    elif line.startswith('1. ') or line.startswith('2. ') or line.startswith('3. '):
        # 保留编号列表
        output += f'{line}\\n'
    elif line.startswith('- '):
        output += f'{line}\\n'
    else:
        output += f'{line}\\n'

output += '\\n---\\n> 自动推送时间: 20:00 | 数据来源: 今日对话记忆分析'
print(output)
" "$DATE" 2>/dev/null)

if [ -z "$FORMATTED" ]; then
    log "格式化失败"
    exit 1
fi

# 发送
log "推送性格分析结果..."
send_dingtalk "$FORMATTED"

log "性格分析推送完成"