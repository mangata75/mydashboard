---
name: memory-test
version: 1.0.0
description: memory-tdai 系统功能测试套件。当用户要求测试记忆功能时调用。
license: MIT
---

# Memory-TDAI 系统测试套件

本 Skill 用于全面测试 memory-tdai 记忆系统的各项功能。

## 触发条件

当用户说：
- "测试记忆功能"
- "测试 memory-tdai"
- "测试记忆系统"
- "记忆测试"
- "运行记忆测试"

---

## 测试清单

### 1. 数据层基础测试

#### 1.1 JSONL vs SQLite 数据一致性

```bash
# 检查 JSONL 记录数（按日期）
echo "=== JSONL 记录数 ==="
for f in /root/.openclaw/memory-tdai/records/*.jsonl; do
    count=$(wc -l < "$f")
    echo "$(basename $f): $count 条"
done

# 检查 SQLite L1 记录数
echo ""
echo "=== SQLite L1 记录数 ==="
python3 << 'EOF'
import sqlite3
conn = sqlite3.connect('/root/.openclaw/memory-tdai/vectors.db')
cursor = conn.cursor()

# L1 记录总数
cursor.execute('SELECT COUNT(*) FROM l1_records')
l1_total = cursor.fetchone()[0]
print(f'L1 记录总数: {l1_total}')

# QA 记录总数
cursor.execute('SELECT COUNT(*) FROM qa_pairs')
qa_total = cursor.fetchone()[0]
print(f'QA 记录总数: {qa_total}')

conn.close()
EOF
```

**判定标准**：JSONL 与 SQLite 差距 < 5%

#### 1.2 时间戳异常检测

```bash
# 检查 1970-01-01 异常记录（L4 迁移记录）
python3 << 'EOF'
import sqlite3
conn = sqlite3.connect('/root/.openclaw/memory-tdai/vectors.db')
cursor = conn.cursor()

cursor.execute("""
    SELECT record_id, created_time 
    FROM l1_records 
    WHERE created_time < '2000-01-01' OR created_time LIKE '1970%'
""")
anomalies = cursor.fetchall()
print(f'时间戳异常记录: {len(anomalies)} 条')
for r in anomalies[:5]:
    print(f'  {r[0]}: {r[1]}')

if len(anomalies) == 0:
    print('✅ 无时间戳异常')
else:
    print(f'❌ 发现 {len(anomalies)} 条异常记录')

conn.close()
EOF
```

**判定标准**：应该为 0 条异常

#### 1.3 JSONL vs SQLite 未写入记录检测

```bash
# 检查 JSONL 中有哪些记录未写入 SQLite
python3 << 'EOF'
import json
import sqlite3
import os
from datetime import datetime

# 读取所有 JSONL 记录 ID
jsonl_ids = set()
records_dir = '/root/.openclaw/memory-tdai/records'
for f in os.listdir(records_dir):
    if f.endswith('.jsonl'):
        with open(os.path.join(records_dir, f), 'r') as file:
            for line in file:
                try:
                    data = json.loads(line)
                    rid = data.get('record_id', '')
                    if rid:
                        jsonl_ids.add(rid)
                except:
                    pass

# 读取 SQLite 中的记录 ID
conn = sqlite3.connect('/root/.openclaw/memory-tdai/vectors.db')
cursor = conn.cursor()
cursor.execute('SELECT record_id FROM l1_records')
sqlite_ids = set(row[0] for row in cursor.fetchall())
conn.close()

# 找出差异
only_in_jsonl = jsonl_ids - sqlite_ids
only_in_sqlite = sqlite_ids - jsonl_ids

print(f'JSONL 总记录: {len(jsonl_ids)}')
print(f'SQLite 总记录: {len(sqlite_ids)}')
print(f'只在 JSONL: {len(only_in_jsonl)} 条')
print(f'只在 SQLite: {len(only_in_sqlite)} 条')

if len(only_in_jsonl) > 0:
    print('\n未写入 SQLite 的记录:')
    for rid in list(only_in_jsonl)[:10]:
        print(f'  {rid}')
    if len(only_in_jsonl) > 10:
        print(f'  ... 还有 {len(only_in_jsonl) - 10} 条')

if len(only_in_jsonl) == 0 and len(only_in_sqlite) == 0:
    print('✅ JSONL 与 SQLite 完全一致')
else:
    print('❌ 存在数据不一致')
EOF
```

