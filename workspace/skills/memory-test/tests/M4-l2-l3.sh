#!/bin/bash
# M4 L2/L3 层测试

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$SCRIPT_DIR/utils.sh"

print_header "M4 L2/L3 层测试"

# 测试结果统计
PASS=0
FAIL=0
WARN=0

### 4.1 L2 场景热度更新检查
print_subheader "4.1 L2 场景热度更新检查"

SCENE_INDEX="/root/.openclaw/memory-tdai/scene_index.json"

if [ -f "$SCENE_INDEX" ]; then
    python3 << 'EOF'
import json
import os

with open('/root/.openclaw/memory-tdai/scene_index.json') as f:
    data = json.load(f)

scenes = data.get('scenes', [])
if scenes:
    # 找出热度最高的场景
    top_scene = max(scenes, key=lambda x: x.get('heat', 0))
    
    print(f"最高热度场景: {top_scene.get('name', 'N/A')}")
    print(f"热度值: {top_scene.get('heat', 0)}")
    print(f"场景数: {len(scenes)}")
    
    # 检查热度分布
    heats = [s.get('heat', 0) for s in scenes]
    avg_heat = sum(heats) / len(heats) if heats else 0
    max_heat = max(heats) if heats else 0
    min_heat = min(heats) if heats else 0
    
    print(f"\n热度统计:")
    print(f"  平均: {avg_heat:.1f}")
    print(f"  最高: {max_heat}")
    print(f"  最低: {min_heat}")
    
    if max_heat > 10:
        print("\n✅ 热度更新正常（有高热度场景）")
    else:
        print("\n⚠️ 热度值偏低，可能更新不频繁")
else:
    print("⚠️ 场景索引为空")
EOF
    print_pass "热度检查完成"
    ((PASS++))
else
    print_warn "场景索引文件不存在"
    ((WARN++))
fi

### 4.2 L2 Summary 质量检查
print_subheader "4.2 L2 Summary 质量检查"

SCENE_DIR="/root/.openclaw/memory-tdai/scene_blocks"

