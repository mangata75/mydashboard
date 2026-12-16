#!/bin/bash
# GitHub Trending 任务执行脚本（2026-10-13 异常健壮性加固版）
# 拆分多次查询避免 GitHub API 关键词限制
#
# 加固点：
#   1. curl 超时（连接 10s / 总 30s），避免挂起
#   2. User-Agent + Accept 头（GitHub API 要求 UA，缺失可能 403）
#   3. HTTP 状态码检测（非 200 即失败，不再静默吞错）
#   4. 指数退避重试（429/5xx/网络错误/超时 → 3s/6s/9s 退避，最多 3 次）
#   5. 3 次查询独立隔离：单次失败记录原因，其余查询继续，不"一损俱损"
#   6. 降级通知带失败原因（区分 403 限流 / 429 / 5xx / 超时 / 网络错误）
#   7. 可选 GITHUB_TOKEN：携带 Authorization 头，限流额度 10→30 次/分
#   8. 可选 GITHUB_API_BASE：可指向 mock server 用于自测（生产默认官方 API）
#   9. DRY_RUN=1：不实际发送钉钉，输出到日志（自测用）
#
# 历史故障复盘（2026-09-17 实证）：curl -s 未加 -f 且无状态码检测，
# 3 次 curl 均秒回失败（瞬时连接故障）被静默吞掉 → 解析空 → 降级警告。
# 本版根治：每次失败记录 HTTP 码 + 耗时 + 原因，可重试错误自动重试。

set -e

export PATH="/root/.nvm/versions/node/v22.22.2/bin:/root/.local/share/pnpm:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

LOG_FILE="/tmp/openclaw-task-runner.log"
DDINGTALK_USER="132028256339857868"
DATE=$(date +%Y-%m-%d)
DATE_30DAYS=$(date -d '-30 days' +%Y-%m-%d)
DATE_7DAYS=$(date -d '-7 days' +%Y-%m-%d)
# 推荐引擎 v2（2026-10-14）: 创建窗口收窄到 14 天 → 窗口内 stars≈近期新增(增量代理)
DATE_14DAYS=$(date -d '-14 days' +%Y-%m-%d)

# 可配置项（自测/扩展用）
GITHUB_API_BASE="${GITHUB_API_BASE:-https://api.github.com}"
DRY_RUN="${DRY_RUN:-0}"
WORKSPACE="/root/.openclaw/workspace"

log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" | tee -a "$LOG_FILE"
}

# 可选 GITHUB_TOKEN：优先环境变量，其次读配置文件（scripts/news/.github-token）
# 配 token 后限流额度 10→30 次/分，防止 3 查询×重试撞限流
TOKEN_FILE="/root/.openclaw/workspace/scripts/news/.github-token"
if [ -z "${GITHUB_TOKEN:-}" ] && [ -s "$TOKEN_FILE" ]; then
    export GITHUB_TOKEN="$(cat "$TOKEN_FILE" | tr -d '[:space:]')"
    log "已从 .github-token 加载 GITHUB_TOKEN"
fi

# ========== 发送封装（支持 DRY_RUN 自测） ==========
send_text() {
    local msg="$1"
    if [ "$DRY_RUN" = "1" ]; then
        echo "[DRY-RUN] 发送到钉钉:"
        echo "---"
        echo "$msg"
        echo "---"
        return 0
    fi
    /root/.openclaw/workspace/scripts/send-ddingtalk-text.sh "$msg" "$DDINGTALK_USER"
}

# 发送文件（DRY_RUN 支持）
send_file() {
    local file="$1"
    local name="$2"
    if [ "$DRY_RUN" = "1" ]; then
        echo "[DRY-RUN] 发送文件: $name"
        return 0
    fi
    /root/.openclaw/workspace/scripts/send-file-to-ddingtalk.sh "$file" "$DDINGTALK_USER" "$name"
}

