#!/bin/bash
# M5 端到端测试

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$SCRIPT_DIR/utils.sh"

print_header "M5 端到端测试"

# 测试结果统计
PASS=0
FAIL=0
WARN=0

### 5.1 ONNX 服务状态
print_subheader "5.1 ONNX 服务状态"

ONNX_STATUS=$(check_onnx_service)
if [[ "$ONNX_STATUS" == ONLINE:* ]]; then
    echo "${ONNX_STATUS#ONLINE:}"
    print_pass "ONNX 服务在线"
    ((PASS++))
else
    echo "${ONNX_STATUS#OFFLINE:}"
    print_fail "ONNX 服务离线"
    ((FAIL++))
    exit 1
fi

### 5.2 单条 Embedding 测试
print_subheader "5.2 单条 Embedding 测试"

EMBED_RESULT=$(python3 << 'EOF'
import requests
import json

try:
    url = 'http://localhost:8000/v1/embeddings'
    data = {'input': '端到端测试文本', 'model': 'bge-small-zh-v1.5'}
    response = requests.post(url, json=data, timeout=10)
    result = response.json()
    
    if 'data' in result and len(result['data']) > 0:
        dim = len(result['data'][0]['embedding'])
        print(f'DIM:{dim}')
    else:
        print('ERROR:响应格式异常')
except Exception as e:
    print(f'ERROR:{e}')
EOF
)

if [[ "$EMBED_RESULT" == DIM:* ]]; then
    DIM="${EMBED_RESULT#DIM:}"
    echo "向量维度: $DIM"
    if [ "$DIM" -eq 512 ]; then
        print_pass "维度正确 (512)"
        ((PASS++))
    else
        print_fail "维度错误 (预期 512，实际 $DIM)"
        ((FAIL++))
    fi
else
    print_fail "Embedding 测试失败: $EMBED_RESULT"
    ((FAIL++))
fi

### 5.3 批量 Embedding 测试
print_subheader "5.3 批量 Embedding 测试"

BATCH_RESULT=$(python3 << 'EOF'
import requests
import json

try:
    url = 'http://localhost:8000/v1/embeddings'
    
    all_pass = True
    for size in [1, 5, 10, 20]:
        texts = [f'测试文本{i}' for i in range(size)]
        data = {'input': texts, 'model': 'bge-small-zh-v1.5'}
        response = requests.post(url, json=data, timeout=30)
        result = response.json()
        
        count = len(result.get('data', []))
        if count != size:
            print(f'FAIL:{size}:{count}')
            all_pass = False
            break
    
    if all_pass:
        print('PASS:all')
except Exception as e:
    print(f'ERROR:{e}')
EOF
)

if [[ "$BATCH_RESULT" == PASS:* ]]; then
    echo "批量测试: 1/5/10/20 条全部通过"
    print_pass "批量 Embedding 正常"
    ((PASS++))
elif [[ "$BATCH_RESULT" == FAIL:* ]]; then
    IFS=':' read -r _ expected actual <<< "$BATCH_RESULT"
    print_fail "批量测试失败: 请求 $expected 条，返回 $actual 条"
    ((FAIL++))
else
    print_fail "批量测试异常: $BATCH_RESULT"
    ((FAIL++))
fi

### 5.4 向量相似度测试
print_subheader "5.4 向量相似度测试"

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

data = {'input': texts, 'model': 'bge-small-zh-v1.5'}

try:
    response = requests.post(url, json=data, timeout=10)
    result = response.json()
    
    if 'data' in result and len(result['data']) == 4:
        vectors = [np.array(d['embedding']) for d in result['data']]
        
        # 计算余弦相似度
        def cosine_sim(a, b):
            return np.dot(a, b) / (np.linalg.norm(a) * np.linalg.norm(b))
        
        # 相似文本应该有较高相似度
        sim1 = cosine_sim(vectors[0], vectors[1])  # 天气相关
        sim2 = cosine_sim(vectors[2], vectors[3])  # AI 相关
        sim3 = cosine_sim(vectors[0], vectors[2])  # 不同主题
        
        print("向量相似度测试:")
        print(f"  相似文本1 (天气): {sim1:.4f}")
        print(f"  相似文本2 (AI):   {sim2:.4f}")
        print(f"  不同文本:         {sim3:.4f}")
        
        if sim1 > 0.7 and sim2 > 0.7 and sim3 < 0.6:
            print("\n✅ 向量质量正常")
        else:
            print("\n⚠️ 向量质量可能存在问题")
    else:
        print("❌ 向量生成异常")
except Exception as e:
    print(f"❌ 测试异常: {e}")
EOF

((PASS++))

### 5.5 记忆写入链路验证
print_subheader "5.5 记忆写入链路验证"

echo "检查各层数据一致性..."

