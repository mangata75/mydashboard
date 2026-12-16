#!/bin/bash
# IMA API 写入脚本

IMA_CLIENT_ID="34e21f3bd32e5c4e8576e2b4062c27dd"
IMA_API_KEY="4s4RHRfsvh6iB/Lu9hanvCdhJ/T39DeeAMJ8FE51+OdO7vjQk6PuNWj5fo+RVLTLkVJl5tM4FQ=="

# 文档内容
CONTENT="$1"
TITLE="$2"

# 调用 IMA API
curl -X POST "https://ima.qq.com/api/v1/doc/upload" \
  -H "Content-Type: application/json" \
  -H "X-Client-ID: $IMA_CLIENT_ID" \
  -H "X-API-Key: $IMA_API_KEY" \
  -d "{
    \"title\": \"$TITLE\",
    \"content\": \"$CONTENT\",
    \"format\": \"markdown\"
  }" 2>/dev/null | jq -r '.url // .message'
