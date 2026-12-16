#!/bin/bash
# 生成动态 Session Token（24h 有效）

PORT="51015"
PUBLIC_IP="124.223.47.157"

# 生成随机 token
SESSION_TOKEN=$(openssl rand -hex 32 | sha256sum | cut -d' ' -f1)

echo ""
echo "🦞 动态 Session Token（24h 有效）"
echo ""
echo "Session Token:"
echo "  ${SESSION_TOKEN}"
echo ""
echo "访问路径:"
echo "  http://${PUBLIC_IP}:${PORT}/${SESSION_TOKEN}/"
echo ""
echo "⚠️ 注意: 需要先使用固定 Token 登录后，Session Token 才有效"
echo ""

# 提示用户登录
echo "登录步骤:"
echo "  1. 先访问: dashboard-token"
echo "  2. 使用固定 Token 登录"
echo "  3. 然后可使用动态 Token"
echo ""