# ========== GitHub API 查询封装（超时 + UA + 状态检测 + 退避重试） ==========
# 用法: fetch_github "<query>" <输出文件>
# 成功: 完整 HTTP 200 响应体写入 <输出文件>, 返回 0
# 失败: 返回 1, 全局变量 FETCH_ERR 记录失败原因
FETCH_ERR=""
fetch_github() {
    local query="$1"
    local out_file="$2"
    local url="${GITHUB_API_BASE}/search/repositories?q=(${query})+stars:>200+created:>${DATE_14DAYS}+pushed:>${DATE_7DAYS}&sort=stars&order=desc&per_page=20"
    local attempt=1
    local max_attempts=3
    local code=""
    local body_file=""
    local auth_headers=()

    # 可选 token：提高限流额度（10→30 次/分）
    if [ -n "${GITHUB_TOKEN:-}" ]; then
        auth_headers=(-H "Authorization: Bearer ${GITHUB_TOKEN}")
    fi

    while [ "$attempt" -le "$max_attempts" ]; do
        body_file=$(mktemp)
        local start_ts=$(date +%s)
        # -s 静默; -w 输出状态码; --connect-timeout 连接超时; --max-time 总超时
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
        # 归类失败原因（可读化，供降级通知与日志）
        case "$code" in
            000) FETCH_ERR="网络错误/超时(耗时${dur}s)" ;;
            401) FETCH_ERR="认证失败(401, token 无效)" ;;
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

# ========== 合并去重（将 ITEMS_FILE 的 items 合并进 ALL_FILE） ==========
merge_items() {
    local items_file="$1"
    local all_file="$2"
    python3 - "$items_file" "$all_file" <<'PY' 2>/dev/null || return 1
import json, sys
items_file, all_file = sys.argv[1], sys.argv[2]
try:
    with open(items_file) as f:
        data = json.load(f)
    items = data.get('items', []) if isinstance(data, dict) else []
    with open(all_file) as f:
        a = json.load(f)
    seen = {x.get('id') for x in a}
    added = 0
    for x in items:
        if x.get('id') not in seen:
            a.append(x)
            seen.add(x.get('id'))
            added += 1
    with open(all_file, 'w') as f:
        json.dump(a, f)
    print(f'merged {added} new items')
except Exception as e:
    print('merge error:', e, file=sys.stderr)
    sys.exit(1)
PY
}

# ========== Trending 页面抓取（2026-10-14 新增, 推荐引擎 v2 数据源A） ==========
# 官方增量信号 starsGained（页面按"窗口内新增 star"排序）
# 实证: github.com/trending 有反爬, 连抓多页会 000 → 页间 sleep 2s + 失败容忍
# 抓取失败自动降级: format.py 用"平均日增估算"兜底, 不影响主流程
fetch_trending() {
    local out_file="$1"
    local trend_dir
    trend_dir=$(mktemp -d)
    local pages=("" "python" "typescript" "jupyter-notebook" "rust" "go")
    local html_files=()
    local ok=0 fail_streak=0
    local lang fn code
    for lang in "${pages[@]}"; do
        fn="all"
        [ -n "$lang" ] && fn="$lang"
        # 反爬熔断: 连续 2 页失败 → 立即终止（反爬是全局的, 不必逐页试）
        if [ "$fail_streak" -ge 2 ]; then
            log "trending 反爬熔断（连续${fail_streak}页失败），终止抓取"
            break
        fi
        code=$(curl -s -o "$trend_dir/$fn.html" -w '%{http_code}' \
            --connect-timeout 5 --max-time 8 \
            -H "User-Agent: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36" \
            "https://github.com/trending/${lang}?since=weekly" 2>/dev/null) || code="000"
        if [ "$code" = "200" ]; then
            html_files+=("$trend_dir/$fn.html")
            ok=$((ok + 1))
            fail_streak=0
        else
            log "trending 页 ${fn} 抓取失败($code)，跳过"
            fail_streak=$((fail_streak + 1))
        fi
        sleep 2
    done
    if [ "$ok" -gt 0 ]; then
        if python3 /root/.openclaw/workspace/scripts/news/github-trending-scrape.py "$out_file" "${html_files[@]}" >/dev/null 2>&1; then
            local n
            n=$(python3 -c "import json;print(len(json.load(open('$out_file'))))" 2>/dev/null || echo 0)
            log "trending 抓取成功: ${ok}/6 页 → ${n} 个 repo"
            rm -rf "$trend_dir"
            return 0
        fi
    fi
    echo "{}" > "$out_file"
    log "trending 抓取失败（${ok}/6 页），降级为平均日增估算"
    rm -rf "$trend_dir"
    return 1
}

