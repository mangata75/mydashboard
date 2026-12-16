#!/bin/bash
# health-check-plugin.sh - 插件与服务健康检查 v1.0
# 检查 DingTalk Stream、memory-tdai、agent_end、Dashboard 状态
# 供 daily-health-check.sh 调用

set -e

SCRIPT_DIR="/root/.openclaw/workspace/scripts"
LOG_DIR="/tmp/daily-health"
YESTERDAY=$(date -d "yesterday" +%Y-%m-%d)

# 日志文件名在 Gateway 进程启动时固定，不随日期轮转（例如进程从 10-27 跑到现在，
# 仍在写 openclaw-2026-10-27.log）。若按 "昨天日期" 取文件会读到已停写的旧文件，
# 导致 agent_end/日志行数被误判为 0。改为取最近在写入的实际日志文件。
LOG_FILE="/tmp/openclaw/openclaw-${YESTERDAY}.log"
_newest_log=$(ls -t /tmp/openclaw/openclaw-*.log 2>/dev/null | head -1 || true)
if [ -n "$_newest_log" ]; then
    LOG_FILE="$_newest_log"
fi
REPORT_FILE="/tmp/health-plugin-${YESTERDAY}.json"
ANALYSIS_LOG="/tmp/health-plugin-$(date +%Y%m%d).log"

log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" | tee -a "$ANALYSIS_LOG"
}

# ============================
# 检查 1: DingTalk Stream 连接状态
# ============================
check_dingtalk_stream() {
    log "[DingTalk] 检查前一天 Stream 连接状态..."
    
    local connect_count=0
    local has_connection=false
    
    if [ -f "$LOG_FILE" ]; then
        # 检查是否有 connect success 日志
        if grep -q "connect success" "$LOG_FILE" 2>/dev/null; then
            has_connection=true
            if ! connect_count=$(grep -c "connect success" "$LOG_FILE" 2>/dev/null); then connect_count=0; fi
        fi
    fi
    
    local status="UNKNOWN"
    local alert_level="NONE"
    local message=""
    
    if [ "$has_connection" = true ]; then
        status="OK"
        message="DingTalk Stream 连接正常（${connect_count} 次）"
    else
        status="ERROR"
        alert_level="CRITICAL"
        message="⚠️ DingTalk Stream 未连接！前一天无 connect success 日志"
    fi
    
    log "  状态: $status"
    log "  详情: $message"
    
    echo "DINGTALK_STREAM_STATUS=$status"
    echo "DINGTAKK_CONNECT_COUNT=$connect_count"
    echo "DINGTALK_ALERT=$alert_level"
}

