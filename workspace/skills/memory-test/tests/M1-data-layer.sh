#!/bin/bash
# M1 数据层基础测试

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$SCRIPT_DIR/utils.sh"

print_header "M1 数据层基础测试"

# 测试结果统计
PASS=0
FAIL=0
WARN=0

### 1.1 JSONL vs SQLite 数据一致性
print_subheader "1.1 JSONL vs SQLite 数据一致性"

JSONL_COUNT=$(find /root/.openclaw/memory-tdai/records -name "*.jsonl" -exec cat {} \; 2>/dev/null | wc -l)
L1_COUNT=$(get_table_count "l1_records")
QA_COUNT=$(get_table_count "qa_pairs")

echo "JSONL 记录: $JSONL_COUNT"
echo "SQLite L1: $L1_COUNT"
echo "SQLite QA: $QA_COUNT"

if [ "$JSONL_COUNT" -gt 0 ]; then
    GAP=$((JSONL_COUNT - L1_COUNT))
    GAP_PCT=$(python3 -c "print(f'{$GAP / $JSONL_COUNT * 100:.1f}%')")
    echo "差距: $GAP 条 ($GAP_PCT)"
    
    if [ "$GAP" -eq 0 ]; then
        print_pass "数据完全一致"
        ((PASS++))
    elif [ $(python3 -c "print($GAP / $JSONL_COUNT < 0.05)") == "True" ]; then
        print_warn "差距 < 5%"
        ((WARN++))
    else
        print_fail "差距过大"
        ((FAIL++))
    fi
else
    print_warn "JSONL 目录为空"
    ((WARN++))
fi

### 1.2 时间戳异常检测
print_subheader "1.2 时间戳异常检测"

ANOMALIES=$(python3 << 'EOF'
import sqlite3
conn = sqlite3.connect('/root/.openclaw/memory-tdai/vectors.db')
cursor = conn.cursor()
cursor.execute("""
    SELECT COUNT(*) FROM l1_records 
    WHERE created_time < '2000-01-01' OR created_time LIKE '1970%'
""")
print(cursor.fetchone()[0])
conn.close()
EOF
)

echo "时间戳异常记录: $ANOMALIES 条"

if [ "$ANOMALIES" -eq 0 ]; then
    print_pass "无时间戳异常"
    ((PASS++))
else
    print_fail "发现 $ANOMALIES 条异常记录"
    ((FAIL++))
fi

### 1.3 sqlite-vec 扩展验证
print_subheader "1.3 sqlite-vec 扩展验证"

VEC_EXT_INFO=$(python3 << 'PYEOF'
import sqlite3
import os

vec_ext = '/root/.openclaw/extensions/memory-tdai/node_modules/sqlite-vec-linux-x64/vec0.so'
db_path = '/root/.openclaw/memory-tdai/vectors.db'

# 检查扩展文件
if not os.path.exists(vec_ext):
    print("VEC_EXT_STATUS=NOT_FOUND")
    print(f"VEC_EXT_PATH={vec_ext}")
else:
    print(f"VEC_EXT_PATH={vec_ext}")
    print(f"VEC_EXT_SIZE={os.path.getsize(vec_ext)}")
    
    # 尝试加载扩展
    conn = sqlite3.connect(db_path)
    try:
        conn.enable_load_extension(True)
        conn.load_extension(vec_ext)
        cursor = conn.cursor()
        
        # 获取版本
        cursor.execute("SELECT vec_version()")
        version = cursor.fetchone()[0]
        print(f"VEC_VERSION={version}")
        print("VEC_EXT_STATUS=LOADED")
        
        # 验证向量操作
        cursor.execute("SELECT COUNT(*) FROM qa_vec_rowids")
        count = cursor.fetchone()[0]
        print(f"VEC_QA_COUNT={count}")
        
        # 验证向量维度函数
        cursor.execute("SELECT vec_length(embedding) FROM qa_vec LIMIT 1")
        dim = cursor.fetchone()[0]
        print(f"VEC_DIMENSION={dim}")
        
    except Exception as e:
        print(f"VEC_EXT_STATUS=ERROR")
        print(f"VEC_ERROR={e}")
    finally:
        conn.close()
PYEOF
)