---

### 2. 向量覆盖率测试

#### 2.0 sqlite-vec 扩展状态检查

```bash
# 检查 sqlite-vec 扩展是否正常加载
python3 << 'EOF'
import sqlite3
import os

conn = sqlite3.connect('/root/.openclaw/memory-tdai/vectors.db')

# 尝试加载扩展
vec_ext = '/root/.openclaw/extensions/memory-tdai/node_modules/sqlite-vec-linux-x64/vec0.so'
if os.path.exists(vec_ext):
    try:
        conn.enable_load_extension(True)
        conn.load_extension(vec_ext)
        print('✅ sqlite-vec 扩展加载成功')
    except Exception as e:
        print(f'❌ sqlite-vec 扩展加载失败: {e}')
else:
    print(f'❌ 扩展文件不存在: {vec_ext}')

conn.close()
EOF
```

#### 2.1 L0 向量覆盖率

```bash
# 检查 L0 消息 vs L0 向量
python3 << 'EOF'
import sqlite3
import os

conn = sqlite3.connect('/root/.openclaw/memory-tdai/vectors.db')
cursor = conn.cursor()

# L0 消息总数
cursor.execute('SELECT COUNT(*) FROM l0_conversations')
l0_msg_count = cursor.fetchone()[0]

# 尝试获取 L0 向量数
try:
    # 加载扩展
    vec_ext = '/root/.openclaw/extensions/memory-tdai/node_modules/sqlite-vec-linux-x64/vec0.so'
    if os.path.exists(vec_ext):
        conn.enable_load_extension(True)
        conn.load_extension(vec_ext)
    
    cursor.execute('SELECT COUNT(*) FROM l0_vec')
    l0_vec_count = cursor.fetchone()[0]
except Exception as e:
    l0_vec_count = 0
    print(f'注意: L0 向量表查询失败 ({e})')

print(f'L0 消息: {l0_msg_count}')
print(f'L0 向量: {l0_vec_count}')

if l0_msg_count > 0:
    coverage = l0_vec_count / l0_msg_count * 100
    print(f'L0 覆盖率: {coverage:.1f}%')
    
    if coverage >= 99:
        print('✅ 覆盖率正常')
    elif coverage >= 90:
        print('⚠️ 覆盖率偏低')
    else:
        print('❌ 覆盖率异常')
        
    # 注意：l0_vec 写入可能已禁用
    if l0_vec_count == 0:
        print('注意: l0_vec 写入可能已禁用（参考 auto-capture.ts）')

conn.close()
EOF
```

#### 2.2 L1 向量覆盖率

```bash
# 检查 L1 记录 vs L1 向量
python3 << 'EOF'
import sqlite3
import os

conn = sqlite3.connect('/root/.openclaw/memory-tdai/vectors.db')
cursor = conn.cursor()

# L1 记录总数
cursor.execute('SELECT COUNT(*) FROM l1_records')
l1_rec_count = cursor.fetchone()[0]

# 尝试获取 L1 向量数
try:
    vec_ext = '/root/.openclaw/extensions/memory-tdai/node_modules/sqlite-vec-linux-x64/vec0.so'
    if os.path.exists(vec_ext):
        conn.enable_load_extension(True)
        conn.load_extension(vec_ext)
    
    cursor.execute('SELECT COUNT(*) FROM l1_vec')
    l1_vec_count = cursor.fetchone()[0]
except Exception as e:
    l1_vec_count = 0
    print(f'L1 向量表查询失败: {e}')

print(f'L1 记录: {l1_rec_count}')
print(f'L1 向量: {l1_vec_count}')

if l1_rec_count > 0:
    coverage = l1_vec_count / l1_rec_count * 100
    print(f'L1 覆盖率: {coverage:.1f}%')
    
    if coverage >= 99:
        print('✅ 覆盖率正常')
    elif coverage >= 90:
        print('⚠️ 覆盖率偏低')
    else:
        print('❌ 覆盖率异常，需要检查 ONNX 服务和 Pipeline')

conn.close()
EOF
```

