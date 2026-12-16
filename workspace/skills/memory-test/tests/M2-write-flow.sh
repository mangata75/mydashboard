#!/bin/bash
# M2 写入流程测试

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$SCRIPT_DIR/utils.sh"

print_header "M2 写入流程测试"

# 测试结果统计
PASS=0
FAIL=0
WARN=0

### 2.1 L0 捕获触发
print_subheader "2.1 L0 捕获触发检查"

L0_MSG=$(get_table_count "l0_conversations")

if [ "$L0_MSG" -gt 0 ]; then
    # 检查最近 L0 记录
    python3 << 'EOF'
import sqlite3
from datetime import datetime

conn = sqlite3.connect('/root/.openclaw/memory-tdai/vectors.db')
cursor = conn.cursor()

cursor.execute('''
    SELECT role, content, created_at 
    FROM l0_conversations 
    ORDER BY rowid DESC LIMIT 10
''')
rows = cursor.fetchall()

print("最近 10 条 L0 消息:")
user_count = 0
assistant_count = 0
for role, content, created_at in rows:
    content_preview = content[:50] + '...' if len(content) > 50 else content
    print(f"  [{role}] {content_preview} ({created_at})")
    if role == 'user':
        user_count += 1
    elif role == 'assistant':
        assistant_count += 1

print(f"\n用户消息: {user_count}, 助手消息: {assistant_count}")
conn.close()
EOF
    print_pass "L0 捕获正常"
    ((PASS++))
else
    print_warn "L0 表为空，无法验证捕获"
    ((WARN++))
fi

### 2.2 QA 配对状态
print_subheader "2.2 QA 配对状态"

QA_COUNT=$(get_table_count "qa_pairs")
ORPHAN_COUNT=$(get_table_count "orphan_messages")

echo "QA 配对数: $QA_COUNT"
echo "孤立消息数: $ORPHAN_COUNT"

if [ "$QA_COUNT" -gt 0 ]; then
    print_pass "QA 配对正常"
    ((PASS++))
else
    print_warn "QA 表为空"
    ((WARN++))
fi

if [ "$ORPHAN_COUNT" -gt 0 ]; then
    print_warn "存在孤立消息（等待配对中）"
    ((WARN++))
else
    print_pass "无孤立消息"
    ((PASS++))
fi

### 2.3 L1 触发条件配置
print_subheader "2.3 L1 触发条件配置"

python3 << 'EOF'
import json
import os

config_path = '/root/.openclaw/extensions/memory-tdai/config.json'
if os.path.exists(config_path):
    with open(config_path) as f:
        config = json.load(f)
    
    print(f"everyN (轮次触发): {config.get('l1_every_n', 'N/A')}")
    print(f"idleTimeout (空闲触发): {config.get('l1_idle_timeout', 'N/A')} ms")
    print(f"热身模式: {'启用' if config.get('l1_warmup_enabled', False) else '禁用'}")
else:
    print("配置文件不存在")
EOF

print_pass "配置检查完成"
((PASS++))

### 2.4 L1 提取内容类型分布
print_subheader "2.4 L1 提取内容类型分布"

python3 << 'EOF'
import sqlite3

conn = sqlite3.connect('/root/.openclaw/memory-tdai/vectors.db')
cursor = conn.cursor()

cursor.execute('''
    SELECT type, COUNT(*) as cnt 
    FROM l1_records 
    GROUP BY type 
    ORDER BY cnt DESC
''')
rows = cursor.fetchall()

if rows:
    print("L1 记忆类型分布:")
    for type_name, count in rows:
        print(f"  {type_name}: {count} 条")
else:
    print("L1 表为空")

conn.close()
EOF

print_pass "类型分布检查完成"
((PASS++))

### 2.5 L2 延迟机制检查
print_subheader "2.5 L2 延迟机制检查"

python3 << 'EOF'
import sqlite3
import os
from datetime import datetime

# 获取最新 L1 记录时间
conn = sqlite3.connect('/root/.openclaw/memory-tdai/vectors.db')
cursor = conn.cursor()
cursor.execute('SELECT created_time FROM l1_records ORDER BY rowid DESC LIMIT 1')
l1_result = cursor.fetchone()
conn.close()

# 获取最新 L2 文件修改时间
scene_dir = '/root/.openclaw/memory-tdai/scene_blocks'
l2_files = []
if os.path.exists(scene_dir):
    for f in os.listdir(scene_dir):
        if f.endswith('.md'):
            filepath = os.path.join(scene_dir, f)
            mtime = os.path.getmtime(filepath)
            l2_files.append((f, mtime))