eval "$VEC_EXT_INFO"

if [ "$VEC_EXT_STATUS" == "LOADED" ]; then
    echo "扩展版本: ${VEC_VERSION:-N/A}"
    echo "向量维度: ${VEC_DIMENSION:-N/A}"
    echo "QA 向量数: ${VEC_QA_COUNT:-N/A}"
    print_pass "sqlite-vec 扩展加载成功"
    ((PASS++))
elif [ "$VEC_EXT_STATUS" == "NOT_FOUND" ]; then
    echo "路径: ${VEC_EXT_PATH}"
    print_fail "扩展文件不存在"
    ((FAIL++))
else
    echo "错误: ${VEC_ERROR:-未知}"
    print_fail "扩展加载失败"
    ((FAIL++))
fi

### 1.4 QA/L1 最新写入时间
print_subheader "1.4 QA/L1 最新写入时间"

LATEST_TIME=$(python3 << 'PYEOF'
import sqlite3
from datetime import datetime, timezone

db_path = '/root/.openclaw/memory-tdai/vectors.db'
conn = sqlite3.connect(db_path)
cursor = conn.cursor()

# QA 最新写入时间 (q_timestamp 是毫秒时间戳)
cursor.execute("SELECT MAX(q_timestamp) FROM qa_pairs")
qa_ts = cursor.fetchone()[0]
if qa_ts:
    qa_dt = datetime.fromtimestamp(qa_ts / 1000, tz=timezone.utc)
    qa_time_str = qa_dt.strftime('%Y-%m-%d_%H-%M-%S')
    print(f"QA_LATEST_TIME={qa_time_str}")
    # 计算距离现在多久
    now = datetime.now(timezone.utc)
    delta = now - qa_dt
    hours_ago = delta.total_seconds() / 3600
    print(f"QA_HOURS_AGO={hours_ago:.1f}")
else:
    print("QA_LATEST_TIME=N/A")

# L1 最新写入时间
cursor.execute("SELECT MAX(created_time) FROM l1_records")
l1_ts = cursor.fetchone()[0]
if l1_ts:
    print(f"L1_LATEST_TIME={l1_ts}")
    try:
        # 解析 ISO 格式时间
        if 'T' in l1_ts:
            l1_dt = datetime.fromisoformat(l1_ts.replace('Z', '+00:00'))
            now = datetime.now(timezone.utc)
            delta = now - l1_dt
            hours_ago = delta.total_seconds() / 3600
            print(f"L1_HOURS_AGO={hours_ago:.1f}")
    except:
        pass
else:
    print("L1_LATEST_TIME=N/A")

# 检查最近1小时新增的 QA
cursor.execute("SELECT COUNT(*) FROM qa_pairs")
qa_count = cursor.fetchone()[0]

cursor.execute("SELECT COUNT(*) FROM qa_pairs WHERE q_timestamp > ?", (int((datetime.now(timezone.utc).timestamp() - 3600) * 1000),))
qa_recent = cursor.fetchone()[0]
print(f"QA_RECENT_1H={qa_recent}")

conn.close()
PYEOF
)

eval "$LATEST_TIME"

echo "QA 最新写入: ${QA_LATEST_TIME:-N/A} (${QA_HOURS_AGO:-N/A} 小时前)"
echo "L1 最新写入: ${L1_LATEST_TIME:-N/A} (${L1_HOURS_AGO:-N/A} 小时前)"
echo "近1小时新增 QA: ${QA_RECENT_1H:-0} 条"

