#!/bin/bash
# GitHub Trending 候选池分类推送脚本（2026-10-13 固化）
# 功能: fetch 50 候选 → 分类生成 md + 图表 → 发送钉钉
# 与 github-trending.sh（top5 推送）互补：本脚本发「剩余候选全览 + 分类图表」
#
# 用法: github-trend-candidates.sh [--dry-run]
# 可配置: GITHUB_API_BASE / DRY_RUN / GITHUB_TOKEN（.github-token 或环境变量）

set -e

export PATH="/root/.nvm/versions/node/v22.22.2/bin:/root/.local/share/pnpm:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

LOG_FILE="/tmp/openclaw-task-runner.log"
DDINGTALK_USER="132028256339857868"
DATE=$(date +%Y-%m-%d)
DATE_30DAYS=$(date -d '-30 days' +%Y-%m-%d)
DATE_7DAYS=$(date -d '-7 days' +%Y-%m-%d)
GITHUB_API_BASE="${GITHUB_API_BASE:-https://api.github.com}"
DRY_RUN="${DRY_RUN:-0}"
WORKSPACE="/root/.openclaw/workspace"
OUT_MD="$WORKSPACE/github-trend-candidates-$DATE.md"
OUT_PNG="/tmp/github-trend-candidates-$DATE.png"

log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" | tee -a "$LOG_FILE"
}

# 加载 token（.github-token 或环境变量）
TOKEN_FILE="/root/.openclaw/workspace/scripts/news/.github-token"
if [ -z "${GITHUB_TOKEN:-}" ] && [ -s "$TOKEN_FILE" ]; then
    export GITHUB_TOKEN="$(cat "$TOKEN_FILE" | tr -d '[:space:]')"
    log "已从 .github-token 加载 GITHUB_TOKEN"
fi

# 发送封装（DRY_RUN 支持）
send_file() {
    local file="$1"
    local name="$2"
    if [ "$DRY_RUN" = "1" ]; then
        echo "[DRY-RUN] 发送文件: $name"
        return 0
    fi
    /root/.openclaw/workspace/scripts/send-file-to-ddingtalk.sh "$file" "$DDINGTALK_USER" "$name"
}

# ========== fetch 50 候选（复用 github-trending.sh 加固逻辑） ==========
FETCH_ERR=""
fetch_github() {
    local query="$1"
    local out_file="$2"
    local url="${GITHUB_API_BASE}/search/repositories?q=(${query})+stars:>200+created:>${DATE_30DAYS}+pushed:>${DATE_7DAYS}&sort=stars&order=desc&per_page=20"
    local attempt=1
    local max_attempts=3
    local code=""
    local body_file=""
    local auth_headers=()
    [ -n "${GITHUB_TOKEN:-}" ] && auth_headers=(-H "Authorization: Bearer ${GITHUB_TOKEN}")

    while [ "$attempt" -le "$max_attempts" ]; do
        body_file=$(mktemp)
        local start_ts=$(date +%s)
        code=$(curl -s -o "$body_file" -w '%{http_code}' \
            --connect-timeout 10 --max-time 30 \
            -H "User-Agent: openclaw-trending" \
            -H "Accept: application/vnd.github+json" \
            -H "X-GitHub-Api-Version: 2022-11-28" \
            "${auth_headers[@]}" \
            "$url" 2>/dev/null) || code="000"
        local dur=$(( $(date +%s) - start_ts ))

        if [ "$code" = "200" ]; then
            mv "$body_file" "$out_file"
            log "查询成功: ${query:0:40}... (HTTP 200, ${dur}s)"
            FETCH_ERR=""
            return 0
        fi
        rm -f "$body_file"
        case "$code" in
            000) FETCH_ERR="网络错误/超时(${dur}s)" ;;
            403) FETCH_ERR="GitHub 拒绝(403, 可能 API 限流)" ;;
            429) FETCH_ERR="GitHub 限流(429)" ;;
            5*)  FETCH_ERR="GitHub 服务端错误($code)" ;;
            *)   FETCH_ERR="HTTP $code" ;;
        esac
        if [ "$attempt" -lt "$max_attempts" ]; then
            local backoff=$(( attempt * 3 ))
            log "查询失败: $FETCH_ERR (第${attempt}次), ${backoff}s 后重试..."
            sleep "$backoff"
        else
            log "查询最终失败: $FETCH_ERR (已尝试 ${max_attempts} 次)"
        fi
        attempt=$((attempt + 1))
    done
    return 1
}

# ========== 主流程 ==========
log "GitHub 候选池分类任务开始..."

QUERIES=(
    "ai+OR+llm+OR+agent+OR+gpt+OR+model+OR+mcp"
    "plugin+OR+extension+OR+vscode+OR+cursor+OR+copilot+OR+browser"
    "tool+OR+cli+OR+dashboard+OR+framework+OR+sdk+OR+automation"
)

TMPDIR=$(mktemp -d)
ALL_FILE="$TMPDIR/all.json"
echo "[]" > "$ALL_FILE"
FAIL_COUNT=0

for QUERY in "${QUERIES[@]}"; do
    ITEMS_FILE="$TMPDIR/items-${RANDOM}.json"
    if fetch_github "$QUERY" "$ITEMS_FILE"; then
        python3 - "$ITEMS_FILE" "$ALL_FILE" <<'PY' 2>/dev/null || true
import json, sys
items_file, all_file = sys.argv[1], sys.argv[2]
try:
    with open(items_file) as f: data = json.load(f)
    items = data.get('items', []) if isinstance(data, dict) else []
    with open(all_file) as f: a = json.load(f)
    seen = {x.get('id') for x in a}
    for x in items:
        if x.get('id') not in seen:
            a.append(x); seen.add(x.get('id'))
    with open(all_file, 'w') as f: json.dump(a, f)
except Exception: pass
PY
    else
        FAIL_COUNT=$((FAIL_COUNT + 1))
    fi
    sleep 1
done

ITEM_COUNT=$(python3 -c "import json; print(len(json.load(open('$ALL_FILE'))))" 2>/dev/null || echo 0)
log "共获取 $ITEM_COUNT 个项目 (失败 ${FAIL_COUNT}/3 次查询)"

if [ "$ITEM_COUNT" -eq 0 ]; then
    log "无数据，跳过发送"
    rm -rf "$TMPDIR"
    exit 0
fi

# 生成 md + 图表
log "生成 md + 图表..."
python3 /root/.openclaw/workspace/scripts/news/github-trend-candidates.py "$ALL_FILE" "$OUT_MD" "$OUT_PNG" 2>/dev/null || {
    log "⚠️ 生成失败"
    rm -rf "$TMPDIR"
    exit 1
}

rm -rf "$TMPDIR"

# 发送钉钉
send_file "$OUT_MD" "GitHubTrend-候选池分类全览-$DATE.md"
if [ -f "$OUT_PNG" ]; then
    send_file "$OUT_PNG" "GitHubTrend-候选池分类图表-$DATE.png"
else
    log "⚠️ 图表未生成（可能缺 Pillow/字体），仅发送 md"
fi

log "GitHub 候选池分类任务完成"