#### 2.3 QA 向量覆盖率

```bash
# 检查 QA 对 vs QA 向量
python3 << 'EOF'
import sqlite3
import os

conn = sqlite3.connect('/root/.openclaw/memory-tdai/vectors.db')
cursor = conn.cursor()

# QA 对总数
cursor.execute('SELECT COUNT(*) FROM qa_pairs')
qa_count = cursor.fetchone()[0]

# 尝试获取 QA 向量数
try:
    vec_ext = '/root/.openclaw/extensions/memory-tdai/node_modules/sqlite-vec-linux-x64/vec0.so'
    if os.path.exists(vec_ext):
        conn.enable_load_extension(True)
        conn.load_extension(vec_ext)
    
    cursor.execute('SELECT COUNT(*) FROM qa_vec')
    qa_vec_count = cursor.fetchone()[0]
except Exception as e:
    qa_vec_count = 0
    print(f'QA 向量表查询失败: {e}')

print(f'QA 对: {qa_count}')
print(f'QA 向量: {qa_vec_count}')

if qa_count > 0:
    coverage = qa_vec_count / qa_count * 100
    print(f'QA 覆盖率: {coverage:.1f}%')
    
    if coverage >= 99:
        print('✅ 覆盖率正常')
    elif coverage >= 90:
        print('⚠️ 覆盖率偏低')
    else:
        print('❌ 覆盖率异常，需要检查 ONNX 服务')

conn.close()
EOF
```

---

### 3. 向量写入时间一致性测试

#### 3.1 L1 记录 vs L1 向量时间戳对比

```bash
# 检查 L1 记录和 L1 向量的时间戳是否一致
python3 << 'EOF'
import sqlite3
import os
from datetime import datetime

conn = sqlite3.connect('/root/.openclaw/memory-tdai/vectors.db')

# 加载扩展
vec_ext = '/root/.openclaw/extensions/memory-tdai/node_modules/sqlite-vec-linux-x64/vec0.so'
if os.path.exists(vec_ext):
    conn.enable_load_extension(True)
    conn.load_extension(vec_ext)

cursor = conn.cursor()

# 获取最近 10 条 L1 记录
cursor.execute('''
    SELECT record_id, created_time, updated_time 
    FROM l1_records 
    ORDER BY rowid DESC LIMIT 10
''')
l1_records = cursor.fetchall()

print('L1 记录 vs L1 向量时间戳对比:')
print('-' * 80)

mismatches = 0
for record_id, created_time, updated_time in l1_records:
    # 查找对应的向量记录
    try:
        cursor.execute('SELECT updated_time FROM l1_vec WHERE record_id = ?', (record_id,))
        vec_row = cursor.fetchone()
        vec_time = vec_row[0] if vec_row else 'N/A'
        
        if vec_time != updated_time:
            mismatches += 1
            status = '❌ 不一致'
        else:
            status = '✅ 一致'
        
        print(f'{record_id[:30]}...')
        print(f'  记录时间: {updated_time}')
        print(f'  向量时间: {vec_time}')
        print(f'  {status}')
    except Exception as e:
        print(f'{record_id[:30]}... 向量查询失败: {e}')
        mismatches += 1

print('-' * 80)
if mismatches == 0:
    print('✅ 所有记录时间戳一致')
else:
    print(f'❌ 发现 {mismatches} 条时间戳不一致')

conn.close()
EOF
```

#### 3.2 QA 记录 vs QA 向量时间戳对比