# 判断是否需要告警（超过24小时无新数据）
if [ -n "$QA_HOURS_AGO" ]; then
    if [ $(python3 -c "print($QA_HOURS_AGO > 24)") == "True" ]; then
        print_warn "QA 超过 24 小时无新数据"
        ((WARN++))
    else
        print_pass "QA 写入时间正常"
        ((PASS++))
    fi
else
    print_warn "无法获取 QA 写入时间"
    ((WARN++))
fi

if [ -n "$L1_HOURS_AGO" ]; then
    if [ $(python3 -c "print($L1_HOURS_AGO > 24)") == "True" ]; then
        print_warn "L1 超过 24 小时无新数据"
        ((WARN++))
    else
        print_pass "L1 写入时间正常"
        ((PASS++))
    fi
else
    print_warn "无法获取 L1 写入时间"
    ((WARN++))
fi

### 1.5 QA 向量覆盖率 + 详细验证
print_subheader "1.5 QA 向量覆盖率"

QA_VEC_DETAIL=$(python3 << 'PYEOF'
import sqlite3
import os

db_path = '/root/.openclaw/memory-tdai/vectors.db'
vec_ext = '/root/.openclaw/extensions/memory-tdai/node_modules/sqlite-vec-linux-x64/vec0.so'

conn = sqlite3.connect(db_path)
if os.path.exists(vec_ext):
    conn.enable_load_extension(True)
    conn.load_extension(vec_ext)
cursor = conn.cursor()

# 源表数量
cursor.execute('SELECT COUNT(*) FROM qa_pairs')
qa_count = cursor.fetchone()[0]

# 向量数量（从 _rowids 表获取）
cursor.execute('SELECT COUNT(*) FROM qa_vec_rowids')
vec_count = cursor.fetchone()[0]

coverage = vec_count / qa_count * 100 if qa_count > 0 else 0

print(f"QA_PAIRS_COUNT={qa_count}")
print(f"QA_VEC_COUNT={vec_count}")
print(f"QA_VEC_COVERAGE={coverage:.1f}")

# 检查是否有向量缺少源记录（向量 > 源记录 = 孤立向量）
if vec_count > qa_count:
    orphan_vec = vec_count - qa_count
    print(f"QA_ORPHAN_VEC={orphan_vec}")
else:
    print(f"QA_ORPHAN_VEC=0")

# 最新向量时间
cursor.execute('SELECT created_at FROM qa_pairs ORDER BY created_at DESC LIMIT 1')
latest = cursor.fetchone()
if latest:
    print(f"QA_LATEST={latest[0]}")

conn.close()
PYEOF
)

eval "$QA_VEC_DETAIL"

QA_REC=${QA_PAIRS_COUNT:-0}
QA_VEC=${QA_VEC_COUNT:-0}
QA_COV=${QA_VEC_COVERAGE:-0}
QA_ORPHAN=${QA_ORPHAN_VEC:-0}

echo "QA 对: $QA_REC"
echo "QA 向量: $QA_VEC"
echo "覆盖率: ${QA_COV}%"

if [ "$QA_REC" -gt 0 ]; then
    if [ $(python3 -c "print($QA_COV >= 99)") == "True" ]; then
        print_pass "QA 向量覆盖率正常 (≥99%)"
        ((PASS++))
    elif [ $(python3 -c "print($QA_COV >= 90)") == "True" ]; then
        print_warn "QA 向量覆盖率偏低 (90-99%)"
        ((WARN++))
    else
        print_fail "QA 向量覆盖率异常 (<90%)"
        ((FAIL++))
    fi
    
    # 孤立向量检查
    if [ "$QA_ORPHAN" -gt 0 ]; then
        print_warn "QA 孤立向量: $QA_ORPHAN 条（有向量但无源记录）"
        ((WARN++))
    fi
else
    print_warn "QA 表为空"
    ((WARN++))
fi

### 1.6 L1 向量覆盖率 + 详细验证
print_subheader "1.6 L1 向量覆盖率"

