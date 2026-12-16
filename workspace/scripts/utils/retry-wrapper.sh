#!/bin/bash
# 任务包装器 - 带重试机制 + 任务状态追踪 + 防重复执行

export PATH="/root/.nvm/versions/node/v22.22.2/bin:/root/.local/share/pnpm:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
export IMA_OPENAPI_CLIENTID="34e21f3bd32e5c4e8576e2b4062c27dd"
export IMA_OPENAPI_APIKEY="4s4RHRfsvh6iB/Lu9hanvCdhJ/T39DeeAMJ8FE51+OdO7vjQk6PuNWj5fo+RVLTLkVJl5tM4FQ=="

SCRIPT_DIR="/root/.openclaw/workspace/scripts"
TASK_TRACKER="$SCRIPT_DIR/task_tracker/integration.py"
source $SCRIPT_DIR/retry-lib.sh

if [ $# -lt 2 ]; then
    echo "用法: $0 <任务名称> <命令>"
    exit 1
fi

task_name="$1"
shift
command=()
for arg in "$@"; do
    command+=("$arg")
done

# 🔒 防重复执行检查 - 同一天的同一个任务不重复执行
TODAY=$(date +%Y-%m-%d)
LOCK_DIR="/tmp/openclaw-locks"
# 规范化锁文件名：去除空格
SAFE_TASK_NAME=$(echo "$task_name" | tr ' ' '-')
LOCK_FILE="$LOCK_DIR/${SAFE_TASK_NAME}-${TODAY}.lock"
mkdir -p "$LOCK_DIR"

if [ -f "$LOCK_FILE" ]; then
    echo "⏭️ 任务 '$task_name' 今天已执行过，跳过"
    exit 0
fi

echo "=== 执行任务: $task_name ==="
echo "命令: ${command[@]}"
echo ""

# 创建任务并开始追踪
TASK_OUTPUT=$(python3 $TASK_TRACKER start "$task_name" "执行任务: $task_name" 2>&1)
TASK_ID=$(echo "$TASK_OUTPUT" | grep "TASK_ID=" | cut -d= -f2)

echo "📋 任务ID: $TASK_ID"

# 执行任务
retry_execute "${command[@]}" "$task_name"
exit_code=$?

# 🔒 无论成功失败，都创建锁文件（防止重复执行）
touch "$LOCK_FILE"

if [ $exit_code -eq 0 ]; then
    # 任务成功
    python3 $TASK_TRACKER complete "$TASK_ID" "任务成功完成"
    echo "✅ 任务完成: $task_name"
else
    # 任务失败
    ERROR_MSG="任务执行失败，退出码: $exit_code"
    python3 $TASK_TRACKER fail "$TASK_ID" "$ERROR_MSG" "CommandFailed"
    echo "❌ 任务失败: $task_name"
    
    # 检查是否可以重试
    python3 -c "
import sys
sys.path.insert(0, '$SCRIPT_DIR/task_tracker')
from api import get_api
api = get_api()
task = api.get_task('$TASK_ID')
if task and task.can_retry():
    print('💡 可以重试，运行: $0 $task_name ${command[@]}')
"
fi

exit $exit_code
# ============ 记忆捕获集成 ============
# 在定时任务执行后触发记忆捕获
MEMORY_TRIGGER="/root/.openclaw/workspace/memory_automation/openclaw_integration.py"
if [ -f "$MEMORY_TRIGGER" ]; then
    # 记录任务执行相关信息到记忆系统
    python3 -c "
import sys
sys.path.insert(0, '/root/.openclaw/workspace')
from memory_automation.auto_trigger import get_hook, init_auto_trigger
try:
    hook = get_hook()
    if hook.auto.session is None or hook.auto.session.status != 'active':
        init_auto_trigger()
    # 添加任务相关信息
    hook.on_user_message('定时任务: $task_name 执行完成')
except:
    pass
" 2>/dev/null
fi
