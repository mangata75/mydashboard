#!/usr/bin/env bash
# B3-2: L0 会话隔离告警 —— 检测向量库出现未知 session_key 或 HEARTBEAT 污染
# 用法: bash scripts/l0-session-alert.sh [--quiet]
# 返回: 0=无异常; 1=有异常(输出告警)
set -uo pipefail

DB="${TDAI_VECTORS_DB:-/root/.openclaw/memory-tdai/vectors.db}"
# 已知合法 L0 session_key 前缀(白名单, 按实勘 2026-08-17: 仅 3 个键)
KNOWN_PREFIXES=(
  "agent:main:ddingtalk:direct"
  "agent:main:main"
  "agent:main:dashboard"
)
QUIET=0
[[ "${1:-}" == "--quiet" ]] && QUIET=1

if [[ ! -f "$DB" ]]; then
  echo "✗ L0 数据库不存在: $DB"
  exit 1
fi

# 1) 找出非白名单 session_key
unknown=$(python3 - "$DB" "${KNOWN_PREFIXES[@]}" <<'PY'
import sqlite3, sys
db, prefixes = sys.argv[1], sys.argv[2:]
con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
rows = con.execute("SELECT DISTINCT session_key FROM l0_conversations").fetchall()
unknown = [r[0] for r in rows if r[0] and not any(r[0].startswith(p) for p in prefixes)]
if unknown:
    for k in unknown:
        cnt = con.execute("SELECT COUNT(*) FROM l0_conversations WHERE session_key=?", (k,)).fetchone()[0]
        print(f"{k}\t{cnt}")
PY
)

# 2) 检测真正的 HEARTBEAT_OK 心跳 ack 消息是否漏入 L0
#    仅匹配"消息本身就是 HEARTBEAT_OK"(去掉空白后相等), 排除讨论该词/心跳任务输出的正常对话
heartbeat=$(python3 - "$DB" <<'PY'
import sqlite3, sys
con = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
rows = con.execute(
  "SELECT COUNT(*) FROM l0_conversations WHERE replace(replace(trim(message_text), char(10), ''), char(13), '') = 'HEARTBEAT_OK'"
).fetchone()[0]
print(rows)
PY
)

issues=0
if [[ -n "$unknown" ]]; then
  issues=1
  echo "⚠️ [L0 告警] 出现未知 session_key(会话隔离被突破?):"
  echo "$unknown" | sed 's/^/    /'
fi
if [[ -n "$heartbeat" && "$heartbeat" != "0" ]]; then
  issues=1
  echo "⚠️ [L0 告警] 检测到 HEARTBEAT 污染: ${heartbeat} 条"
fi

if [[ $issues -eq 0 ]]; then
  [[ $QUIET -eq 0 ]] && echo "✅ L0 会话隔离正常(仅白名单 session_key, 无 HEARTBEAT 污染)"
  exit 0
fi
exit 1