L1_VEC_DETAIL=$(python3 << 'PYEOF'
import sqlite3
import os

db_path = '/root/.openclaw/memory-tdai/vectors.db'
vec_ext = '/root/.openclaw/extensions/memory-tdai/node_modules/sqlite-vec-linux-x64/vec0.so'

conn = sqlite3.connect(db_path)
if os.path.exists(vec_ext):
    conn.enable_load_extension(True)
    conn.load_extension(vec_ext)
cursor = conn.cursor()

# 源表数量
cursor.execute('SELECT COUNT(*) FROM l1_records')
l1_count = cursor.fetchone()[0]

# 向量数量（从 _rowids 表获取）
cursor.execute('SELECT COUNT(*) FROM l1_vec_rowids')
vec_count = cursor.fetchone()[0]

coverage = vec_count / l1_count * 100 if l1_count > 0 else 0

print(f"L1_RECORDS_COUNT={l1_count}")
print(f"L1_VEC_COUNT={vec_count}")
print(f"L1_VEC_COVERAGE={coverage:.1f}")

# 孤立向量检查
if vec_count > l1_count:
    orphan_vec = vec_count - l1_count
    print(f"L1_ORPHAN_VEC={orphan_vec}")
else:
    print(f"L1_ORPHAN_VEC=0")

# 最新记录时间
cursor.execute('SELECT created_time FROM l1_records ORDER BY created_time DESC LIMIT 1')
latest = cursor.fetchone()
if latest:
    print(f"L1_LATEST={latest[0]}")

# v4 字段检查
cursor.execute("PRAGMA table_info(l1_records)")
cols = [r[1] for r in cursor.fetchall()]
has_topic_id = 'topic_id' in cols
has_version = 'version' in cols
has_status = 'status' in cols
has_evidence = 'evidence_ids' in cols
print(f"L1_V4_FIELDS=topic_id:{has_topic_id},version:{has_version},status:{has_status},evidence_ids:{has_evidence}")

# v4 字段填充率
if has_topic_id:
    cursor.execute('SELECT COUNT(*) FROM l1_records WHERE topic_id IS NOT NULL')
    filled = cursor.fetchone()[0]
    print(f"L1_TOPIC_ID_FILLED={filled}/{l1_count}")
if has_status:
    cursor.execute("SELECT COUNT(*) FROM l1_records WHERE status IS NOT NULL AND status != ''")
    filled = cursor.fetchone()[0]
    print(f"L1_STATUS_FILLED={filled}/{l1_count}")

conn.close()
PYEOF
)

eval "$L1_VEC_DETAIL"

L1_REC=${L1_RECORDS_COUNT:-0}
L1_VEC=${L1_VEC_COUNT:-0}
L1_COV=${L1_VEC_COVERAGE:-0}
L1_ORPHAN=${L1_ORPHAN_VEC:-0}

echo "L1 记录: $L1_REC"
echo "L1 向量: $L1_VEC"
echo "覆盖率: ${L1_COV}%"

if [ "$L1_REC" -gt 0 ]; then
    if [ $(python3 -c "print($L1_COV >= 99)") == "True" ]; then
        print_pass "L1 向量覆盖率正常 (≥99%)"
        ((PASS++))
    elif [ $(python3 -c "print($L1_COV >= 90)") == "True" ]; then
        print_warn "L1 向量覆盖率偏低 (90-99%)"
        ((WARN++))
    else
        print_fail "L1 向量覆盖率异常 (<90%)"
        ((FAIL++))
    fi
    
    # 孤立向量检查
    if [ "$L1_ORPHAN" -gt 0 ]; then
        print_warn "L1 孤立向量: $L1_ORPHAN 条（有向量但无源记录）"
        ((WARN++))
    fi
else
    print_warn "L1 表为空"
    ((WARN++))
fi

