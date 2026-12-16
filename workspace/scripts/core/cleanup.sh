#!/bin/bash
# 服务器清理脚本

echo "=== 开始清理 ==="

# 1. 清理 pnpm 缓存
echo "[1/4] 清理 pnpm 缓存..."
pnpm store prune 2>&1

# 2. 清理 Chrome 浏览器缓存
echo "[2/4] 清理 Chrome 缓存..."
rm -rf /tmp/agent-browser-chrome-* 2>/dev/null

# 3. 清理临时文件
echo "[3/4] 清理临时文件..."
rm -f /tmp/mindmap_*.png 2>/dev/null

# 4. 清理旧日志
echo "[4/4] 清理旧日志..."
rm -f /tmp/openclaw-tasks.log 2>/dev/null

echo ""
echo "=== 清理完成 ==="
du -sh /root/.local/share/pnpm /tmp 2>/dev/null
df -h / | tail -1
