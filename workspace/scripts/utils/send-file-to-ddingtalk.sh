#!/bin/bash
# 发送文件到钉钉（dingtalk-file-send skill 的正式脚本）
# 用法: ./send-file-to-ddingtalk.sh <文件路径> <钉钉用户ID> [文件名]
#
# ⚠️ 铁律（2026-09-16 实战验证）：
#   - 必须用旧版 oapi gettoken 获取 access_token（不要用 v1.0 oauth2）
#   - 插件 client.ts 用 v1.0 token 调 batchSend 会报 staffId.notExisted（400），文件发不出
#   - 本脚本的 oapi token 通道已验证可靠送达
#   - 严禁用 message 工具 media/path 附件或 lightclaw_upload_file 发送钉钉文件（均失败）
# 详见: /root/.openclaw/workspace/skills/dingtalk-file-send/SKILL.md

set -e

FILE_PATH="$1"
USER_ID="${2:-132028256339857868}"
FILE_NAME="${3:-$(basename "$FILE_PATH")}"

if [ ! -f "$FILE_PATH" ]; then
  echo "错误: 文件不存在: $FILE_PATH"
  exit 1
fi

# 钉钉机器人配置（与 openclaw.json channels.ddingtalk 一致）
CLIENT_ID="dingrq0f9cmarzaxi26d"
CLIENT_SECRET="u03mM9OzhVRs_7QanuBoNtwISKU343a80HwZ58d2ORy2V13E0bLGo5XClupJTWbp"

# 获取 access_token
# ⚠️ 必须用旧版 oapi 接口：oapi token 才能被 batchSend 正确识别 staffId
#    不要改为 v1.0/oauth2/accessToken（会导致 staffId.notExisted）
ACCESS_TOKEN=$(curl -s "https://oapi.dingtalk.com/gettoken?appkey=$CLIENT_ID&appsecret=$CLIENT_SECRET" | jq -r '.access_token')

if [ -z "$ACCESS_TOKEN" ] || [ "$ACCESS_TOKEN" = "null" ]; then
  echo "错误: 获取 access_token 失败"
  exit 1
fi

# 上传文件（大文件需足够超时，建议 180s+）
UPLOAD_RESULT=$(curl -s -m 300 -X POST "https://oapi.dingtalk.com/media/upload?access_token=$ACCESS_TOKEN&type=file" \
  -F "media=@$FILE_PATH")

MEDIA_ID=$(echo "$UPLOAD_RESULT" | jq -r '.media_id // empty')

if [ -z "$MEDIA_ID" ]; then
  echo "错误: 上传文件失败"
  echo "$UPLOAD_RESULT"
  exit 1
fi

echo "✅ 文件上传成功: media_id=$MEDIA_ID"

# 发送文件消息（batchSend + sampleFile，唯一正确的文件消息方式）
SEND_RESULT=$(curl -s -m 60 -X POST "https://api.dingtalk.com/v1.0/robot/oToMessages/batchSend" \
  -H "Content-Type: application/json" \
  -H "x-acs-dingtalk-access-token: $ACCESS_TOKEN" \
  -d "{
    \"robotCode\": \"$CLIENT_ID\",
    \"userIds\": [\"$USER_ID\"],
    \"msgKey\": \"sampleFile\",
    \"msgParam\": \"{\\\"mediaId\\\":\\\"$MEDIA_ID\\\",\\\"fileName\\\":\\\"$FILE_NAME\\\",\\\"fileType\\\":\\\"file\\\"}\"
  }")

PROCESS_QUERY_KEY=$(echo "$SEND_RESULT" | jq -r '.processQueryKey // empty')

if [ -n "$PROCESS_QUERY_KEY" ]; then
  echo "✅ 文件发送成功: processQueryKey=$PROCESS_QUERY_KEY"
else
  echo "❌ 文件发送失败"
  echo "$SEND_RESULT"
  exit 1
fi
