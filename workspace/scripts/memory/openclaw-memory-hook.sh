#!/bin/bash
# OpenClaw 记忆系统优化 v2.0 - 消息处理钩子
# 集成语义检索 + Prompt缓存 + 记忆压缩 + 自动捕获
#
# 使用方法：
#   source /root/.openclaw/workspace/scripts/openclaw-memory-hook.sh
#   on_user_message "用户输入的消息"
#   on_ai_response "AI的回复"
#

# 工作目录
WORKSPACE="/root/.openclaw/workspace"
HOOK_CLI="${WORKSPACE}/scripts/memory-hook-cli.py"

# 当前会话状态
_MEMORY_SESSION_ACTIVE=false
_MEMORY_SESSION_ID=""

# ============================================
# 用户消息处理钩子
# 在 OpenClaw 收到用户消息后调用
# ============================================
on_user_message() {
    local message="$1"
    local output_mode="${2:-silent}"  # silent 或 json
    
    # 确保会话已启动
    if [[ "$_MEMORY_SESSION_ACTIVE" != "true" ]]; then
        _start_memory_session
    fi
    
    # 调用优化器处理用户消息
    if [[ "$output_mode" == "json" ]]; then
        python3 "$HOOK_CLI" user --message "$message"
    else
        # silent 模式：捕获相关记忆到变量，供后续使用
        local result
        result=$(python3 "$HOOK_CLI" user --message "$message" --output json 2>/dev/null)
        
        # 提取相关记忆数量
        local memory_count
        memory_count=$(echo "$result" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('memory_count',0))" 2>/dev/null)
        
        if [[ "$memory_count" -gt 0 ]]; then
            # 有相关记忆，可以记录到日志
            echo "[MemoryHook] 检索到 $memory_count 条相关记忆" >&2
        fi
    fi
}

# ============================================
# AI 回复处理钩子
# 在 OpenClaw 生成 AI 回复后调用
# ============================================
on_ai_response() {
    local response="$1"
    local output_mode="${2:-silent}"
    
    # 确保会话已启动
    if [[ "$_MEMORY_SESSION_ACTIVE" != "true" ]]; then
        _start_memory_session
    fi
    
    # 调用优化器处理 AI 回复
    if [[ "$output_mode" == "json" ]]; then
        python3 "$HOOK_CLI" ai --message "$response"
    else
        python3 "$HOOK_CLI" ai --message "$response" --output silent 2>/dev/null
    fi
}

# ============================================
# 开始新会话
# ============================================
start_memory_session() {
    local user_id="${1:-default}"
    
    # 重定向 stderr 到 /dev/null，只保留 stdout 的 JSON
    local result
    result=$(python3 "$HOOK_CLI" start --user-id "$user_id" --output json 2>/dev/null)
    
    # 从 JSON 中提取 session_id (跳过可能的日志行)
    _MEMORY_SESSION_ID=$(echo "$result" | grep -o '"session_id"[[:space:]]*:[[:space:]]*"[^"]*"' | head -1 | sed 's/.*"\([^"]*\)"$/\1/')
    
    if [[ -n "$_MEMORY_SESSION_ID" ]]; then
        _MEMORY_SESSION_ACTIVE=true
        echo "[MemoryHook] 会话已启动: $_MEMORY_SESSION_ID"
        return 0
    else
        echo "[MemoryHook] 会话启动失败，可能是 JSON 解析问题"
        return 1
    fi
}

# 内部函数：自动启动会话
_start_memory_session() {
    start_memory_session "default"
}

# ============================================
# 结束会话
# ============================================
end_memory_session() {
    local result
    result=$(python3 "$HOOK_CLI" end --output json 2>/dev/null)
    
    _MEMORY_SESSION_ACTIVE=false
    _MEMORY_SESSION_ID=""
    
    echo "[MemoryHook] 会话已结束" >&2
}

# ============================================
# 获取优化统计
# ============================================
get_memory_stats() {
    # 获取最后一行有效的 JSON（跳过日志）
    python3 "$HOOK_CLI" stats --output json 2>&1 | tail -20 | grep -A20 '"success"' | head -30
}

# ============================================
# 显示记忆系统状态
# ============================================
show_memory_status() {
    echo "=== 记忆系统优化 v2.0 状态 ==="
    echo ""
    
    # 获取 stats JSON（从日志中提取）
    local stats_output
    stats_output=$(python3 "$HOOK_CLI" stats --output json 2>&1)
    
    # 提取 JSON 部分（从第一个 { 到最后一个 }）
    local json_part
    json_part=$(echo "$stats_output" | sed -n '/^{/,/^}$/p')
    
    if [[ -z "$json_part" ]]; then
        # 如果直接匹配失败，尝试提取包含 "success" 的行开始的 JSON
        json_part=$(echo "$stats_output" | grep -A50 '"success"' | grep -B50 '^}$' | head -60)
    fi
    
    if [[ -n "$json_part" ]]; then
        # 解析并显示关键信息
        python3 << EOF
import json
import sys

data = '''$json_part'''
try:
    result = json.loads(data)
    if result.get('success'):
        stats = result.get('stats', {})
        
        # Prompt 缓存
        pc = stats.get('prompt_cache', {})
        print('Prompt 缓存:')
        print(f"  - 命中率: {pc.get('metrics', {}).get('hit_rate', 0)}%")
        print(f"  - 节省 Token: {pc.get('metrics', {}).get('total_tokens_saved', 0)}")
        print()
        
        # 向量搜索
        vs = stats.get('vector_search', {})
        print('向量搜索:')
        print(f"  - 已索引: {vs.get('total_vectors', 0)} 条")
        print(f"  - 模型: {vs.get('model', 'unknown')}")
        print()
        
        # 记忆压缩
        cp = stats.get('compression', {})
        print('记忆压缩:')
        print(f"  - 压缩次数: {cp.get('total_compressions', 0)}")
        print(f"  - 节省 Token: {cp.get('total_tokens_saved', 0)}")
        print()
        
        print(f"会话状态: {'活跃' if stats.get('session_active') else '未启动'}")
    else:
        print('获取状态失败')
except Exception as e:
    print(f'解析失败: {e}')
    print(f'原始数据: {data[:100]}...')
EOF
    else
        echo "无法获取统计"
    fi
}

# ============================================
# 导出函数（供外部调用）
# ============================================
export -f on_user_message on_ai_response start_memory_session end_memory_session
export -f get_memory_stats show_memory_status

# ============================================
# 如果直接执行此脚本，显示帮助
# ============================================
if [[ "${BASH_SOURCE[0]}" == "${0}" ]]; then
    echo "OpenClaw 记忆系统优化 v2.0 - 消息钩子"
    echo ""
    echo "使用方法："
    echo "  source $0"
    echo ""
    echo "可用函数："
    echo "  start_memory_session [user_id]  - 开始新会话"
    echo "  on_user_message 'message'       - 处理用户消息"
    echo "  on_ai_response 'response'       - 处理 AI 回复"
    echo "  end_memory_session              - 结束会话"
    echo "  get_memory_stats                - 获取统计"
    echo "  show_memory_status              - 显示状态"
    echo ""
    echo "示例："
    echo "  source $0"
    echo "  start_memory_session"
    echo "  on_user_message '你好'"
    echo "  on_ai_response '你好！有什么可以帮你的？'"
    echo "  show_memory_status"
    echo "  end_memory_session"
fi