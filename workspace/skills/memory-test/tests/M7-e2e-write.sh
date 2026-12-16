#!/bin/bash
# M7: 端到端写入验证（v4）- 确保新数据写入后 v4 字段正确

set -e

DB_PATH="/root/.openclaw/memory-tdai/vectors.db"
echo "=========================================="
echo "  M7: 端到端写入验证（v4）"
echo "=========================================="

python3 << 'PYEOF'
import sqlite3
import json
import os
import glob

db_path = "/root/.openclaw/memory-tdai/vectors.db"
conn = sqlite3.connect(db_path)
cursor = conn.cursor()

print("\n[测试 1] 最新 L1 记录 topic_id 非 NULL")
cursor.execute("""
    SELECT record_id, topic_id, status, version, evidence_ids
    FROM l1_records
    ORDER BY created_time DESC
    LIMIT 5
""")
null_topic = 0
for row in cursor.fetchall():
    rid, tid, status, ver, eid = row
    has_topic = "✅" if tid is not None else "❌"
    print(f"  {has_topic} {rid[:30]}... topic_id={tid} status={status} v={ver}")
    if tid is None:
        null_topic += 1

if null_topic > 0:
    print(f"  ⚠️ {null_topic}/5 条记录 topic_id 为 NULL!")
else:
    print("  ✅ 最新记录全部有 topic_id")

print("\n[测试 2] 最新 L1 记录 evidence_ids 非空")
cursor.execute("""
    SELECT record_id, evidence_ids
    FROM l1_records
    ORDER BY created_time DESC
    LIMIT 5
""")
empty_evidence = 0
for row in cursor.fetchall():
    rid, eid = row
    has_evidence = False
    if eid:
        try:
            parsed = json.loads(eid)
            has_evidence = len(parsed) > 0
        except:
            pass
    status = "✅" if has_evidence else "❌"
    print(f"  {status} {rid[:30]}... evidence_ids={eid[:50] if eid else 'NULL'}")
    if not has_evidence:
        empty_evidence += 1

print("\n[测试 3] 议题表与 L1 记录一致性")
cursor.execute("""
    SELECT t.topic_id, t.topic_name, COUNT(l.record_id) as cnt
    FROM topics t
    LEFT JOIN l1_records l ON t.topic_id = l.topic_id
    WHERE t.archived = 0
    GROUP BY t.topic_id
    ORDER BY t.topic_id DESC
    LIMIT 5
""")
for row in cursor.fetchall():
    tid, name, cnt = row
    status = "✅" if cnt > 0 else "❌ 孤立议题"
    print(f"  {status} topic #{tid}: {name[:40]}... ({cnt} 条 L1)")

print("\n[测试 4] Jiti 缓存一致性检查")
jiti_files = glob.glob("/tmp/jiti/memory-tdai-*.cjs")
if jiti_files:
    for f in jiti_files:
        with open(f, 'r', errors='replace') as fh:
            content = fh.read()
            # 检查 SQL 字段名
            if 'WHERE id = ?' in content and 'l1_records' in content:
                # 进一步确认是否是 record_id 相关
                idx = content.find('WHERE id = ?')
                context = content[max(0,idx-100):idx+30]
                if 'topic_id' in context or 'version' in context:
                    print(f"  ❌ {os.path.basename(f)}: 包含旧 SQL 'WHERE id = ?'")
                else:
                    print(f"  ✅ {os.path.basename(f)}: 'WHERE id = ?' 不在 v4 代码中")
            elif 'WHERE record_id = ?' in content:
                print(f"  ✅ {os.path.basename(f)}: 使用正确字段 'WHERE record_id = ?'")
            else:
                print(f"  ℹ️ {os.path.basename(f)}: 未找到相关 SQL")
else:
    print("  ℹ️ 无 Jiti 缓存文件（Gateway 未启动或已清理）")

print("\n[测试 5] 源码一致性检查")
source_file = "/root/.openclaw/extensions/memory-tdai/index.ts"
if os.path.exists(source_file):
    with open(source_file, 'r') as f:
        content = f.read()
    if 'WHERE record_id = ?' in content:
        print("  ✅ 源码使用正确字段 'WHERE record_id = ?'")
    elif 'WHERE id = ?' in content:
        print("  ❌ 源码使用错误字段 'WHERE id = ?'")
    else:
        print("  ⚠️ 源码中未找到相关 SQL")
else:
    print("  ❌ 源码文件不存在")

conn.close()

print("\n==========================================")
print("  M7 测试完成")
print("==========================================")
PYEOF