```bash
# 检查 QA 记录和 QA 向量的时间戳是否一致
python3 << 'EOF'
import sqlite3
import os

conn = sqlite3.connect('/root/.openclaw/memory-tdai/vectors.db')

# 加载扩展
vec_ext = '/root/.openclaw/extensions/memory-tdai/node_modules/sqlite-vec-linux-x64/vec0.so'
if os.path.exists(vec_ext):
    conn.enable_load_extension(True)
    conn.load_extension(vec_ext)

cursor = conn.cursor()

# 获取最近 10 条 QA 记录
cursor.execute('''
    SELECT qa_id, created_at 
    FROM qa_pairs 
    ORDER BY rowid DESC LIMIT 10
''')
qa_records = cursor.fetchall()

print('QA 记录 vs QA 向量时间戳对比:')
print('-' * 80)

mismatches = 0
for qa_id, created_at in qa_records:
    try:
        cursor.execute('SELECT created_at FROM qa_vec WHERE qa_id = ?', (qa_id,))
        vec_row = cursor.fetchone()
        vec_time = vec_row[0] if vec_row else 'N/A'
        
        if vec_time != created_at:
            mismatches += 1
            status = '❌ 不一致'
        else:
            status = '✅ 一致'
        
        print(f'{qa_id[:40]}...')
        print(f'  记录时间: {created_at}')
        print(f'  向量时间: {vec_time}')
        print(f'  {status}')
    except Exception as e:
        print(f'{qa_id[:40]}... 向量查询失败: {e}')
        mismatches += 1

print('-' * 80)
if mismatches == 0:
    print('✅ 所有 QA 记录时间戳一致')
else:
    print(f'❌ 发现 {mismatches} 条时间戳不一致')

conn.close()
EOF
```

---

### 4. ONNX Embedding 服务测试

#### 4.0 ONNX 服务状态检查

```bash
# 检查 ONNX 服务进程
echo "=== ONNX 服务进程 ==="
ps aux | grep onnx_server | grep -v grep

# 检查 ONNX 服务端口
echo ""
echo "=== ONNX 服务端口 ==="
netstat -tlnp 2>/dev/null | grep 8000 || ss -tlnp 2>/dev/null | grep 8000 || echo "端口 8000 未监听"

# 检查 ONNX 服务响应
echo ""
echo "=== ONNX 服务健康检查 ==="
curl -s http://localhost:8000/health 2>/dev/null || echo "ONNX 服务未响应"
```

**判定标准**：
- 进程存在 ✅
- 端口监听 ✅
- health 接口响应 ✅

#### 4.1 单条 Embedding 测试

```bash
python3 << 'EOF'
import requests

url = 'http://localhost:8000/v1/embeddings'
data = {
    'input': '测试文本',
    'model': 'bge-small-zh-v1.5'
}

try:
    response = requests.post(url, json=data, timeout=10)
    result = response.json()
    if 'data' in result and len(result['data']) > 0:
        dim = len(result['data'][0]['embedding'])
        print(f'✅ Embedding 正常，维度: {dim}')
        
        # 验证维度是否正确（bge-small-zh-v1.5 应为 512）
        if dim == 512:
            print('✅ 维度正确 (512)')
        else:
            print(f'⚠️ 维度异常，预期 512，实际 {dim}')
    else:
        print('❌ Embedding 响应异常')
        print(result)
except Exception as e:
    print(f'❌ Embedding 服务异常: {e}')
EOF
```

#### 4.2 批量 Embedding 测试（关键！）

**这是今天发现的 ONNX 批量处理 BUG 测试点！**

```bash
python3 << 'EOF'
import requests

url = 'http://localhost:8000/v1/embeddings'

# 测试不同批量大小的正确性
test_cases = [
    ['测试1'],
    ['测试1', '测试2'],
    ['测试1', '测试2', '测试3', '测试4', '测试5'],
    ['文本' + str(i) for i in range(10)],  # 10 条
]

all_pass = True
for inputs in test_cases:
    data = {
        'input': inputs,
        'model': 'bge-small-zh-v1.5'
    }
    
    try:
        response = requests.post(url, json=data, timeout=10)
        result = response.json()
        
        if 'data' in result:
            count = len(result['data'])
            expected = len(inputs)
            if count == expected:
                print(f'✅ 批量 {expected} 条：返回 {count} 条')
            else:
                print(f'❌ 批量 {expected} 条：返回 {count} 条（BUG！）')
                all_pass = False
        else:
            print(f'❌ 批量 {len(inputs)} 条：响应异常')
            all_pass = False
    except Exception as e:
        print(f'❌ 批量 {len(inputs)} 条：异常 {e}')
        all_pass = False

if all_pass:
    print('\n✅ ONNX 批量处理正常')
else:
    print('\n❌ ONNX 批量处理存在 BUG，需要检查 onnx_server.py')
EOF
```

#### 4.3 ONNX 向量质量测试