# 输出 v4 字段信息（参考，不作为通过/失败条件）
echo "v4 字段: ${L1_V4_FIELDS:-N/A}"
if [ -n "$L1_TOPIC_ID_FILLED" ]; then
    echo "topic_id 填充: $L1_TOPIC_ID_FILLED"
fi
if [ -n "$L1_STATUS_FILLED" ]; then
    echo "status 填充: $L1_STATUS_FILLED"
fi

### 1.7 FTS5 全文索引完整性 - L1
print_subheader "1.7 L1 FTS 索引完整性"

L1_FTS=$(python3 << 'EOF'
import sqlite3
conn = sqlite3.connect('/root/.openclaw/memory-tdai/vectors.db')
cursor = conn.cursor()
try:
    cursor.execute('SELECT COUNT(*) FROM l1_fts_content')
    print(cursor.fetchone()[0])
except:
    print('0')
conn.close()
EOF
)

echo "L1 记录: $L1_REC"
echo "L1 FTS 索引: $L1_FTS"

if [ "$L1_REC" -gt 0 ]; then
    if [ "$L1_FTS" -eq "$L1_REC" ]; then
        print_pass "L1 FTS 索引完整"
        ((PASS++))
    else
        GAP=$((L1_REC - L1_FTS))
        print_fail "L1 FTS 索引不完整，差距: $GAP"
        ((FAIL++))
    fi
else
    print_warn "L1 表为空，跳过 FTS 检查"
    ((WARN++))
fi

### 1.8 向量维度验证（QA + L1）
print_subheader "1.8 向量维度验证"

VEC_DIM=$(python3 << 'PYEOF'
import sqlite3
import os

db_path = '/root/.openclaw/memory-tdai/vectors.db'
vec_ext = '/root/.openclaw/extensions/memory-tdai/node_modules/sqlite-vec-linux-x64/vec0.so'

conn = sqlite3.connect(db_path)
if os.path.exists(vec_ext):
    conn.enable_load_extension(True)
    conn.load_extension(vec_ext)
cursor = conn.cursor()

EXPECTED_DIM = 512

# QA 向量维度
try:
    cursor.execute('SELECT distance from qa_vec where rowid = 1')
    # sqlite-vec 不直接暴露维度，检查 _info 表
    cursor.execute('SELECT * FROM qa_vec_info')
    info = dict(cursor.fetchall())
    print(f"QA_VEC_INFO={info}")
except Exception as e:
    print(f"QA_VEC_INFO_ERROR={e}")

# 通过 ONNX 服务验证维度
try:
    import requests
    r = requests.post('http://localhost:8000/v1/embeddings',
                      json={'input': '维度测试', 'model': 'bge-small-zh-v1.5'},
                      timeout=10)
    result = r.json()
    dim = len(result['data'][0]['embedding'])
    print(f"ONNX_DIM={dim}")
    print(f"DIM_CHECK={'PASS' if dim == EXPECTED_DIM else 'FAIL'}")
except Exception as e:
    print(f"ONNX_ERROR={e}")
    print(f"DIM_CHECK=SKIP")

conn.close()
PYEOF
)

echo "$VEC_DIM"
if echo "$VEC_DIM" | grep -q "DIM_CHECK=PASS"; then
    print_pass "向量维度正确 (512)"
    ((PASS++))
elif echo "$VEC_DIM" | grep -q "DIM_CHECK=FAIL"; then
    print_fail "向量维度异常"
    ((FAIL++))
else
    print_warn "向量维度验证跳过（ONNX 服务不可用）"
    ((WARN++))
fi

### 汇总
print_subheader "M1 测试汇总"
echo "通过: $PASS"
echo "失败: $FAIL"
echo "警告: $WARN"

if [ "$FAIL" -eq 0 ]; then
    print_pass "M1 数据层测试全部通过"
    exit 0
else
    print_fail "M1 数据层测试存在失败项"
    exit 1
fi