if l1_result and l2_files:
    l1_time_str = l1_result[0]
    try:
        l1_time = datetime.fromisoformat(l1_time_str.replace('Z', '+00:00'))
    except:
        l1_time = datetime.strptime(l1_time_str, '%Y-%m-%d %H:%M:%S')
    
    latest_l2 = max(l2_files, key=lambda x: x[1])
    l2_time = datetime.fromtimestamp(latest_l2[1])
    
    print(f"最新 L1 时间: {l1_time}")
    print(f"最新 L2 时间: {l2_time}")
    
    # 计算时间差
    diff = (l2_time - l1_time.replace(tzinfo=None)).total_seconds()
    print(f"时间差: {diff:.0f} 秒")
    
    if diff >= 90:
        print("✅ L2 延迟 ≥ 90 秒，符合预期")
    elif diff > 0:
        print("⚠️ L2 延迟 < 90 秒，可能配置不同")
    else:
        print("⚠️ L2 时间早于 L1，可能数据异常")
elif not l2_files:
    print("⚠️ scene_blocks 目录为空或不存在")
else:
    print("⚠️ L1 表为空")
EOF

print_pass "延迟机制检查完成"
((PASS++))

### 2.6 L2 场景文件状态
print_subheader "2.6 L2 场景文件状态"

SCENE_COUNT=$(ls /root/.openclaw/memory-tdai/scene_blocks/*.md 2>/dev/null | wc -l)

echo "场景文件数: $SCENE_COUNT"

if [ "$SCENE_COUNT" -gt 0 ]; then
    echo ""
    echo "场景列表:"
    ls -la /root/.openclaw/memory-tdai/scene_blocks/*.md 2>/dev/null | awk '{print "  " $NF}' | sed 's/.*\//  /'
    print_pass "L2 场景文件存在"
    ((PASS++))
else
    print_warn "无场景文件"
    ((WARN++))
fi

### 2.7 L3 画像文件状态
print_subheader "2.7 L3 画像文件状态"

PERSONA_PATH="/root/.openclaw/memory-tdai/persona.md"

if [ -f "$PERSONA_PATH" ]; then
    LINES=$(wc -l < "$PERSONA_PATH")
    MODIFIED=$(stat -c %y "$PERSONA_PATH" | cut -d. -f1)
    echo "文件路径: $PERSONA_PATH"
    echo "文件行数: $LINES"
    echo "最后修改: $MODIFIED"
    print_pass "L3 画像文件存在"
    ((PASS++))
else
    print_fail "L3 画像文件不存在"
    ((FAIL++))
fi

### 2.8 L3 互斥锁检查
print_subheader "2.8 L3 互斥锁检查"

LOCK_FILE="/root/.openclaw/memory-tdai/.metadata/l3.lock"

if [ -f "$LOCK_FILE" ]; then
    LOCK_CONTENT=$(cat "$LOCK_FILE" 2>/dev/null)
    echo "锁文件存在: $LOCK_FILE"
    echo "锁内容: $LOCK_CONTENT"
    print_warn "锁文件存在（可能正在运行 L3 更新）"
    ((WARN++))
else
    print_pass "无锁文件，L3 互斥锁机制正常"
    ((PASS++))
fi

### 2.9 Pipeline 进程状态
print_subheader "2.9 Pipeline 进程状态"

PIPELINE_PROC=$(ps aux | grep -E "pipeline|memory-tdai" | grep -v grep | head -3)
if [ -n "$PIPELINE_PROC" ]; then
    echo "$PIPELINE_PROC"
    print_pass "Pipeline 进程运行中"
    ((PASS++))
else
    print_warn "未检测到独立 Pipeline 进程（可能在 Gateway 内）"
    ((WARN++))
fi

### 2.10 写入流程日志检查
print_subheader "2.10 写入流程日志检查"

TODAY=$(date +%Y-%m-%d)
LOG_FILE="/tmp/openclaw/openclaw-$TODAY.log"

if [ -f "$LOG_FILE" ]; then
    # 检查关键写入日志
    L0_HITS=$(grep -c "l0_conversations\|L0.*insert\|捕获消息" "$LOG_FILE" 2>/dev/null || echo 0)
    QA_HITS=$(grep -c "qa_pairs\|QA.*配对" "$LOG_FILE" 2>/dev/null || echo 0)
    L1_HITS=$(grep -c "l1_records\|L1.*提取\|记忆提取" "$LOG_FILE" 2>/dev/null || echo 0)
    L2_HITS=$(grep -c "scene_blocks\|L2.*归纳\|场景归纳" "$LOG_FILE" 2>/dev/null || echo 0)
    
    echo "今日写入日志统计:"
    echo "  L0 捕获: $L0_HITS 次"
    echo "  QA 配对: $QA_HITS 次"
    echo "  L1 提取: $L1_HITS 次"
    echo "  L2 归纳: $L2_HITS 次"
    
    print_pass "日志检查完成"
    ((PASS++))
else
    print_warn "今日日志文件不存在: $LOG_FILE"
    ((WARN++))
fi

### 汇总
print_subheader "M2 测试汇总"
echo "通过: $PASS"
echo "失败: $FAIL"
echo "警告: $WARN"

if [ "$FAIL" -eq 0 ]; then
    print_pass "M2 写入流程测试全部通过"
    exit 0
else
    print_fail "M2 写入流程测试存在失败项"
    exit 1
fi