```bash
python3 << 'EOF'
import requests
import numpy as np

url = 'http://localhost:8000/v1/embeddings'

# 测试相似文本的向量相似度
texts = [
    '今天天气很好',
    '今天天气不错',
    '机器学习是人工智能的一个分支',
    '深度学习是机器学习的一个子领域',
]

data = {
    'input': texts,
    'model': 'bge-small-zh-v1.5'
}

try:
    response = requests.post(url, json=data, timeout=10)
    result = response.json()
    
    if 'data' in result and len(result['data']) == 4:
        vectors = [np.array(d['embedding']) for d in result['data']]
        
        # 计算余弦相似度
        def cosine_sim(a, b):
            return np.dot(a, b) / (np.linalg.norm(a) * np.linalg.norm(b))
        
        # 相似文本应该有较高相似度
        sim1 = cosine_sim(vectors[0], vectors[1])
        sim2 = cosine_sim(vectors[2], vectors[3])
        # 不同主题应该有较低相似度
        sim3 = cosine_sim(vectors[0], vectors[2])
        
        print(f'相似文本 1 vs 2: {sim1:.4f}')
        print(f'相似文本 3 vs 4: {sim2:.4f}')
        print(f'不同文本 1 vs 3: {sim3:.4f}')
        
        if sim1 > 0.8 and sim2 > 0.8 and sim3 < 0.5:
            print('✅ 向量质量正常')
        else:
            print('⚠️ 向量质量可能存在问题')
    else:
        print('❌ 向量生成异常')
except Exception as e:
    print(f'❌ 测试异常: {e}')
EOF
```

#### 4.4 ONNX 服务性能测试

```bash
python3 << 'EOF'
import requests
import time

url = 'http://localhost:8000/v1/embeddings'

# 性能测试
test_sizes = [1, 5, 10, 20, 50]

print('ONNX 性能测试:')
for size in test_sizes:
    texts = ['测试文本' + str(i) for i in range(size)]
    data = {
        'input': texts,
        'model': 'bge-small-zh-v1.5'
    }
    
    start = time.time()
    try:
        response = requests.post(url, json=data, timeout=30)
        elapsed = time.time() - start
        
        result = response.json()
        if 'data' in result and len(result['data']) == size:
            print(f'  {size:3d} 条: {elapsed:.3f}s ({elapsed/size*1000:.1f}ms/条) ✅')
        else:
            print(f'  {size:3d} 条: {elapsed:.3f}s ❌ (返回数量错误)')
    except Exception as e:
        print(f'  {size:3d} 条: 超时/异常 ❌')
EOF
```

---

### 5. Pipeline Cursor 测试

#### 5.1 检查所有 Session 的 Cursor

```bash
python3 << 'EOF'
import json
from datetime import datetime

with open('/root/.openclaw/memory-tdai/.metadata/recall_checkpoint.json', 'r') as f:
    checkpoint = json.load(f)

runner_states = checkpoint.get('runner_states', {})

print('所有 Session 的 Cursor:')
print('-' * 80)
for session_key, state in runner_states.items():
    if 'last_l1_cursor' in state:
        cursor = state['last_l1_cursor']
        if cursor > 0:
            dt = datetime.fromtimestamp(cursor / 1000)
            print(f'{session_key[:60]}...')
            print(f'  cursor: {cursor}, 时间: {dt}')
        else:
            print(f'{session_key[:60]}...')
            print(f'  cursor: 0 (全量处理模式)')
EOF
```

#### 5.2 Cursor 一致性检查

