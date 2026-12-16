#!/bin/bash
# Memory-TDAI 测试工具函数

# 颜色输出
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

# 数据库路径
DB_PATH="/root/.openclaw/memory-tdai/vectors.db"
VEC_EXT="/root/.openclaw/extensions/memory-tdai/node_modules/sqlite-vec-linux-x64/vec0.so"

# 打印测试标题
print_header() {
    echo ""
    echo "=========================================="
    echo " $1"
    echo "=========================================="
}

# 打印子标题
print_subheader() {
    echo ""
    echo "### $1"
}

# 打印成功
print_pass() {
    echo -e "${GREEN}✅ $1${NC}"
}

# 打印失败
print_fail() {
    echo -e "${RED}❌ $1${NC}"
}

# 打印警告
print_warn() {
    echo -e "${YELLOW}⚠️ $1${NC}"
}

# 加载 sqlite-vec 扩展
load_vec_extension() {
    python3 << EOF
import sqlite3
import os

conn = sqlite3.connect('$DB_PATH')
vec_ext = '$VEC_EXT'
if os.path.exists(vec_ext):
    try:
        conn.enable_load_extension(True)
        conn.load_extension(vec_ext)
        print('EXT_LOADED')
    except Exception as e:
        print(f'EXT_FAILED: {e}')
else:
    print('EXT_NOT_FOUND')
conn.close()
EOF
}

# 检查 ONNX 服务状态
check_onnx_service() {
    local status=""
    
    # 检查进程
    if ps aux | grep -v grep | grep onnx_server > /dev/null; then
        status="进程运行中"
    else
        status="进程未运行"
        echo "OFFLINE:$status"
        return
    fi
    
    # 检查端口
    if netstat -tlnp 2>/dev/null | grep 8000 > /dev/null || ss -tlnp 2>/dev/null | grep 8000 > /dev/null; then
        status="$status, 端口监听"
    else
        status="$status, 端口未监听"
        echo "OFFLINE:$status"
        return
    fi
    
    # 健康检查
    local health=$(curl -s http://localhost:8000/health 2>/dev/null)
    if [ -n "$health" ]; then
        status="$status, 健康检查通过"
        echo "ONLINE:$status"
    else
        status="$status, 健康检查失败"
        echo "OFFLINE:$status"
    fi
}

# 计算 RRF 分数
calc_rrf_score() {
    # 参数: rank1 rank2 [k=60]
    local rank1=$1
    local rank2=$2
    local k=${3:-60}
    
    python3 << EOF
k = $k
rank1 = $rank1 if $rank1 > 0 else None
rank2 = $rank2 if $rank2 > 0 else None

score = 0
if rank1 is not None:
    score += 1 / (k + rank1)
if rank2 is not None:
    score += 1 / (k + rank2)
    
print(f'{score:.6f}')
EOF
}

# 计算时间衰减
calc_time_decay() {
    # 参数: original_score days lambda
    local score=$1
    local days=$2
    local lambda=$3
    
    python3 << EOF
import math
original_score = $score
days = $days
lambda_val = $lambda

decayed_score = original_score * math.exp(-lambda_val * days)
print(f'{decayed_score:.6f}')
EOF
}

# 检查表是否存在
table_exists() {
    local table=$1
    python3 << EOF
import sqlite3
conn = sqlite3.connect('$DB_PATH')
cursor = conn.cursor()
cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='$table'")
result = cursor.fetchone()
print('YES' if result else 'NO')
conn.close()
EOF
}

# 获取表记录数
get_table_count() {
    local table=$1
    python3 << EOF
import sqlite3
import os

conn = sqlite3.connect('$DB_PATH')

# 特殊表需要加载扩展
if '$table' in ['l0_vec', 'l1_vec', 'qa_vec']:
    vec_ext = '$VEC_EXT'
    if os.path.exists(vec_ext):
        conn.enable_load_extension(True)
        conn.load_extension(vec_ext)

cursor = conn.cursor()
try:
    cursor.execute('SELECT COUNT(*) FROM $table')
    print(cursor.fetchone()[0])
except Exception as e:
    print(f'ERROR: {e}')
conn.close()
EOF
}
