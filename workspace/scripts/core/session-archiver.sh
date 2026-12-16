#!/bin/bash
# session-archiver.sh - Session 归档系统
# War Room Output: heartbeat-redesign
#
# 用法:
#   session-archiver.sh           # 默认 dry-run，只统计不改动
#   session-archiver.sh --apply   # 真正移动文件到 archive/
#
# 修复记录 2026-10-29:
#   1. set -e 下 ((x++)) 在 x=0 时返回 1 会终止脚本 → 改为 x=$((x+1))
#   2. 原来 glob *.json（只有 sessions.json 索引），改为 *.jsonl 会话文件
#   3. 归档动作默认 dry-run，需要显式 --apply 才移动（防误伤活跃会话）

SESSIONS_DIR="/root/.openclaw/agents/main/sessions"
ARCHIVE_DIR="/root/.openclaw/agents/main/sessions/archive"
PROTECTED_CONFIG="/root/.openclaw/workspace/config/heartbeat-protected.json"
LOG_FILE="/tmp/session-archive-$(date +%Y%m%d).log"
IDLE_HOURS="${IDLE_HOURS:-48}"

APPLY=false
for arg in "$@"; do
    case "$arg" in
        --apply) APPLY=true ;;
        --dry-run) APPLY=false ;;
    esac
done

mkdir -p "$ARCHIVE_DIR"

log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" | tee -a "$LOG_FILE"
}

# 主会话 ID
get_main_session() {
    local main_file="/root/.openclaw/agents/main/.session-id"
    [ -f "$main_file" ] && cat "$main_file" 2>/dev/null
}

# 受保护判定：主会话 / 钉钉会话 / 用户 ID
is_protected() {
    local session_id="$1"
    local session_file="$2"
    local main_session
    main_session=$(get_main_session)

    [ -n "$main_session" ] && [ "$session_id" = "$main_session" ] && return 0

    if [ -f "$session_file" ]; then
        # 只扫前 50 行，避免大文件全量读取
        if head -50 "$session_file" 2>/dev/null | grep -q 'ddingtalk'; then
            return 0
        fi
    fi

    case "$session_id" in
        *132028256339857868*) return 0 ;;
    esac

    return 1
}

# 归档单个会话；通过全局计数变量回传，避免子shell 丢计数
archived=0
protected_n=0
active=0
errors=0

archive_session() {
    local session_file="$1"
    local base
    base=$(basename "$session_file")
    local session_id="${base%%.jsonl*}"

    local last_active
    last_active=$(stat -c %Y "$session_file" 2>/dev/null || echo 0)
    [ "$last_active" = "0" ] && { errors=$((errors+1)); return; }

    local now age_hours
    now=$(date +%s)
    age_hours=$(( (now - last_active) / 3600 ))

    if [ "$age_hours" -lt "$IDLE_HOURS" ]; then
        active=$((active+1))
        return
    fi

    if is_protected "$session_id" "$session_file"; then
        protected_n=$((protected_n+1))
        log "  🔒 受保护，保留原处: $session_id （不活跃 ${age_hours}h）"
        return
    fi

    if [ "$APPLY" = true ]; then
        if mv "$session_file" "$ARCHIVE_DIR/" 2>/dev/null; then
            archived=$((archived+1))
            log "  📦 已归档: $session_id （不活跃 ${age_hours}h）"
        else
            errors=$((errors+1))
            log "  ⚠️  归档失败: $session_id"
        fi
    else
        archived=$((archived+1))
        log "  📦 [dry-run] 待归档: $session_id （不活跃 ${age_hours}h）"
    fi
}

main() {
    log "=== Session 归档系统启动（$([ "$APPLY" = true ] && echo 执行 || echo dry-run)，阈值 ${IDLE_HOURS}h）==="

    shopt -s nullglob
    for session_file in "$SESSIONS_DIR"/*.jsonl; do
        local b
        b=$(basename "$session_file")
        case "$b" in
            *.reset.*|*.bak-*|*.archived.*) continue ;;   # 历史残留，不在本检查范围
        esac
        archive_session "$session_file"
    done
    shopt -u nullglob

    log "=== Session 归档完成 ==="
    log "  $( [ "$APPLY" = true ] && echo 已归档 || echo 待归档 ): $archived"
    log "  受保护保留: $protected_n"
    log "  活跃(<${IDLE_HOURS}h): $active"
    log "  错误: $errors"

    echo "SESSION_ARCHIVED=$archived"
    echo "SESSION_PROTECTED=$protected_n"
    echo "SESSION_ACTIVE=$active"
    echo "SESSION_ERRORS=$errors"
    echo "SESSION_MODE=$([ "$APPLY" = true ] && echo apply || echo dry-run)"
}

main "$@"
