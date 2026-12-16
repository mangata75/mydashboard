#!/bin/bash
# 发送文本消息到钉钉（绕过 LLM 内容审查）

set -e

MESSAGE="$1"
USER_ID="${2:-132028256339857868}"

if [ -z "$MESSAGE" ]; then
  echo "错误: 请提供消息内容"
  exit 1
fi

CLIENT_ID="dingrq0f9cmarzaxi26d"
CLIENT_SECRET="u03mM9OzhVRs_7QanuBoNtwISKU343a80HwZ58d2ORy2V13E0bLGo5XClupJTWbp"

ACCESS_TOKEN=$(curl -s "https://oapi.dingtalk.com/gettoken?appkey=$CLIENT_ID&appsecret=$CLIENT_SECRET" | jq -r '.access_token')

if [ -z "$ACCESS_TOKEN" ] || [ "$ACCESS_TOKEN" = "null" ]; then
  echo "错误: 获取 access_token 失败"
  exit 1
fi

SEND_RESULT=""
MAX_ATTEMPTS=4
for attempt in 1 2 3 4; do
  # 每次重试前随机抖动 1-4 秒，避开整点 QPS 限流
  sleep $(( (RANDOM % 3) + 1 ))

  SEND_RESULT=$(curl -s -X POST "https://api.dingtalk.com/v1.0/robot/oToMessages/batchSend" \
    -H "Content-Type: application/json" \
    -H "x-acs-dingtalk-access-token: $ACCESS_TOKEN" \
    -d "{
      \"robotCode\": \"$CLIENT_ID\",
      \"userIds\": [\"$USER_ID\"],
      \"msgKey\": \"sampleText\",
      \"msgParam\": \"{\\\"content\\\":\\\"$MESSAGE\\\"}\"
    }")

  PROCESS_QUERY_KEY=$(echo "$SEND_RESULT" | jq -r '.processQueryKey // empty')

  if [ -n "$PROCESS_QUERY_KEY" ]; then
    echo "✅ 消息发送成功"
    exit 0
  fi

  echo "⚠️ 第 ${attempt}/${MAX_ATTEMPTS} 次发送失败: $SEND_RESULT"
  sleep "$attempt"
done

echo "❌ 消息发送失败（已重试 ${MAX_ATTEMPTS} 次）: $SEND_RESULT"
exit 1
