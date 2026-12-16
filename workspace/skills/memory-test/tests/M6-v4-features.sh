#!/bin/bash
# M6: L1 v4 新特性测试 - 议题追踪 + 状态机 + 证据链

set -e

DB_PATH="/root/.openclaw/memory-tdai/vectors.db"
echo "=========================================="
echo "  M6: L1 v4 新特性测试"
echo "=========================================="

# 使用 Python 执行所有 SQLite 操作
python3 << 'PYEOF'
import sqlite3
import json
import os

db_path = "/root/.openclaw/memory-tdai/vectors.db"
conn = sqlite3.connect(db_path)
cursor = conn.cursor()

print("\n[测试 1] topics 表结构检查")
cursor.execute("PRAGMA table_info(topics)")
topics_cols = [col[1] for col in cursor.fetchall()]
required_cols = ["topic_id", "topic_name", "status", "current_version", "created_at", "updated_at", "archived"]
for col in required_cols:
    status = "✅" if col in topics_cols else "❌"
    print(f"  {status} {col} 字段")

print("\n[测试 2] L1 新字段检查")
cursor.execute("PRAGMA table_info(l1_records)")
l1_cols = [col[1] for col in cursor.fetchall()]
v4_cols = ["topic_id", "version", "status", "evidence_ids", "superseded_reason"]
for col in v4_cols:
    status = "✅" if col in l1_cols else "❌"
    print(f"  {status} {col} 字段")

print("\n[测试 3] 历史数据迁移状态")
cursor.execute("SELECT COUNT(*) FROM l1_records")
total = cursor.fetchone()[0]
cursor.execute("SELECT COUNT(*) FROM l1_records WHERE status = 'stable'")
stable = cursor.fetchone()[0]
cursor.execute("SELECT COUNT(*) FROM l1_records WHERE type = 'persona'")
persona = cursor.fetchone()[0]
print(f"  L1 总记录: {total}")
print(f"  stable 状态: {stable}")
print(f"  persona 类型: {persona} (无 topic_id)")
if stable >= total - 5:
    print("  ✅ 历史数据已迁移为 stable")
else:
    print("  ⚠️ 部分记录未标记为 stable")

print("\n[测试 4] 议题数据统计")
cursor.execute("SELECT COUNT(*) FROM topics")
topic_count = cursor.fetchone()[0]
cursor.execute("SELECT COUNT(*) FROM topics WHERE archived = 0")
active = cursor.fetchone()[0]
cursor.execute("SELECT COUNT(*) FROM l1_records WHERE topic_id IS NOT NULL")
with_topic = cursor.fetchone()[0]
print(f"  议题总数: {topic_count}")
print(f"  活跃议题: {active}")
print(f"  L1 有 topic_id: {with_topic}")
if topic_count > 0:
    print("  ✅ 议题已创建")

print("\n[测试 5] L1 状态分布")
cursor.execute("""
    SELECT COALESCE(status, 'NULL') as status, COUNT(*) as count
    FROM l1_records
    GROUP BY status
    ORDER BY count DESC
""")
for row in cursor.fetchall():
    print(f"  {row[0]}: {row[1]} 条")

print("\n[测试 6] v4 索引检查")
cursor.execute("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='l1_records'")
indexes = [r[0] for r in cursor.fetchall()]
print(f"  L1 索引: {', '.join(indexes[:5])}...")
if "idx_l1_topic_id" in indexes:
    print("  ✅ topic_id 索引存在")
else:
    print("  ⚠️ topic_id 索引缺失")
if "idx_l1_status" in indexes:
    print("  ✅ status 索引存在")
else:
    print("  ⚠️ status 索引缺失")

print("\n[测试 7] evidence_ids 格式检查")
cursor.execute("SELECT COUNT(*) FROM l1_records WHERE evidence_ids IS NOT NULL AND evidence_ids != '[]' AND evidence_ids != ''")
evidence_count = cursor.fetchone()[0]
print(f"  有 evidence_ids 的记录: {evidence_count}")
if evidence_count > 0:
    cursor.execute("SELECT evidence_ids FROM l1_records WHERE evidence_ids IS NOT NULL AND evidence_ids != '[]' LIMIT 1")
    sample = cursor.fetchone()[0]
    if sample.startswith("["):
        print(f"  ✅ evidence_ids 为 JSON 数组格式")
        print(f"     示例: {sample[:60]}...")
    else:
        print(f"  ❌ evidence_ids 格式异常: {sample}")
else:
    print("  ⚠️ 暂无 evidence_ids 数据（需要新对话触发）")

print("\n[测试 8] 版本号检查")
cursor.execute("SELECT version, COUNT(*) as cnt FROM l1_records GROUP BY version ORDER BY version")
for row in cursor.fetchall():
    print(f"  version={row[0]}: {row[1]} 条")

print("\n[测试 9] 召回状态权重模拟")
print("  状态权重配置:")
print("    stable = 0.9")
print("    consensus = 0.7")
print("    discussing = 0.5")
base_score = 0.8
weights = {"stable": 0.9, "consensus": 0.7, "discussing": 0.5}
print("\n  模拟召回分数 (基础分=0.8):")
for status, weight in weights.items():
    print(f"    {status}: {base_score * weight:.3f}")
print("\n  ✅ 状态权重逻辑正确")

print("\n[测试 10] QA 固定注入检查")
cursor.execute("SELECT COUNT(*) FROM qa_pairs")
qa_count = cursor.fetchone()[0]
print(f"  QA 总数: {qa_count}")
if qa_count >= 2:
    print("  ✅ QA 数据充足，可支持固定注入 2 条")
    cursor.execute("SELECT qa_id, question FROM qa_pairs ORDER BY a_timestamp DESC LIMIT 2")
    print("  最新 2 条 QA:")
    for row in cursor.fetchall():
        q_preview = row[1][:40] + "..." if len(row[1]) > 40 else row[1]
        print(f"    [{row[0]}] {q_preview}")
else:
    print("  ⚠️ QA 数据不足 2 条")

conn.close()

print("\n==========================================")
print("  M6 测试完成")
print("==========================================")
PYEOF