```bash
# 检查 cursor 是否滞后于最新记录
python3 << 'EOF'
import json
import os
from datetime import datetime

# 读取 checkpoint
with open('/root/.openclaw/memory-tdai/.metadata/recall_checkpoint.json', 'r') as f:
    checkpoint = json.load(f)

# 读取最新 JSONL 记录时间
latest_ts = 0
records_dir = '/root/.openclaw/memory-tdai/records'
for f in os.listdir(records_dir):
    if f.endswith('.jsonl'):
        with open(os.path.join(records_dir, f), 'r') as file:
            for line in file:
                try:
                    data = json.loads(line)
                    ts_str = data.get('createdAt', '')
                    if ts_str:
                        dt = datetime.fromisoformat(ts_str.replace('Z', '+00:00'))
                        ts = int(dt.timestamp() * 1000)
                        if ts > latest_ts:
                            latest_ts = ts
                except:
                    pass

# 检查主 session 的 cursor
main_session = 'agent:main:ddingtalk:direct:132028256339857868'
cursor = checkpoint.get('runner_states', {}).get(main_session, {}).get('last_l1_cursor', 0)

print(f'最新记录时间: {datetime.fromtimestamp(latest_ts / 1000)}')
print(f'当前 cursor: {datetime.fromtimestamp(cursor / 1000) if cursor > 0 else "N/A"}')

if cursor == 0:
    print('状态: cursor = 0，将处理所有历史数据')
elif cursor < latest_ts - 60000:  # 1 分钟容差
    gap = (latest_ts - cursor) / 1000
    print(f'⚠️ Cursor 滞后 {gap:.0f} 秒')
else:
    print('✅ Cursor 正常')
EOF
```

---

### 6. 定时任务 SessionKey 测试

```bash
python3 << 'EOF'
import json
from collections import Counter

with open('/root/.openclaw/cron/jobs.json', 'r') as f:
    data = json.load(f)

session_keys = []
for job in data.get('jobs', []):
    sk = job.get('sessionKey', '')
    if sk:
        session_keys.append(sk)

duplicates = {k: v for k, v in Counter(session_keys).items() if v > 1}

print('SessionKey 配置:')
for job in data.get('jobs', []):
    name = job.get('name', '')
    sk = job.get('sessionKey', '')
    print(f'  {name}: {sk}')

print()
if duplicates:
    print(f'❌ 发现重复 SessionKey: {duplicates}')
    print('影响：可能导致消息累积和重复处理')
else:
    print('✅ 所有 SessionKey 均唯一')
EOF
```

---

### 7. L0 消息计数测试

```bash
python3 << 'EOF'
import os

l0_dir = '/root/.openclaw/memory-tdai/conversations'
total = 0
by_file = {}

for f in os.listdir(l0_dir):
    if f.endswith('.jsonl'):
        filepath = os.path.join(l0_dir, f)
        with open(filepath, 'r') as file:
            count = sum(1 for line in file if line.strip())
            by_file[f] = count
            total += count

print(f'L0 总消息数: {total}')
print('按文件分布:')
for f, c in sorted(by_file.items()):
    print(f'  {f}: {c} 条')
EOF
```

---

### 8. FTS5 全文检索测试

#### 8.1 L1 FTS 索引状态

```bash
python3 << 'EOF'
import sqlite3

conn = sqlite3.connect('/root/.openclaw/memory-tdai/vectors.db')
cursor = conn.cursor()

# 检查 FTS 表记录数
cursor.execute('SELECT COUNT(*) FROM l1_fts_content')
l1_fts_count = cursor.fetchone()[0]

cursor.execute('SELECT COUNT(*) FROM l1_records')
l1_rec_count = cursor.fetchone()[0]

print(f'L1 记录: {l1_rec_count}')
print(f'L1 FTS 索引: {l1_fts_count}')

if l1_fts_count == l1_rec_count:
    print('✅ L1 FTS 索引完整')
else:
    print(f'⚠️ L1 FTS 索引不完整，差距: {abs(l1_rec_count - l1_fts_count)}')

# 测试 FTS 搜索
cursor.execute("SELECT record_id FROM l1_fts WHERE l1_fts MATCH '测试' LIMIT 5")
results = cursor.fetchall()
print(f'\nFTS 搜索测试（关键词"测试"）: {len(results)} 条结果')

conn.close()
EOF
```

#### 8.2 L0 FTS 索引状态

```bash
python3 << 'EOF'
import sqlite3

conn = sqlite3.connect('/root/.openclaw/memory-tdai/vectors.db')
cursor = conn.cursor()

# 检查 FTS 表记录数
cursor.execute('SELECT COUNT(*) FROM l0_fts_content')
l0_fts_count = cursor.fetchone()[0]

cursor.execute('SELECT COUNT(*) FROM l0_conversations')
l0_msg_count = cursor.fetchone()[0]

print(f'L0 消息: {l0_msg_count}')
print(f'L0 FTS 索引: {l0_fts_count}')

if l0_fts_count == l0_msg_count:
    print('✅ L0 FTS 索引完整')
else:
    print(f'⚠️ L0 FTS 索引不完整，差距: {abs(l0_msg_count - l0_fts_count)}')

conn.close()
EOF
```