# ============================
# 检查 2: memory-tdai 写入状态
# ============================
check_memory_tdai() {
    log "[memory-tdai] 检查前一天写入状态..."
    
    local vectors_db="/root/.openclaw/memory-tdai/vectors.db"
    local l0_file="/root/.openclaw/memory-tdai/conversations/${YESTERDAY}.jsonl"
    
    local vectors_mtime=""
    local vectors_hours_ago=999
    local l0_exists=false
    local l0_lines=0
    
    # 检查 vectors.db 更新时间
    if [ -f "$vectors_db" ]; then
        vectors_mtime=$(stat -c %Y "$vectors_db" 2>/dev/null || echo "0")
        local now=$(date +%s)
        vectors_hours_ago=$(( (now - vectors_mtime) / 3600 ))
    fi
    
    # 检查 L0 文件
    if [ -f "$l0_file" ]; then
        l0_exists=true
        l0_lines=$(wc -l < "$l0_file" 2>/dev/null || echo "0")
    fi
    
    # 检查 QA/L1 最新更新时间（核心修复）
    local qa_hours_ago=999
    local l1_hours_ago=999
    
    if [ -f "$vectors_db" ]; then
        cd /root/.openclaw/extensions/memory-tdai
        qa_hours_ago=$(node -e '
            const Database = require("better-sqlite3");
            const db = new Database("../../memory-tdai/vectors.db");
            try {
                const row = db.prepare("SELECT MAX(a_timestamp) as ts FROM qa_pairs").get();
                if (row && row.ts) {
                    const ageMs = Date.now() - new Date(row.ts).getTime();
                    console.log(Math.floor(ageMs / 3600000));
                } else {
                    console.log(999);
                }
            } catch(e) { console.log(999); }
            db.close();
        ' 2>/dev/null || echo "999")
        
        l1_hours_ago=$(node -e '
            const Database = require("better-sqlite3");
            const db = new Database("../../memory-tdai/vectors.db");
            try {
                const row = db.prepare("SELECT MAX(updated_time) as ts FROM l1_records").get();
                if (row && row.ts) {
                    const ageMs = Date.now() - new Date(row.ts).getTime();
                    console.log(Math.floor(ageMs / 3600000));
                } else {
                    console.log(999);
                }
            } catch(e) { console.log(999); }
            db.close();
        ' 2>/dev/null || echo "999")
    fi
    
    local status="UNKNOWN"
    local alert_level="NONE"
    local message=""
    
    # 核心修复：优先检查 QA/L1 更新时间
    local max_hours_ago=$((qa_hours_ago > l1_hours_ago ? qa_hours_ago : l1_hours_ago))
    
    if [ "$max_hours_ago" -gt 48 ]; then
        status="ERROR"
        alert_level="CRITICAL"
        message="🚨 memory-tdai 停止工作！QA 最新 ${qa_hours_ago}h 前，L1 最新 ${l1_hours_ago}h 前"
    elif [ "$max_hours_ago" -gt 24 ]; then
        status="WARN"
        alert_level="HIGH"
        message="⚠️ memory-tdai 更新延迟！QA 最新 ${qa_hours_ago}h 前，L1 最新 ${l1_hours_ago}h 前"
    elif [ "$l0_exists" = true ] && [ "$l0_lines" -gt 0 ]; then
        status="OK"
        message="正常：QA ${qa_hours_ago}h/L1 ${l1_hours_ago}h 前更新，L0 ${l0_lines} 行"
    elif [ "$l0_exists" = true ] && [ "$l0_lines" -eq 0 ]; then
        status="WARN"
        alert_level="MEDIUM"
        message="⚠️ L0 文件为空！"
    else
        status="ERROR"
        alert_level="CRITICAL"
        message="🚨 L0 文件不存在！memory-tdai 未记录数据"
    fi
    
    log "  状态: $status"
    log "  详情: $message"
    
    echo "MEMORY_L0_STATUS=$status"
    echo "MEMORY_L0_LINES=$l0_lines"
    echo "MEMORY_QA_HOURS_AGO=$qa_hours_ago"
    echo "MEMORY_L1_HOURS_AGO=$l1_hours_ago"
    echo "MEMORY_ALERT=$alert_level"
}

# ============================
# 检查 3: agent_end 触发统计
# ============================
check_agent_end() {
    log "[agent_end] 检查前一天触发统计（按时间戳窗口: $YESTERDAY，文件: $LOG_FILE）..."
    
    local agent_end_count=0
    local scheduler_started=false
    
    if [ -f "$LOG_FILE" ]; then
        agent_end_count=$(python3 "$SCRIPT_DIR/count-log-lines.py" "$LOG_FILE" "$YESTERDAY" "agent_end" 2>/dev/null || true)
        if ! echo "$agent_end_count" | grep -qE '^[0-9]+$'; then
            agent_end_count=$(grep -c "agent_end" "$LOG_FILE" 2>/dev/null || true)
        fi
        agent_end_count=${agent_end_count:-0}
        
        # 检查 Scheduler 是否启动
        if grep -q "Scheduler lazy-started on first agent_end" "$LOG_FILE" 2>/dev/null; then
            scheduler_started=true
        fi
    fi
    
    local status="UNKNOWN"
    local alert_level="NONE"
    local message=""
    
    if [ "$agent_end_count" -gt 10 ]; then
        status="OK"
        message="agent_end 触发正常（${agent_end_count} 次）"
        if [ "$scheduler_started" = true ]; then
            message="$message，Scheduler 已启动"
        fi
    elif [ "$agent_end_count" -gt 0 ]; then
        status="WARN"
        alert_level="MEDIUM"
        message="⚠️ agent_end 触发较少（${agent_end_count} 次）"
    else
        status="ERROR"
        alert_level="CRITICAL"
        message="🚨 agent_end 零触发！检查 Gateway 是否正常处理消息"
    fi
    
    log "  状态: $status"
    log "  详情: $message"
    
    echo "AGENT_END_STATUS=$status"
    echo "AGENT_END_COUNT=$agent_end_count"
    echo "SCHEDULER_STARTED=$scheduler_started"
    echo "AGENT_END_ALERT=$alert_level"
}

# ============================
# 检查 4: Dashboard 服务状态
# ============================
check_dashboard() {
    log "[Dashboard] 检查服务状态..."

    # Dashboard 端口由 Gateway 动态分配，常见端口：12825, 51015
    local ports="12825 51015"
    local is_running=false
    local pid=""
    local found_port=""
    
    # 检查多个可能的端口
    for port in $ports; do
        if ss -tlnp 2>/dev/null | grep -q ":$port "; then
            is_running=true
            pid=$(ss -tlnp 2>/dev/null | grep ":$port " | grep -oP 'pid=\K[0-9]+' | head -1)
            found_port=$port
            break
        fi
    done
    
    # 检查进程
    if [ -z "$pid" ]; then
        pid=$(pgrep -f "node.*server.mjs" 2>/dev/null || echo "")
        if [ -n "$pid" ]; then
            is_running=true
        fi
    fi
    
    local status="UNKNOWN"
    local alert_level="NONE"
    local message=""
    
    if [ "$is_running" = true ]; then
        status="OK"
        message="Dashboard 运行中（端口: ${found_port}, PID: ${pid:-unknown}）"
    else
        status="ERROR"
        alert_level="HIGH"
        message="⚠️ Dashboard 未运行（端口 ${ports// /,} 均未监听）"
    fi
    
    log "  状态: $status"
    log "  详情: $message"
    
    echo "DASHBOARD_STATUS=$status"
    echo "DASHBOARD_PID=${pid:-none}"
    echo "DASHBOARD_ALERT=$alert_level"
}

# ============================
# 检查 5: 日志行数异常检测
# ============================
check_log_anomaly() {
    log "[日志分析] 检查前一天日志行数（按时间戳窗口: $YESTERDAY）..."
    
    local log_lines=0
    local status="UNKNOWN"
    local alert_level="NONE"
    local message=""
    
    if [ -f "$LOG_FILE" ]; then
        log_lines=$(python3 "$SCRIPT_DIR/count-log-lines.py" "$LOG_FILE" "$YESTERDAY" 2>/dev/null || true)
        if ! echo "$log_lines" | grep -qE '^[0-9]+$'; then
            log_lines=$(wc -l < "$LOG_FILE" 2>/dev/null || echo "0")
        fi
        log_lines=$(echo "$log_lines" | head -1 | tr -dc '0-9')
        log_lines=${log_lines:-0}
    else
        status="ERROR"
        alert_level="CRITICAL"
        message="🚨 前一天日志文件不存在！"
        log "  状态: $status"
        log "  详情: $message"
        echo "LOG_LINES_STATUS=$status"
        echo "LOG_LINES=$log_lines"
        echo "LOG_ANOMALY_ALERT=$alert_level"
        return
    fi
    
    # 基准：13日有 26456 行，14日异常只有 628 行
    # 阈值：< 1000 行为异常
    if [ "$log_lines" -lt 1000 ]; then
        status="ERROR"
        alert_level="CRITICAL"
        message="🚨 日志行数异常少（${log_lines} 行），可能 Gateway 未正常工作"
    elif [ "$log_lines" -lt 5000 ]; then
        status="WARN"
        alert_level="MEDIUM"
        message="⚠️ 日志行数偏少（${log_lines} 行）"
    else
        status="OK"
        message="日志行数正常（${log_lines} 行）"
    fi
    
    log "  状态: $status"
    log "  详情: $message"
    
    echo "LOG_LINES_STATUS=$status"
    echo "LOG_LINES=$log_lines"
    echo "LOG_ANOMALY_ALERT=$alert_level"
}

# ============================
# 检查 6: LLM API 超时检测
# ============================
check_llm_timeout() {
    log "[LLM] 检查前一天 API 超时情况..."
    
    local timeout_count=0
    local last_timeout_time=""
    
    if [ -f "$LOG_FILE" ]; then
        # 使用 grep + wc -l 避免 grep -c 的退出码问题
        timeout_count=$(grep '"failoverReason":"timeout"' "$LOG_FILE" 2>/dev/null | wc -l | tr -d ' ')
        
        if [ "$timeout_count" -gt 0 ]; then
            last_timeout_time=$(grep '"failoverReason":"timeout"' "$LOG_FILE" 2>/dev/null | tail -1 | grep -oE '"time":"[^"]+"' | sed 's/"time":"//;s/"//' || echo "")
        fi
    fi
    
    local status="UNKNOWN"
    local alert_level="NONE"
    local message=""
    
    if [ "$timeout_count" -eq 0 ]; then
        status="OK"
        message="无 LLM API 超时"
    elif [ "$timeout_count" -lt 3 ]; then
        status="WARN"
        alert_level="LOW"
        message="⚠️ LLM API 超时 ${timeout_count} 次"
    else
        status="ERROR"
        alert_level="HIGH"
        message="🚨 LLM API 频繁超时（${timeout_count} 次），最后超时：${last_timeout_time}"
    fi
    
    log "  状态: $status"
    log "  详情: $message"
    
    echo "LLM_TIMEOUT_STATUS=$status"
    echo "LLM_TIMEOUT_COUNT=$timeout_count"
    echo "LLM_TIMEOUT_ALERT=$alert_level"
}

# ============================
# 检查 7: 数据格式不变量（P2-3，新增）
# 目标：未知/解析失败记录显式策略（跳过 or 告警），杜绝静默吞错
# 对应 dsh "ignorable?" 思想：损坏/未知记录必须显式，不能静默恢复被掏空的数据
# 覆盖：审计账本 JSONL / log-errors-history / memory L0 / SESSION-STATE 关键字段
# ============================
check_data_format_integrity() {
    log "[格式不变量] 检查关键数据文件格式完整性（P2-3）..."
    
    local issues=0
    local details=""
    
    # 1. 审计账本 JSONL（每行必须合法 JSON）
    local audit_dir="/root/.openclaw/workspace/memory/audit"
    if [ -d "$audit_dir" ]; then
        local audit_bad=0
        for f in "$audit_dir"/*.jsonl; do
            [ -f "$f" ] || continue
            local bad=$(python3 -c "
import json,sys
bad=0
for i,l in enumerate(open('$f'),1):
    l=l.strip()
    if not l: continue
    try: json.loads(l)
    except: bad+=1
print(bad)
" 2>/dev/null || echo "0")
            audit_bad=$((audit_bad + bad))
            if [ "$bad" -gt 0 ]; then
                details="$details\n  ❌ 审计账本 $(basename $f) 有 $bad 行损坏（JSON 解析失败）"
            fi
        done
        if [ "$audit_bad" -gt 0 ]; then
            issues=$((issues+1))
        fi
    fi
    
    # 2. log-errors-history.json（合法 JSON + 含 issues 数组）
    local err_history="/root/.openclaw/workspace/memory/log-errors-history.json"
    if [ -f "$err_history" ]; then
        local valid=$(python3 -c "
import json
try:
    d=json.load(open('$err_history'))
    print('OK' if isinstance(d.get('issues'),list) else 'BAD')
except: print('BAD')
" 2>/dev/null || echo "BAD")
        if [ "$valid" != "OK" ]; then
            issues=$((issues+1))
            details="$details\n  ❌ log-errors-history.json 格式损坏（非合法 JSON 或缺少 issues 数组）"
        fi
    fi
    
    # 3. memory L0 JSONL（每行合法 JSON）
    local l0_dir="/root/.openclaw/memory-tdai/conversations"
    if [ -d "$l0_dir" ]; then
        local l0_bad=$(python3 -c "
import json,os
bad=0
for fn in os.listdir('$l0_dir'):
    if not fn.endswith('.jsonl'): continue
    for i,l in enumerate(open(os.path.join('$l0_dir',fn)),1):
        l=l.strip()
        if not l: continue
        try: json.loads(l)
        except: bad+=1
print(bad)
" 2>/dev/null || echo "0")
        if [ "$l0_bad" -gt 0 ]; then
            issues=$((issues+1))
            details="$details\n  ❌ memory L0 有 $l0_bad 行损坏（JSON 解析失败）"
        fi
    fi
    
    # 4. SESSION-STATE.md 关键字段（Status 必须存在，兼容两种格式）
    local ss="/root/.openclaw/workspace/SESSION-STATE.md"
    if [ -f "$ss" ]; then
        local status_field=$(grep -cE "\*\*Status\*?\*?:|\*\*Status\*\*:" "$ss" 2>/dev/null || echo "0")
        if [ "$status_field" -eq 0 ]; then
            issues=$((issues+1))
            details="$details\n  ❌ SESSION-STATE.md 缺少 Status 字段（状态不变量被破坏）"
        fi
    fi
    
    local status="OK"
    local alert_level="NONE"
    local message="数据文件格式完整"
    if [ "$issues" -gt 0 ]; then
        status="ERROR"
        alert_level="HIGH"
        message="⚠️ 发现 $issues 处格式异常（不再静默吞错，P2-3 显式策略）"
        message="$message$details"
    fi
    
    log "  状态: $status"
    log "  详情: $message"
    
    echo "FORMAT_STATUS=$status"
    echo "FORMAT_ISSUES=$issues"
    echo "FORMAT_ALERT=$alert_level"
}

# ============================
# 检查 8: memory-tdai embedding 配置健康（2026-09-04 新增）
# 背景: embedding provider 曾降级到 local(512)（dimension mismatch）而健康检查未发现
#       —— 根因: 旧检查只看"数据是否流动"(写入时间戳)，不看 embedding 配置是否正确
# 目标: 断言昨天启动日志含 "Using remote embedding" + "dimensions=2048"
#       若出现 "Using local embedding"/"falling back to local"/"dims=512" → 降级告警
# ============================
check_embedding_health() {
    log "[embedding] 检查 memory-tdai embedding 配置健康（remote + 维度）..."

    local status="UNKNOWN"
    local alert_level="NONE"
    local message=""
    local remote_count=0
    local dims="unknown"
    local local_count=0

    if [ -f "$LOG_FILE" ]; then
        # 统计 remote embedding 初始化次数（注意：grep -c 零匹配返回 1 且输出 0，
        # 不能用 `|| echo 0`（会输出两次），用 if ! ... then 结构）
        if ! remote_count=$(grep -c "Using remote embedding" "$LOG_FILE" 2>/dev/null); then remote_count=0; fi
        # 维度断言（取最后一次初始化的维度）
        dims=$(grep -oE "dimensions=[0-9]+" "$LOG_FILE" 2>/dev/null | tail -1 | sed 's/dimensions=//')
        [ -z "$dims" ] && dims="unknown"
        # 降级/本地 embedding 计数
        if ! local_count=$(grep -cE "Using local embedding|falling back to local|No remote embedding|dims=512|dimensions=512" "$LOG_FILE" 2>/dev/null); then local_count=0; fi
    fi

    # 判定：无日志 → UNKNOWN；本地/512 出现 → 降级告警；正常 remote+2048 → OK
    if [ ! -f "$LOG_FILE" ]; then
        status="UNKNOWN"
        message="无法检查（昨天日志不存在）"
    elif [ "$local_count" -gt 0 ]; then
        status="ERROR"
        alert_level="CRITICAL"
        message="🚨 embedding 降级！检测到 $local_count 条 local/512 记录（remote=${remote_count}次，dims=${dims}）。memory-tdai 向量库维度可能不匹配（local=512 vs 期望 2048）"
    elif [ "$remote_count" -gt 0 ] && [ "$dims" = "2048" ]; then
        status="OK"
        message="正常：remote embedding ${remote_count} 次，向量维度 ${dims}"
    elif [ "$remote_count" -eq 0 ]; then
        status="WARN"
        alert_level="MEDIUM"
        message="⚠️ 昨天未见 remote embedding 初始化日志（可能是插件未重载/未使用 embedding）"
    else
        status="WARN"
        alert_level="MEDIUM"
        message="⚠️ remote 已初始化 ${remote_count} 次，但维度为 ${dims}（预期 2048），请确认"
    fi

    log "  状态: $status"
    log "  详情: $message"

    echo "EMBEDDING_STATUS=$status"
    echo "EMBEDDING_DIMS=$dims"
    echo "EMBEDDING_LOCAL_COUNT=$local_count"
    echo "EMBEDDING_ALERT=$alert_level"
}

# ============================
# 主流程
# ============================
main() {
    log "=== 插件与服务健康检查启动 ==="
    log "检查日期: $YESTERDAY（前一天）"
    
    # 执行所有检查
    check_dingtalk_stream
    log ""
    
    check_memory_tdai
    log ""
    
    check_agent_end
    log ""
    
    check_dashboard
    log ""
    
    check_log_anomaly
    log ""
    
    check_llm_timeout
    log ""
    
    # P2-3: 数据格式不变量检查（新增）
    check_data_format_integrity
    log ""
    
    # P3-1: embedding 配置健康检查（2026-09-04 新增，捕获 local/512 降级）
    check_embedding_health
    log ""
    
    log "=== 插件与健康检查完成 ==="
}

main "$@"