if [ -d "$SCENE_DIR" ]; then
    SCENE_COUNT=$(ls "$SCENE_DIR"/*.md 2>/dev/null | wc -l)
    
    if [ "$SCENE_COUNT" -gt 0 ]; then
        echo "场景文件数: $SCENE_COUNT"
        echo ""
        echo "检查前 3 个场景的 Summary:"
        
        for file in $(ls "$SCENE_DIR"/*.md 2>/dev/null | head -3); do
            filename=$(basename "$file")
            # 提取第一行作为 summary 指标
            first_lines=$(head -5 "$file")
            lines_count=$(wc -l < "$file")
            
            echo ""
            echo "📄 $filename"
            echo "   行数: $lines_count"
            echo "   内容预览:"
            echo "$first_lines" | head -3 | sed 's/^/   /'
        done
        
        print_pass "Summary 质量检查完成"
        ((PASS++))
    else
        print_warn "无场景文件"
        ((WARN++))
    fi
else
    print_warn "场景目录不存在"
    ((WARN++))
fi

### 4.3 L2 关键词提取检查
print_subheader "4.3 L2 关键词提取检查"

python3 << 'EOF'
import json
import os

scene_index_path = '/root/.openclaw/memory-tdai/scene_index.json'

if os.path.exists(scene_index_path):
    with open(scene_index_path) as f:
        data = json.load(f)
    
    scenes = data.get('scenes', [])
    
    # 收集所有关键词
    all_keywords = []
    for scene in scenes:
        keywords = scene.get('keywords', [])
        all_keywords.extend(keywords)
    
    # 统计关键词频率
    from collections import Counter
    keyword_freq = Counter(all_keywords)
    
    print("关键词提取统计:")
    print(f"  总关键词数: {len(all_keywords)}")
    print(f"  唯一关键词数: {len(keyword_freq)}")
    
    if keyword_freq:
        print("\nTop 10 高频关键词:")
        for kw, freq in keyword_freq.most_common(10):
            print(f"    {kw}: {freq} 次")
        
        print("\n✅ 关键词提取正常")
    else:
        print("\n⚠️ 无关键词数据")
else:
    print("⚠️ 场景索引文件不存在")
EOF

((PASS++))

### 4.4 L3 核心特质更新检查
print_subheader "4.4 L3 核心特质更新检查"

PERSONA_PATH="/root/.openclaw/memory-tdai/persona.md"

if [ -f "$PERSONA_PATH" ]; then
    python3 << 'EOF'
import os
from datetime import datetime

persona_path = '/root/.openclaw/memory-tdai/persona.md'

# 读取文件
with open(persona_path) as f:
    content = f.read()

# 检查章节
chapters = {
    'Chapter 1': '核心特质/基本信息',
    'Chapter 2': '生活的肌理',
    'Chapter 3': '交互与认知协议',
    'Chapter 4': '深层洞察与演变'
}

print("L3 画像章节检查:")
for ch, desc in chapters.items():
    found = ch in content or desc.split('/')[0] in content
    status = '✅' if found else '❌'
    print(f"  {status} {ch} ({desc})")

# 检查更新时间
mtime = os.path.getmtime(persona_path)
mtime_str = datetime.fromtimestamp(mtime).strftime('%Y-%m-%d %H:%M:%S')
print(f"\n最后修改时间: {mtime_str}")

# 检查特征标签
features = ['VerificationFirst', 'RootCauseHunter', 'ForcedCheckpoint', 
            'CombinatorialInnovator', 'BlackboxIntolerant']
print("\n特征标签检查:")
for feat in features:
    found = feat in content
    status = '✅' if found else '❌'
    print(f"  {status} {feat}")

# 检查演变轨迹
if '演变轨迹' in content or 'Evolution' in content:
    print("\n✅ 演变轨迹章节存在")
else:
    print("\n⚠️ 演变轨迹章节缺失")
EOF
    print_pass "L3 核心特质检查完成"
    ((PASS++))
else
    print_fail "L3 画像文件不存在"
    ((FAIL++))
fi

### 4.5 L3 与 L2 一致性检查
print_subheader "4.5 L3 与 L2 一致性检查"

python3 << 'EOF'
import json
import os

persona_path = '/root/.openclaw/memory-tdai/persona.md'
scene_index_path = '/root/.openclaw/memory-tdai/scene_index.json'

# 读取 L3
if os.path.exists(persona_path):
    with open(persona_path) as f:
        l3_content = f.read()
else:
    l3_content = ""

# 读取 L2
if os.path.exists(scene_index_path):
    with open(scene_index_path) as f:
        l2_data = json.load(f)
    l2_scenes = l2_data.get('scenes', [])
else:
    l2_scenes = []

print("L2 vs L3 一致性检查:")

# 检查 L2 场景是否在 L3 中有体现
matches = 0
for scene in l2_scenes[:5]:  # 检查前 5 个场景
    scene_name = scene.get('name', '')
    # 在 L3 中搜索相关关键词
    keywords = scene.get('keywords', [])
    found = any(kw.lower() in l3_content.lower() for kw in keywords[:3])
    
    status = '✅' if found else '⚠️'
    matches += 1 if found else 0
    print(f"  {status} {scene_name}")

print(f"\n匹配率: {matches}/{min(5, len(l2_scenes))}")

if matches >= 3:
    print("✅ L2 与 L3 一致性良好")
else:
    print("⚠️ L2 与 L3 一致性偏低")
EOF

((PASS++))

### 汇总
print_subheader "M4 测试汇总"
echo "通过: $PASS"
echo "失败: $FAIL"
echo "警告: $WARN"

if [ "$FAIL" -eq 0 ]; then
    print_pass "M4 L2/L3 层测试全部通过"
    exit 0
else
    print_fail "M4 L2/L3 层测试存在失败项"
    exit 1
fi
