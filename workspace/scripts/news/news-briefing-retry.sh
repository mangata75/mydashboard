#!/bin/bash
# ============================================================
# news-briefing-retry.sh — 新闻简报失败兜底重试
#
# 功能: 检查今早 09:00 新闻简报运行结果, 若失败则自动重跑该 cron job。
#       crontab 在 09:05/09:10/09:20 各触发一次 = 3 次重试 + 递增退避。
#       3 次全失败 → 生成失败报告文件 + 钉钉提示手动执行。
#
# 触发场景: crontab 定时（09:05 / 09:10 / 09:20）
# 触发节点: 外层脚本（不修改 cron-guard 插件 / jobs.json / openclaw.json）
#
# 设计原则:
#   - 非侵入: 零插件改动, 零核心改动
#   - 判重: 读 cron/runs/<jobId>.jsonl 最后一条 finished 记录, 成功即跳过
#   - 幂等: 计数文件按日期命名, 天然按天隔离, 重启不残留
#   - 时序(2026-09-15 修复): `openclaw cron run` 是异步入队(返回 enqueued 立即退出),
#     任务在 gateway 后台执行约 1-2 分钟, 故触发后必须轮询等待 runs 出现
#     新的 finished 记录(ts > 触发前基线)再判定, 否则会误判失败。
# ============================================================

set -u

JOB_ID="31b78fab-ebe2-48bd-a819-e94d2405313b"
RUNS_FILE="/root/.openclaw/cron/runs/${JOB_ID}.jsonl"
STATE_FILE="/tmp/news-briefing-retry-$(date +%F)"   # 按天隔离的重试计数
REPORT_DIR="/root/.openclaw/workspace/cron-failures"
LOG_FILE="/tmp/news-briefing-retry.log"
TODAY="$(date +%F)"
DINGTALK_USER="132028256339857868"
POLL_INTERVAL=10
POLL_MAX=20          # 最多等 200s（任务 timeoutSeconds=300, 搜索+生成约 60-120s）

log() { echo "[$(date '+%F %T')] $*" >> "$LOG_FILE"; }

# --- 读取 runs 最后一条 finished 记录的状态: 0=今天成功 1=未成功/失败 2=无记录 ---
check_success() {
  python3 - "$RUNS_FILE" "$TODAY" <<'PY'
import sys, json
from datetime import datetime
runs_file, today = sys.argv[1], sys.argv[2]
try:
    last = None
    with open(runs_file, 'r', encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                d = json.loads(line)
            except Exception:
                continue
            if d.get('action') == 'finished':
                last = d
    if not last:
        sys.exit(2)  # 无任何运行记录
    if last.get('status') != 'ok':
        sys.exit(1)  # 最后一条失败
    ts = last.get('ts')
    if not ts:
        sys.exit(1)
    day = datetime.fromtimestamp(ts / 1000).strftime('%Y-%m-%d')
    if day != today:
        sys.exit(1)  # 成功但不是今天
    sys.exit(0)      # 今天已成功
except Exception:
    sys.exit(1)
PY
  return $?
}

# --- 读取最后一次错误信息 ---
last_error() {
  python3 - "$RUNS_FILE" <<'PY'
import sys, json
runs_file = sys.argv[1]
err = "未知错误"
try:
    with open(runs_file, 'r', encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                d = json.loads(line)
            except Exception:
                continue
            if d.get('action') == 'finished' and d.get('status') == 'error':
                err = d.get('error') or d.get('summary') or "未知错误"
except Exception:
    pass
print(err)
PY
}

# --- 取 runs 最后一条 finished 记录的 ts 基线（用于判断是否有新记录） ---
last_ts() {
  python3 - "$RUNS_FILE" <<'PY'
import sys, json
runs_file = sys.argv[1]
try:
    with open(runs_file, 'r', encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                d = json.loads(line)
            except Exception:
                continue
            if d.get('action') == 'finished':
                print(d.get('ts') or 0)
except Exception:
    print(0)
PY
}

log "=== retry.sh 触发 ==="

# 1. 今天已成功 → 跳过（防重复重跑）
if check_success; then
  log "今天简报已成功, 跳过重试"
  rm -f "$STATE_FILE"
  exit 0
fi

BASE_TS="$(last_ts)"
log "检测到简报未成功, 触发重跑 (cron run, 基线 ts=$BASE_TS)"

# 2. 触发重跑（异步入队）
openclaw cron run "$JOB_ID" --expect-final --timeout 120000 >> "$LOG_FILE" 2>&1
RUN_EXIT=$?
log "cron run 入队完成 (exit=$RUN_EXIT)"

# 3. 轮询等待任务完成（等 runs 出现新 finished 记录）
NEW_TS="$BASE_TS"
for i in $(seq 1 "$POLL_MAX"); do
  sleep "$POLL_INTERVAL"
  NEW_TS="$(last_ts)"
  if [ "$NEW_TS" != "$BASE_TS" ]; then
    log "检测到新运行记录 ts=$NEW_TS (第 ${i} 次轮询)"
    break
  fi
  log "等待任务完成... (第 ${i}/${POLL_MAX} 次轮询)"
done

# 4. 判定结果
if check_success; then
  log "重跑成功, 收工"
  rm -f "$STATE_FILE"
  exit 0
fi

# 5. 仍失败 → 计数 +1
COUNT=0
[ -f "$STATE_FILE" ] && COUNT=$(cat "$STATE_FILE" 2>/dev/null || echo 0)
COUNT=$((COUNT + 1))
echo "$COUNT" > "$STATE_FILE"
log "第 ${COUNT} 次重试仍失败 (新 ts=$NEW_TS, cron run exit=$RUN_EXIT)"

# 6. 3 次全失败 → 报告文件 + 钉钉提示
if [ "$COUNT" -ge 3 ]; then
  ERR="$(last_error)"
  REPORT="${REPORT_DIR}/news-briefing-${TODAY}.json"
  mkdir -p "$REPORT_DIR"
  python3 - "$REPORT" "$JOB_ID" "$TODAY" "$COUNT" "$ERR" <<'PY'
import sys, json, time
path, job, today, count, err = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5]
with open(path, 'w', encoding='utf-8') as f:
    json.dump({
        "job": job,
        "name": "新闻简报-09:00",
        "date": today,
        "retries": int(count),
        "status": "failed",
        "error": err,
        "ts": int(time.time() * 1000),
        "manual": f"openclaw cron run {job}",
    }, f, ensure_ascii=False, indent=2)
PY
  log "3 次重试均失败, 报告已生成: $REPORT"

  # 钉钉提示手动执行
  MSG="⚠️ **新闻简报今日 3 次重试均失败**\n\n- **任务**: 新闻简报-09:00\n- **重试次数**: 3\n- **原因**: ${ERR}\n- **报告文件**: \`${REPORT}\`\n\n请手动执行: \`openclaw cron run ${JOB_ID}\`"
  openclaw message send --channel ddingtalk --target "$DINGTALK_USER" --message "$(echo -e "$MSG")" >> "$LOG_FILE" 2>&1
  log "已发送钉钉手动执行提示"
  exit 1
fi

log "等待下次 crontab 触发 (第 $COUNT/3 次)"
exit 0