# ========== 已推送账本更新（2026-10-14 新增, 去重防连推） ==========
# 真实推送成功后记录当日 Top5 repo 名单, 滚动保留近 3 天
update_pushed_ledger() {
    local sorted_file="$1"
    local ledger="$2"
    local date_str="$3"
    [ -f "$sorted_file" ] || return 0
    python3 - "$sorted_file" "$ledger" "$date_str" <<'PY' 2>/dev/null || return 1
import json, sys, os
sorted_file, ledger, date_str = sys.argv[1], sys.argv[2], sys.argv[3]
try:
    data = json.load(open(sorted_file))
    top5 = [x['full_name'] for x in data if x.get('is_top5')]
    if not top5:
        sys.exit(0)
    d = {}
    if os.path.exists(ledger):
        d = json.load(open(ledger))
    d[date_str] = top5
    # 滚动保留近 3 天
    dates = sorted(d.keys())
    for k in dates[:-3]:
        d.pop(k, None)
    json.dump(d, open(ledger, 'w'), ensure_ascii=False, indent=1)
    print(f"✅ 账本更新: {date_str} → {len(top5)} 个 repo")
except Exception as e:
    print('账本更新失败:', e, file=sys.stderr)
    sys.exit(1)
PY
}

log "正在获取 GitHub 热门项目..."

# 拆分为 3 次查询，每次关键词不超过 6 个
QUERIES=(
    "ai+OR+llm+OR+agent+OR+gpt+OR+model+OR+mcp"
    "plugin+OR+extension+OR+vscode+OR+cursor+OR+copilot+OR+browser"
    "tool+OR+cli+OR+dashboard+OR+framework+OR+sdk+OR+automation"
)

TMPDIR=$(mktemp -d)
ALL_FILE="$TMPDIR/all.json"
echo "[]" > "$ALL_FILE"

FAIL_COUNT=0
FAIL_REASONS=""

for QUERY in "${QUERIES[@]}"; do
    ITEMS_FILE="$TMPDIR/items-${RANDOM}.json"
    if fetch_github "$QUERY" "$ITEMS_FILE"; then
        # 单次查询成功：提取 items 并合并去重（失败不阻断，仅记录）
        if ! merge_items "$ITEMS_FILE" "$ALL_FILE"; then
            log "警告: 查询 ${QUERY:0:30}... 合并失败，跳过该批数据"
            FAIL_COUNT=$((FAIL_COUNT + 1))
            FAIL_REASONS="${FAIL_REASONS}
- ${QUERY:0:30}... → 数据解析失败"
        fi
    else
        FAIL_COUNT=$((FAIL_COUNT + 1))
        FAIL_REASONS="${FAIL_REASONS}
- ${QUERY:0:30}... → $FETCH_ERR"
    fi
    sleep 1
done

ITEM_COUNT=$(python3 -c "import json; print(len(json.load(open('$ALL_FILE'))))" 2>/dev/null || echo 0)
log "共获取 $ITEM_COUNT 个项目 (失败 ${FAIL_COUNT}/3 次查询)"

# ========== LLM 4件套生成（2026-10-13 新增） ==========
# 脚本抓数据 → LLM 生成 4 件套（deepseek-v4-flash 直调，并发 5 路）
# 失败/无配置自动回退：LLM_FILE 保持 {}，format.py 用规则 4 件套
# LLM_DISABLE=1 可强制关闭（降级纯规则，不影响推送）
LLM_FILE="$TMPDIR/llm-4pcs.json"
echo "{}" > "$LLM_FILE"
if [ "${LLM_DISABLE:-0}" != "1" ] && [ "$ITEM_COUNT" -gt 0 ]; then
    log "LLM 生成 4 件套分析（${ITEM_COUNT} 个项目，并发 5，单次超时 20s）..."
    python3 /root/.openclaw/workspace/scripts/news/github-llm-analysis.py "$ALL_FILE" --timeout 20 --workers 5 > "$LLM_FILE" 2>/dev/null \
        || echo "{}" > "$LLM_FILE"
    LLM_OK=$(python3 -c "import json; d=json.load(open('$LLM_FILE')); print(len(d))" 2>/dev/null || echo 0)
    log "LLM 4件套生成结果: ${LLM_OK}/${ITEM_COUNT} 个项目成功"
fi

