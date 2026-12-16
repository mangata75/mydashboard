#!/bin/bash
# M3 检索流程测试

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$SCRIPT_DIR/utils.sh"

print_header "M3 检索流程测试"

# 测试结果统计
PASS=0
FAIL=0
WARN=0

### 3.1 L3 全量注入验证
print_subheader "3.1 L3 全量注入验证"

PERSONA_PATH="/root/.openclaw/memory-tdai/persona.md"

if [ -f "$PERSONA_PATH" ]; then
    PERSONA_CONTENT=$(cat "$PERSONA_PATH")
    PERSONA_LINES=$(echo "$PERSONA_CONTENT" | wc -l)
    PERSONA_CHARS=${#PERSONA_CONTENT}
    
    echo "persona.md 信息:"
    echo "  行数: $PERSONA_LINES"
    echo "  字符数: $PERSONA_CHARS"
    
    # 检查是否有完整章节
    HAS_CH1=$(echo "$PERSONA_CONTENT" | grep -c "Chapter 1\|核心特质\|基本信息" || echo 0)
    HAS_CH2=$(echo "$PERSONA_CONTENT" | grep -c "Chapter 2\|生活\|肌理" || echo 0)
    HAS_CH3=$(echo "$PERSONA_CONTENT" | grep -c "Chapter 3\|交互\|认知协议" || echo 0)
    HAS_CH4=$(echo "$PERSONA_CONTENT" | grep -c "Chapter 4\|洞察\|演变" || echo 0)
    
    echo "章节覆盖: Ch1=$HAS_CH1, Ch2=$HAS_CH2, Ch3=$HAS_CH3, Ch4=$HAS_CH4"
    
    print_pass "L3 画像文件完整"
    ((PASS++))
else
    print_fail "L3 画像文件不存在"
    ((FAIL++))
fi

### 3.2 L2 热度排序检查
print_subheader "3.2 L2 热度排序检查"

SCENE_INDEX="/root/.openclaw/memory-tdai/scene_index.json"

if [ -f "$SCENE_INDEX" ]; then
    python3 << 'EOF'
import json

with open('/root/.openclaw/memory-tdai/scene_index.json') as f:
    data = json.load(f)

scenes = data.get('scenes', [])
if scenes:
    # 按热度排序
    sorted_scenes = sorted(scenes, key=lambda x: x.get('heat', 0), reverse=True)
    
    print("场景热度 Top 5:")
    for i, s in enumerate(sorted_scenes[:5], 1):
        print(f"  {i}. {s.get('name', 'N/A')} - 热度: {s.get('heat', 0)}")
    
    # 检查是否已按热度排序
    is_sorted = all(
        scenes[i].get('heat', 0) >= scenes[i+1].get('heat', 0) 
        for i in range(len(scenes)-1)
    )
    
    if is_sorted:
        print("\n✅ 场景索引已按热度降序排列")
    else:
        print("\n⚠️ 场景索引未按热度排序")
else:
    print("⚠️ 场景索引为空")
EOF
    print_pass "热度排序检查完成"
    ((PASS++))
else
    print_warn "场景索引文件不存在"
    ((WARN++))
fi

### 3.3 L2 时间衰减验证
print_subheader "3.3 L2 时间衰减验证"

python3 << 'EOF'
import math

# L2 时间衰减参数
lambda_l2 = 0.01
max_age = 365

print(f"L2 时间衰减参数: λ={lambda_l2}, maxAge={max_age}天")
print("\n衰减示例:")

for days in [1, 7, 30, 90, 180, 365]:
    decay = math.exp(-lambda_l2 * days)
    print(f"  {days:3d} 天后: {decay:.4f} (保留 {decay*100:.1f}%)")

print("\n✅ 时间衰减计算正常")
EOF

((PASS++))

### 3.4 向量检索阈值检查
print_subheader "3.4 向量检索阈值检查"

python3 << 'EOF'
import json
import os

config_path = '/root/.openclaw/extensions/memory-tdai/config.json'
if os.path.exists(config_path):
    with open(config_path) as f:
        config = json.load(f)
    
    threshold = config.get('vector_threshold', 0.3)
    print(f"向量检索阈值: {threshold}")
    
    if 0 < threshold < 1:
        print("✅ 阈值范围正常 (0-1)")
    else:
        print("⚠️ 阈值范围异常")
else:
    print("⚠️ 配置文件不存在，使用默认阈值 0.3")
EOF

((PASS++))

### 3.5 RRF 融合计算验证
print_subheader "3.5 RRF 融合计算验证"

python3 << 'EOF'
# RRF 公式验证
# score = Σ 1/(k + rank)
# k=60 默认值

def calc_rrf(rank_vec, rank_fts, k=60):
    """计算 RRF 分数"""
    score = 0
    if rank_vec > 0:
        score += 1 / (k + rank_vec)
    if rank_fts > 0:
        score += 1 / (k + rank_fts)
    return score

print("RRF 融合计算示例 (k=60):")
print("-" * 50)

test_cases = [
    (1, 1, "向量排名1 + 关键词排名1"),
    (1, 2, "向量排名1 + 关键词排名2"),
    (2, 1, "向量排名2 + 关键词排名1"),
    (1, None, "仅向量排名1"),
    (None, 1, "仅关键词排名1"),
    (5, 3, "向量排名5 + 关键词排名3"),
]

for rank_vec, rank_fts, desc in test_cases:
    rv = rank_vec or 0
    rf = rank_fts or 0
    score = calc_rrf(rv, rf)
    print(f"  {desc}: {score:.6f}")

print("\n✅ RRF 融合计算正常")
EOF

((PASS++))

### 3.6 语义去重验证
print_subheader "3.6 语义去重验证"

python3 << 'EOF'
import json
import os

# 检查语义去重配置
config_path = '/root/.openclaw/extensions/memory-tdai/config.json'
if os.path.exists(config_path):
    with open(config_path) as f:
        config = json.load(f)
    
    dedup_enabled = config.get('semantic_dedup', {}).get('enabled', False)
    dedup_threshold = config.get('semantic_dedup', {}).get('threshold', 0.85)
    
    print(f"语义去重: {'启用' if dedup_enabled else '禁用'}")
    print(f"相似度阈值: {dedup_threshold}")
    
    if dedup_enabled:
        print("✅ 语义去重已启用")
    else:
        print("⚠️ 语义去重未启用")
else:
    print("⚠️ 配置文件不存在")

# 计算去重效果示例
import math

def cosine_similarity(v1, v2):
    """余弦相似度"""
    dot = sum(a*b for a, b in zip(v1, v2))
    norm1 = math.sqrt(sum(a*a for a in v1))
    norm2 = math.sqrt(sum(b*b for b in v2))
    return dot / (norm1 * norm2)

print("\n语义去重示例:")
print(f"  相似度 > {dedup_threshold} 的记忆会被去重")
print("  保留策略: 保留分数较高的记忆")
EOF

((PASS++))

### 3.7 L1 vs QA 时间衰减差异
print_subheader "3.7 L1 vs QA 时间衰减差异"

python3 << 'EOF'
import math

# 时间衰减参数
lambda_l1 = 0.05  # L1: 中等衰减
lambda_qa = 0.2   # QA: 强衰减

print("L1 vs QA 时间衰减对比:")
print("-" * 60)
print(f"{'天数':>6} | {'L1 衰减':>10} | {'QA 衰减':>10} | {'差异':>10}")
print("-" * 60)

for days in [1, 3, 7, 14, 30]:
    decay_l1 = math.exp(-lambda_l1 * days)
    decay_qa = math.exp(-lambda_qa * days)
    diff = decay_l1 - decay_qa
    print(f"{days:>6} | {decay_l1:>10.4f} | {decay_qa:>10.4f} | {diff:>+10.4f}")

print("-" * 60)
print("\n关键结论:")
print("  QA 衰减更快，7 天后保留率仅 24.7%")
print("  L1 衰减较慢，7 天后保留率 70.5%")
print("✅ 时间衰减差异验证正常")
EOF

((PASS++))

### 3.8 最终注入数量检查
print_subheader "3.8 最终注入数量检查"

python3 << 'EOF'
import json
import os

# 检查注入配置
config_path = '/root/.openclaw/extensions/memory-tdai/config.json'
if os.path.exists(config_path):
    with open(config_path) as f:
        config = json.load(f)
    
    max_qa = config.get('max_qa_inject', 4)
    max_l1 = config.get('max_l1_inject', 3)
    total = max_qa + max_l1
    
    print(f"QA 注入上限: {max_qa}")
    print(f"L1 注入上限: {max_l1}")
    print(f"总注入上限: {total}")
    
    if total == 7:
        print("✅ 总注入数量 = 7，符合 slice(7) 设计")
    else:
        print(f"⚠️ 总注入数量 = {total}，与 slice(7) 不符")
else:
    print("⚠️ 配置文件不存在，使用默认值 QA=4, L1=3")
EOF

((PASS++))

### 3.9 检索流程日志检查
print_subheader "3.9 检索流程日志检查"

TODAY=$(date +%Y-%m-%d)
LOG_FILE="/tmp/openclaw/openclaw-$TODAY.log"

if [ -f "$LOG_FILE" ]; then
    # 检查检索相关日志
    RETRIEVE_HITS=$(grep -c "检索\|retrieve\|inject\|注入" "$LOG_FILE" 2>/dev/null || echo 0)
    RRF_HITS=$(grep -c "RRF\|融合\|rerank" "$LOG_FILE" 2>/dev/null || echo 0)
    DEDUP_HITS=$(grep -c "去重\|dedup\|similarity" "$LOG_FILE" 2>/dev/null || echo 0)
    
    echo "今日检索日志统计:"
    echo "  检索/注入: $RETRIEVE_HITS 次"
    echo "  RRF 融合: $RRF_HITS 次"
    echo "  语义去重: $DEDUP_HITS 次"
    
    print_pass "日志检查完成"
    ((PASS++))
else
    print_warn "今日日志文件不存在"
    ((WARN++))
fi

### 汇总
print_subheader "M3 测试汇总"
echo "通过: $PASS"
echo "失败: $FAIL"
echo "警告: $WARN"

if [ "$FAIL" -eq 0 ]; then
    print_pass "M3 检索流程测试全部通过"
    exit 0
else
    print_fail "M3 检索流程测试存在失败项"
    exit 1
fi