---

## 测试报告模板

测试完成后，输出以下格式的报告：

```
==========================================
       Memory-TDAI 系统测试报告
==========================================
测试时间: YYYY-MM-DD HH:MM:SS

### 1. 数据层测试
| 项目 | 结果 | 数值 | 状态 |
|------|------|------|------|
| JSONL vs SQLite 差距 | XX 条 | XX vs XX | ✅/⚠️/❌ |
| 时间戳异常 | XX 条 | - | ✅/❌ |
| 未写入记录 | XX 条 | - | ✅/❌ |

### 2. 向量覆盖率
| 项目 | 记录数 | 向量数 | 覆盖率 | 状态 |
|------|--------|--------|--------|------|
| L0 向量 | XX | XX | XX.X% | ✅/⚠️/❌ |
| L1 向量 | XX | XX | XX.X% | ✅/⚠️/❌ |
| QA 向量 | XX | XX | XX.X% | ✅/⚠️/❌ |

### 3. 向量写入时间一致性
| 项目 | 结果 | 状态 |
|------|------|------|
| L1 记录 vs 向量 | XX 条不一致 | ✅/❌ |
| QA 记录 vs 向量 | XX 条不一致 | ✅/❌ |

### 4. ONNX Embedding 服务
| 项目 | 结果 | 状态 |
|------|------|------|
| 服务状态 | 进程/端口/健康检查 | ✅/❌ |
| 单条 Embedding | 维度 XXX | ✅/❌ |
| 批量 Embedding | 1/2/5/10 条测试 | ✅/❌ |
| 向量质量 | 相似度测试 | ✅/⚠️/❌ |
| 性能 | XX ms/条 | ✅/⚠️/❌ |

### 5. Pipeline 状态
| 项目 | 结果 | 状态 |
|------|------|------|
| Session 数量 | XX 个 | - |
| Cursor 滞后 | XX 秒 | ✅/⚠️/❌ |

### 6. 系统配置
| 项目 | 结果 | 状态 |
|------|------|------|
| SessionKey 重复 | XX 个 | ✅/❌ |
| L0 消息总数 | XX 条 | - |

### 7. FTS 索引
| 项目 | 结果 | 状态 |
|------|------|------|
| L1 FTS 索引 | XX/XX | ✅/❌ |
| L0 FTS 索引 | XX/XX | ✅/❌ |

==========================================
总结: ✅ 全部通过 / ⚠️ 存在警告 / ❌ 存在失败
==========================================
```

---

## 常见问题修复指南

### 问题 1：向量覆盖率低

**症状**：QA 或 L1 向量覆盖率 < 99%

**修复**：
```bash
# 1. 检查 ONNX 服务状态
ps aux | grep onnx_server | grep -v grep

# 2. 如果服务未运行，启动服务
cd /root/.openclaw/memory-tdai
nohup python3 onnx_server.py > onnx_server.log 2>&1 &

# 3. 等待服务启动
sleep 3

# 4. 验证服务正常
curl -s http://localhost:8000/v1/embeddings -X POST -H "Content-Type: application/json" -d '{"input":"test","model":"bge-small-zh-v1.5"}'
```

### 问题 2：JSONL vs SQLite 差距大

**症状**：差距 > 5%

**修复**：
```bash
# 回退 cursor 到最早记录
python3 << 'EOF'
import json
with open('/root/.openclaw/memory-tdai/.metadata/recall_checkpoint.json', 'r') as f:
    checkpoint = json.load(f)

# 设置所有 session 的 cursor 为 0
for session_key in checkpoint.get('runner_states', {}).keys():
    checkpoint['runner_states'][session_key]['last_l1_cursor'] = 0

with open('/root/.openclaw/memory-tdai/.metadata/recall_checkpoint.json', 'w') as f:
    json.dump(checkpoint, f, indent=2)
print('✅ cursor 已回退')
EOF
```

### 问题 3：SessionKey 重复

