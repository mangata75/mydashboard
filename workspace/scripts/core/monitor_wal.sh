#!/bin/bash
# 监控 WAL 文件状态
# 如果发现 WAL 文件被删除但进程仍持有描述符，发送告警

PID=$(pgrep -f "openclaw-gateway" | head -1)
WAL_DELETED=$(ls -la /proc/$PID/fd/ 2>/dev/null | grep "wal.*deleted" | wc -l)

if [ "$WAL_DELETED" -gt 0 ]; then
    echo "🚨 WAL 文件被删除但进程仍持有描述符！"
    echo ""
    echo "进程 PID: $PID"
    ls -la /proc/$PID/fd/ 2>/dev/null | grep -E "wal|shm"
    exit 1
else
    echo "✅ WAL 状态正常"
    exit 0
fi
