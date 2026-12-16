#!/bin/bash
# 获取动态 Session Token

PORT="51015"
PUBLIC_IP="124.223.47.157"

# 基础配置
BASE_TOKEN="1c3d49c2c676d8fbc81c7a82c8f7f441129c4e92c55ff032"
SALT="harness-dashboard-2026"
ACCESS_HASH=$(echo -n "${BASE_TOKEN}${SALT}" | sha256sum | cut -d' ' -f1)

echo ""
echo "🦞 正在生成动态 Session Token..."

# 调用 API 生成 session token
RESPONSE=$(curl -s -X POST "http://127.0.0.1:${PORT}/api/auth/generate" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer ${ACCESS_HASH}")

SESSION_TOKEN=$(echo "$RESPONSE" | jq -r '.sessionToken // empty' 2>/dev/null)

if [ -n "$SESSION_TOKEN" ]; then
  echo ""
  echo "✅ 动态 Session Token（24h 有效）"
  echo ""
  echo "Session Token:"
  echo "  ${SESSION_TOKEN}"
  echo ""
  echo "访问路径:"
  echo "  http://${PUBLIC_IP}:${PORT}/${SESSION_TOKEN}/"
  echo ""
  echo "有效期: 24 小时"
  echo ""
else
  echo ""
  echo "❌ 生成失败"
  echo ""
  echo "响应: $RESPONSE"
  echo ""
  echo "请确保 Dashboard 服务正在运行"
  echo "启动命令: cd /root/projects/harness-dashboard && node server.mjs"
  echo ""
fi