**修复**：为每个定时任务设置独立的 sessionKey

```bash
# 检查当前配置
python3 -c "
import json
from collections import Counter
with open('/root/.openclaw/cron/jobs.json') as f:
    data = json.load(f)
sk = [j.get('sessionKey','') for j in data.get('jobs',[])]
print('重复的 sessionKey:', {k:v for k,v in Counter(sk).items() if v>1})
"
```

### 问题 4：批量 Embedding 异常（今天发现的 BUG！）

**症状**：请求 N 条，返回 1 条

**根因**：`onnx_server.py` 只处理批量请求的第一个元素

**修复**：检查 `onnx_server.py` 的 `generate_embeddings_batch()` 函数

```python
# 错误代码（只处理第一条）：
def generate_embeddings_batch(texts):
    embedding = session.run(None, {'input': tokenize(texts[0])})  # ❌ 只用了 texts[0]
    return [embedding]

# 正确代码（批量处理）：
def generate_embeddings_batch(texts):
    embeddings = []
    for text in texts:
        embedding = session.run(None, {'input': tokenize(text)})
        embeddings.append(embedding)
    return embeddings

# 或者使用真正的批量推理：
def generate_embeddings_batch(texts):
    batch_input = tokenize_batch(texts)  # 批量 tokenize
    embeddings = session.run(None, {'input': batch_input})
    return [e for e in embeddings]  # 返回每条记录的向量
```

**验证修复**：
```bash
# 修复后运行批量测试
python3 -c "
import requests
data = {'input': ['test1', 'test2', 'test3', 'test4', 'test5'], 'model': 'bge-small-zh-v1.5'}
r = requests.post('http://localhost:8000/v1/embeddings', json=data)
print(f'请求 5 条，返回 {len(r.json()[\"data\"])} 条')
"
```

### 问题 5：ONNX 服务无法启动

**症状**：ONNX 服务进程不存在，端口未监听

**诊断步骤**：
```bash
# 1. 检查日志
cat /root/.openclaw/memory-tdai/onnx_server.log

# 2. 检查模型文件
ls -la /root/.openclaw/memory-tdai/models/

# 3. 手动启动并查看错误
cd /root/.openclaw/memory-tdai
python3 onnx_server.py
```

**常见错误**：
- 模型文件缺失：下载 `bge-small-zh-v1.5` ONNX 模型
- 端口被占用：`kill $(lsof -t -i:8000)`
- 依赖缺失：`pip install onnxruntime`

### 问题 6：向量维度异常

**症状**：返回维度不是 512

**诊断**：
```bash
# 检查模型配置
python3 -c "
import onnx
model = onnx.load('/root/.openclaw/memory-tdai/models/bge-small-zh-v1.5.onnx')
print('模型输入:', model.graph.input)
print('模型输出:', model.graph.output)
"
```

### 问题 7：向量写入时间不一致

**症状**：l1_records 和 l1_vec 的时间戳不匹配

**修复**：
```bash
# 检查 Pipeline 是否正常触发
grep "l1_vec\|INSERT INTO l1_vec" /tmp/openclaw/openclaw-$(date +%Y-%m-%d).log

# 检查是否有写入失败
grep -i "error.*l1_vec\|fail.*vec" /tmp/openclaw/openclaw-$(date +%Y-%m-%d).log
```

### 问题 8：sqlite-vec 扩展加载失败

**症状**：`no such module: vec0`

**修复**：
```bash
# 检查扩展文件
ls -la /root/.openclaw/extensions/memory-tdai/node_modules/sqlite-vec-linux-x64/vec0.so

# 如果文件不存在，重新安装
cd /root/.openclaw/extensions/memory-tdai
npm install sqlite-vec-linux-x64
```

---

## 注意事项

1. **测试顺序**：按 1-8 顺序执行，确保基础数据正常后再测试 Pipeline
2. **Gateway 重启**：部分修复需要重启 Gateway 才能生效
3. **数据备份**：修改 checkpoint 前，建议先备份
4. **生产环境**：在生产环境测试前，先在测试环境验证
5. **sqlite-vec 扩展**：需要手动加载扩展才能查询向量表
6. **L0 向量**：l0_vec 写入可能已禁用（参考 auto-capture.ts）
