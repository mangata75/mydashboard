#!/bin/bash
# 获取 Harness Dashboard 访问 Token

# 基础配置
BASE_TOKEN="1c3d49c2c676d8fbc81c7a82c8f7f441129c4e92c55ff032"
SALT="harness-dashboard-2026"
PORT="51015"
PUBLIC_IP="124.223.47.157"

# 计算 Hash
ACCESS_HASH=$(echo -n "${BASE_TOKEN}${SALT}" | sha256sum | cut -d' ' -f1)

echo ""
echo "🦞 Harness Dashboard Token 信息"
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "固定访问 Token（长期有效）"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "Token:"
echo "  ${ACCESS_HASH}"
echo ""
echo "访问路径:"
echo "  http://${PUBLIC_IP}:${PORT}/${ACCESS_HASH}/"
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "动态 Session Token（24h 有效）"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "生成命令:"
echo "  session-token"
echo ""
echo "提示: 固定 Token 可长期使用，动态 Token 需每天更新"
echo ""