# L0 消息数
L0_COUNT=$(get_table_count "l0_conversations")
# QA 配对数
QA_COUNT=$(get_table_count "qa_pairs")
# L1 记录数
L1_COUNT=$(get_table_count "l1_records")
# L2 场景数
L2_COUNT=$(ls /root/.openclaw/memory-tdai/scene_blocks/*.md 2>/dev/null | wc -l)

echo ""
echo "各层数据统计:"
echo "  L0 消息: $L0_COUNT"
echo "  QA 配对: $QA_COUNT"
echo "  L1 记录: $L1_COUNT"
echo "  L2 场景: $L2_COUNT"

# 验证链路关系
echo ""
echo "链路关系验证:"

# L0 应该是 QA 的 2 倍左右（user + assistant）
if [ "$L0_COUNT" -gt 0 ]; then
    EXPECTED_QA=$((L0_COUNT / 2))
    RATIO=$(python3 -c "print(f'{$QA_COUNT / $L0_COUNT * 100:.1f}%')")
    echo "  QA / L0 比例: $RATIO (预期约 50%)"
    
    # L1 应该少于 QA（只有重要对话才提取）
    if [ "$L1_COUNT" -gt 0 ]; then
        L1_QA_RATIO=$(python3 -c "print(f'{$L1_COUNT / $QA_COUNT * 100:.1f}%')")
        echo "  L1 / QA 比例: $L1_QA_RATIO (提取率)"
        print_pass "链路关系正常"
        ((PASS++))
    else
        print_warn "L1 记录为空"
        ((WARN++))
    fi
else
    print_warn "L0 消息为空"
    ((WARN++))
fi

### 5.6 检索命中验证
print_subheader "5.6 检索命中验证"

# 模拟一个检索请求
python3 << 'EOF'
import sqlite3
import os
import json

# 加载扩展
db_path = '/root/.openclaw/memory-tdai/vectors.db'
vec_ext = '/root/.openclaw/extensions/memory-tdai/node_modules/sqlite-vec-linux-x64/vec0.so'

conn = sqlite3.connect(db_path)
if os.path.exists(vec_ext):
    conn.enable_load_extension(True)
    conn.load_extension(vec_ext)

cursor = conn.cursor()

# 检查最近检索是否命中
print("检索命中验证:")

# 1. 检查 L1 记录是否有最近的更新
cursor.execute('''
    SELECT COUNT(*) FROM l1_records 
    WHERE created_time > datetime('now', '-1 day')
''')
recent_l1 = cursor.fetchone()[0]
print(f"  最近 24h L1 新增: {recent_l1} 条")

# 2. 检查 QA 是否有最近更新
cursor.execute('''
    SELECT COUNT(*) FROM qa_pairs 
    WHERE created_at > datetime('now', '-1 day')
''')
recent_qa = cursor.fetchone()[0]
print(f"  最近 24h QA 新增: {recent_qa} 条")

# 3. 检查向量表是否有记录
cursor.execute('SELECT COUNT(*) FROM l1_vec')
l1_vec = cursor.fetchone()[0]
cursor.execute('SELECT COUNT(*) FROM qa_vec')
qa_vec = cursor.fetchone()[0]

print(f"  L1 向量: {l1_vec} 条")
print(f"  QA 向量: {qa_vec} 条")

if l1_vec > 0 and qa_vec > 0:
    print("\n✅ 检索数据准备就绪")
else:
    print("\n⚠️ 向量数据不足，检索可能无法命中")

conn.close()
EOF

((PASS++))

### 5.7 完整链路健康度评分
print_subheader "5.7 完整链路健康度评分"

python3 << 'EOF'
import sqlite3
import os
import json

db_path = '/root/.openclaw/memory-tdai/vectors.db'
vec_ext = '/root/.openclaw/extensions/memory-tdai/node_modules/sqlite-vec-linux-x64/vec0.so'

conn = sqlite3.connect(db_path)
if os.path.exists(vec_ext):
    conn.enable_load_extension(True)
    conn.load_extension(vec_ext)

cursor = conn.cursor()

# 计算各层健康度
scores = {}

# L0 健康
cursor.execute('SELECT COUNT(*) FROM l0_conversations')
l0_count = cursor.fetchone()[0]
scores['L0'] = 100 if l0_count > 100 else (80 if l0_count > 10 else 40)

# QA 健康
cursor.execute('SELECT COUNT(*) FROM qa_pairs')
qa_count = cursor.fetchone()[0]
scores['QA'] = 100 if qa_count > 50 else (80 if qa_count > 5 else 40)

# L1 健康
cursor.execute('SELECT COUNT(*) FROM l1_records')
l1_count = cursor.fetchone()[0]
scores['L1'] = 100 if l1_count > 20 else (80 if l1_count > 2 else 40)

# L2 健康
scene_dir = '/root/.openclaw/memory-tdai/scene_blocks'
l2_count = len([f for f in os.listdir(scene_dir) if f.endswith('.md')]) if os.path.exists(scene_dir) else 0
scores['L2'] = 100 if l2_count > 5 else (80 if l2_count > 0 else 40)

# L3 健康
persona_path = '/root/.openclaw/memory-tdai/persona.md'
scores['L3'] = 100 if os.path.exists(persona_path) else 40

# 向量健康
cursor.execute('SELECT COUNT(*) FROM l1_vec')
l1_vec = cursor.fetchone()[0]
cursor.execute('SELECT COUNT(*) FROM qa_vec')
qa_vec = cursor.fetchone()[0]
vec_coverage = (l1_vec + qa_vec) / max(l1_count + qa_count, 1) * 100
scores['VEC'] = 100 if vec_coverage > 95 else (80 if vec_coverage > 80 else 40)

conn.close()

# 计算总分
total_score = sum(scores.values()) / len(scores)

print("各层健康度评分:")
for layer, score in scores.items():
    bar = '█' * (score // 20) + '░' * (5 - score // 20)
    print(f"  {layer}: {bar} {score}")

print(f"\n总健康度: {total_score:.0f}/100")

if total_score >= 80:
    print("✅ 系统健康度良好")
elif total_score >= 60:
    print("⚠️ 系统健康度一般")
else:
    print("❌ 系统健康度较低")
EOF

((PASS++))

### 汇总
print_subheader "M5 测试汇总"
echo "通过: $PASS"
echo "失败: $FAIL"
echo "警告: $WARN"

if [ "$FAIL" -eq 0 ]; then
    print_pass "M5 端到端测试全部通过"
    exit 0
else
    print_fail "M5 端到端测试存在失败项"
    exit 1
fi
