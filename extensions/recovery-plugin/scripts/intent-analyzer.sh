#!/bin/bash
# Intent Analyzer v1.1
# 独立脚本 - 分析用户意图，返回结构化结果
# 输入：通过 stdin 管道传入，格式为三行，用 --- 分隔
#   第一段：上轮用户消息
#   第二段：上轮AI回复
#   第三段：本轮用户消息
# 输出：JSON { intent, action, clarification? }
#
# 遵循关注点分离原则：Plugin 只负责调脚本和执行结果
# 模型从 agents.defaults.model 动态读取，跟随 agent 配置

set -euo pipefail

CONFIG_FILE="${HOME}/.openclaw/openclaw.json"

# 从配置读取当前模型和 API Key
MODEL=$(jq -r '.agents.defaults.model // "arkcode/deepseek-v4-flash"' "$CONFIG_FILE" 2>/dev/null || echo "arkcode/deepseek-v4-flash")
API_KEY=$(jq -r '.models.providers.arkcode.apiKey // ""' "$CONFIG_FILE" 2>/dev/null || echo "")
BASE_URL=$(jq -r '.models.providers.arkcode.baseUrl // "https://ark.cn-beijing.volces.com/api/coding/v3"' "$CONFIG_FILE" 2>/dev/null || echo "https://ark.cn-beijing.volces.com/api/coding/v3")

# 提取纯 model id（去掉 provider 前缀）
MODEL_ID=$(echo "$MODEL" | sed 's|^[^/]*/||' || echo "deepseek-v4-flash")

# 读取 stdin 输入
# 格式：三部分，用 --- 分隔
# 第一部分：上轮用户消息
# 第二部分：上轮AI回复
# 第三部分：本轮用户消息
INPUT=$(cat)

# 分割输入
PREV_USER=$(echo "$INPUT" | sed -n '1,/^---$/p' | head -n -1)
PREV_AI=$(echo "$INPUT" | sed -n '/^---$/,/^---$/p' | sed '1d;$d')
CURRENT_MSG=$(echo "$INPUT" | sed '1,/^---$/d' | sed '1,/^---$/d')

# 清理前后空白
PREV_USER=$(echo "$PREV_USER" | sed 's/^ *//;s/ *$//')
PREV_AI=$(echo "$PREV_AI" | sed 's/^ *//;s/ *$//')
CURRENT_MSG=$(echo "$CURRENT_MSG" | sed 's/^ *//;s/ *$//')

if [ -z "$CURRENT_MSG" ]; then
  echo '{"intent":"clear","action":"none"}'
  exit 0
fi

# 构建 prompt
SYSTEM_PROMPT='你是一个意图分析助手。分析用户消息的意图，仅返回 JSON。

输入：
- 上轮用户消息（用户上一轮说的话）
- 上轮AI回复（AI上一轮的回答）
- 本轮用户消息（当前需要分析的消息）

输出格式：
{
  "intent": "clear" | "unclear" | "critical" | "confirmation",
  "action": "none" | "ask" | "confirm",
  "clarification": "追问内容（仅 intent=unclear 时需要）"
}

意图定义：
- clear: 意图明确，可以直接回答或执行
- unclear: 意图不明确，需要追问澄清
- critical: 关键操作（配置修改、重启、删除等），需要用户确认
- confirmation: 用户在回应上一轮AI的追问或确认

判断规则（按优先级从高到低）：
1. 如果用户消息只是纯标点符号（如"？"、"！"、"。。。"）、或单个字（如"嗯"、"哦"、"啊"），不结合上下文也无法明确意图 → unclear，需提供追问内容
2. 如果用户消息包含"重启"、"修改配置"、"删除"、"停止"等关键操作 → critical
3. 如果用户消息是明确的肯定回应（如"好的"、"是的"、"可以"、"行"），且上轮AI有明确的提问或追问 → confirmation
4. 如果用户消息简短模糊（如"继续"、"然后呢"、"所以呢"），且上轮AI有追问或建议 → unclear，需提供追问内容
5. 如果用户消息结合上轮对话上下文意图明确 → clear
6. 只有 intent=unclear 时才需要提供 clarification 字段
7. 只输出 JSON，不要其他内容

注意：思考过程不要输出，不要包含任何解释，只输出 JSON。'

USER_PROMPT="上轮用户消息：${PREV_USER:-（无）}

上轮AI回复：${PREV_AI:-（无）}

本轮用户消息：${CURRENT_MSG}"

# 调用 Ark API
RESPONSE=$(curl -s -w "\n%{http_code}" "${BASE_URL}/chat/completions" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer ${API_KEY}" \
  -d "$(jq -n \
    --arg model "$MODEL_ID" \
    --arg system "$SYSTEM_PROMPT" \
    --arg user "$USER_PROMPT" \
    '{
      model: $model,
      messages: [
        {role: "system", content: $system},
        {role: "user", content: $user}
      ],
      temperature: 0.1,
      max_tokens: 500
    }')" 2>/dev/null || echo '{"intent":"clear","action":"none"}')

HTTP_CODE=$(echo "$RESPONSE" | tail -1)
BODY=$(echo "$RESPONSE" | head -n -1)

if [ "$HTTP_CODE" != "200" ]; then
  echo '{"intent":"clear","action":"none"}'
  exit 0
fi

# 提取 LLM 回复内容
LLM_REPLY=$(echo "$BODY" | jq -r '.choices[0].message.content // ""' 2>/dev/null)

if [ -z "$LLM_REPLY" ]; then
  echo '{"intent":"clear","action":"none"}'
  exit 0
fi

# 尝试从回复中提取 JSON（LLM 可能包含额外文本或跨行输出）
# 先合并所有行，再提取第一个 { 到最后一个 } 之间的内容
LLM_FLAT=$(echo "$LLM_REPLY" | tr -d '\n' | tr -d '\r')
JSON_RAW=$(echo "$LLM_FLAT" | sed -n 's/.*\({.*}\).*/\1/p' | head -1)
if [ -z "$JSON_RAW" ]; then
  echo '{"intent":"clear","action":"none"}'
  exit 0
fi

# 验证 JSON 有效性
echo "$JSON_RAW" | jq '.' 2>/dev/null || echo '{"intent":"clear","action":"none"}'