# ========== Trending 页面抓取（官方增量信号, 失败自动降级） ==========
TRENDING_FILE="$TMPDIR/trending.json"
echo "{}" > "$TRENDING_FILE"
if [ "${TRENDING_DISABLE:-0}" != "1" ]; then
    log "抓取 GitHub Trending 页面（since=weekly, 6 页）..."
    # 注意: fetch_trending 失败路径 return 1, 脚本有 set -e → 必须 || true 防终止
    fetch_trending "$TRENDING_FILE" || true
fi

# 用 Python 解析并生成中文描述（4/13 指令格式 + LLM 4件套优先）
# 推荐引擎 v2: 动量主键排序（trending 真增量 / 平均日增估算） + 剔除近3天已推送
PUSHED_FILE="$WORKSPACE/.github-trend-pushed.json"
SORTED_FILE="$TMPDIR/sorted.json"
FORMATTED=$(python3 /root/.openclaw/workspace/scripts/github-trending-format.py "$ALL_FILE" "$DATE" "$LLM_FILE" "$TRENDING_FILE" "$PUSHED_FILE" "$SORTED_FILE" 2>/dev/null || echo "")

# ========== 候选池全览 + 分类图表（2026-10-13 整合，复用已 fetch 数据） ==========
CAND_MD="$WORKSPACE/github-trend-candidates-$DATE.md"
CAND_PNG="/tmp/github-trend-candidates-$DATE.png"
CAND_OK=0
if [ "$ITEM_COUNT" -gt 0 ]; then
    log "生成候选池全览 md + 分类图表..."
    if [ -s "$SORTED_FILE" ]; then
        if python3 /root/.openclaw/workspace/scripts/news/github-trend-candidates.py "$SORTED_FILE" "$CAND_MD" "$CAND_PNG" >/dev/null 2>&1; then
            CAND_OK=1
            log "候选池生成成功: $CAND_MD"
        else
            log "⚠️ 候选池生成失败，跳过"
        fi
    else
        log "⚠️ 无排序结果(sorted.json 为空)，跳过候选池生成"
    fi
fi

# 结果判定与降级通知（TMPDIR 在推送+账本完成后统一清理, 见脚本末尾）
if [ -z "$FORMATTED" ] || [ "$FORMATTED" = "暂无数据" ]; then
    if [ "$FAIL_COUNT" -gt 0 ]; then
        MSG="⚠️ GitHub Trending 获取数据失败（失败 ${FAIL_COUNT}/3 次查询）。
失败原因：${FAIL_REASONS}
建议：检查 GitHub API 可用性；若为限流(403/429)可稍后手动重试或配置 GITHUB_TOKEN 提升额度。"
    else
        MSG="⚠️ GitHub Trending 暂时获取不到数据（接口正常但无匹配项目）。稍后重试。"
    fi
    log "获取数据失败，发送降级通知"
    send_text "$MSG"
    exit 0
fi

# 部分失败但仍有数据：正常推送（日志已记录失败原因）
if [ "$FAIL_COUNT" -gt 0 ]; then
    log "提示: 部分查询失败（${FAIL_COUNT}/3），但仍有 $ITEM_COUNT 个项目，继续推送"
fi

# 直接通过钉钉 API 发送（不启动 Gateway）
log "推送 GitHub Trending 结果..."
send_text "$FORMATTED"

# 候选池全览 + 分类图表（top5 推送成功后发送）
if [ "$CAND_OK" = "1" ]; then
    log "推送候选池全览 + 分类图表..."
    send_file "$CAND_MD" "GitHubTrend-候选池分类全览-$DATE.md"
    if [ -f "$CAND_PNG" ]; then
        send_file "$CAND_PNG" "GitHubTrend-候选池分类图表-$DATE.png"
    else
        log "⚠️ 图表未生成（可能缺 Pillow/字体），仅发送 md"
    fi
fi

# 已推送账本更新（仅真实推送时写, DRY_RUN 不污染账本）
if [ "$DRY_RUN" != "1" ]; then
    update_pushed_ledger "$SORTED_FILE" "$PUSHED_FILE" "$DATE" || true
fi

# 统一清理临时目录（必须在账本写入之后, 否则 SORTED_FILE 丢失导致账本写不了）
rm -rf "$TMPDIR"

log "GitHub Trending 推送完成"
