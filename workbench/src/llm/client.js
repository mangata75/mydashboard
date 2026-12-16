/**
 * LLM 客户端 (LLM Client)
 *
 * 支持任何 OpenAI 兼容的 API：
 * - OpenAI (GPT-4o, GPT-4, etc.)
 * - Azure OpenAI
 * - 本地部署模型 (vLLM, Ollama, etc.)
 * - 其他兼容服务
 *
 * 如果没有配置 API Key，会回退到模拟响应模式（便于开发测试）
 */

import { config, getLLMConfig } from '../config/index.js';

/**
 * 调用 LLM
 *
 * @param {object} params
 * @param {Array} params.messages - 消息序列 [{role, content}]
 * @param {string} params.model - 模型名称
 * @param {number} params.temperature - 温度
 * @param {number} params.maxTokens - 最大token数
 * @param {boolean} params.stream - 是否流式返回
 * @returns {Promise<object>} 响应 {content, usage, model}
 */
export async function callLLM(params) {
  const {
    messages,
    model = config.llm.model,
    temperature = config.llm.temperature,
    maxTokens = config.llm.maxTokens,
    stream = false,
  } = params;

  const llmConfig = getLLMConfig({ model, temperature, maxTokens });

  // 没有配置 API Key → 模拟响应
  if (!llmConfig.apiKey) {
    console.warn('[LLM] 未配置 LLM_API_KEY，使用模拟响应模式');
    return _mockResponse(messages, model);
  }

  // 端点链：primary + OpenClaw fallbacks（2026-09-09 联动）
  const endpoints = [
    { apiBase: llmConfig.apiBase, apiKey: llmConfig.apiKey, model: llmConfig.model },
    ...(llmConfig.fallbacks || []),
  ];

  let lastError = null;
  for (const ep of endpoints) {
    try {
      return await _callOnce(ep, messages, temperature, maxTokens, stream);
    } catch (error) {
      lastError = error;
      console.warn(`[LLM] 端点失败(${ep.apiBase}/${ep.model}): ${error.message}${endpoints.length > 1 ? '，尝试 fallback' : ''}`);
    }
  }
  throw lastError || new Error('所有 LLM 端点均失败');
}

/** 单端点调用（供 callLLM 端点链复用） */
async function _callOnce(ep, messages, temperature, maxTokens, stream) {
  const url = `${ep.apiBase}/chat/completions`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${ep.apiKey}`,
    },
    body: JSON.stringify({
      model: ep.model,
      messages: messages,
      temperature: temperature,
      max_tokens: maxTokens,
      stream: stream,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`LLM API 错误 ${response.status}: ${errorText.slice(0, 200)}`);
  }

  const data = await response.json();
  const choice = data.choices[0];

  return {
    content: choice.message.content,
    role: choice.message.role,
    finishReason: choice.finish_reason,
    model: data.model,
    usage: data.usage,
  };
}

/**
 * 流式调用 LLM (返回 async generator)
 * 适用于需要逐字输出的场景
 *
 * @param {object} params - 同 callLLM
 * @returns {AsyncGenerator<string>} 逐块返回内容
 */
export async function* callLLMStream(params) {
  const {
    messages,
    model = config.llm.model,
    temperature = config.llm.temperature,
    maxTokens = config.llm.maxTokens,
  } = params;

  const llmConfig = getLLMConfig({ model, temperature, maxTokens });

  if (!llmConfig.apiKey) {
    // 模拟流式响应
    const mock = _mockResponse(messages, model);
    const words = mock.content.split('');
    for (const word of words) {
      yield word;
      await new Promise(r => setTimeout(r, 20));
    }
    return;
  }

  // 端点链：primary + OpenClaw fallbacks
  const endpoints = [
    { apiBase: llmConfig.apiBase, apiKey: llmConfig.apiKey, model: llmConfig.model },
    ...(llmConfig.fallbacks || []),
  ];

  let lastError = null;
  for (const ep of endpoints) {
    try {
      yield* _streamOnce(ep, messages, temperature, maxTokens);
      return;
    } catch (error) {
      lastError = error;
      console.warn(`[LLM] 流式端点失败(${ep.apiBase}/${ep.model}): ${error.message}${endpoints.length > 1 ? '，尝试 fallback' : ''}`);
    }
  }
  throw lastError || new Error('所有 LLM 端点均失败');
}

/** 单端点流式读取（供 callLLMStream 端点链复用） */
async function* _streamOnce(ep, messages, temperature, maxTokens) {
  const url = `${ep.apiBase}/chat/completions`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${ep.apiKey}`,
    },
    body: JSON.stringify({
      model: ep.model,
      messages: messages,
      temperature: temperature,
      max_tokens: maxTokens,
      stream: true,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`LLM API 错误 ${response.status}: ${errorText.slice(0, 200)}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();  // 保留不完整的行

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.startsWith('data: ')) continue;
      const data = trimmed.slice(6);
      if (data === '[DONE]') return;

      try {
        const parsed = JSON.parse(data);
        const delta = parsed.choices[0]?.delta?.content;
        if (delta) {
          yield delta;
        }
      } catch {
        // 忽略解析错误
      }
    }
  }
}

// ========== 模拟响应（开发模式）==========

function _mockResponse(messages, model) {
  const lastUserMsg = [...messages].reverse().find(m => m.role === 'user');
  const userInput = lastUserMsg?.content || '';

  // 检查系统提示词中的专家信息
  const systemMsg = messages.find(m => m.role === 'system');
  const expertMatch = systemMsg?.content?.match(/<expert_prompt>([\s\S]*?)<\/expert_prompt>/);
  const expertInfo = expertMatch ? '\n\n[模拟模式] 已激活专家专用提示词' : '';

  const knowledgeMatch = systemMsg?.content?.match(/<knowledge_base_results>([\s\S]*?)<\/knowledge_base_results>/);
  const knowledgeInfo = knowledgeMatch ? '\n[模拟模式] 已注入知识库检索结果' : '';

  const content = `[模拟响应模式 - 未配置 LLM API Key]

收到你的消息："${userInput.substring(0, 100)}"

系统状态：
- 模型: ${model}（模拟）
- 提示词增强: ${expertInfo ? '已激活' : '默认'}${expertInfo}
- 知识库检索: ${knowledgeInfo ? '已注入' : '未使用'}${knowledgeInfo}

要启用真实 LLM 响应，请配置环境变量：
  LLM_API_KEY=your_api_key
  LLM_API_BASE=https://api.openai.com/v1  (或其他兼容地址)
  LLM_MODEL=gpt-4o`;

  return {
    content,
    role: 'assistant',
    finishReason: 'stop',
    model: `${model} (mock)`,
    usage: {
      prompt_tokens: systemMsg?.content?.length || 0,
      completion_tokens: content.length,
      total_tokens: (systemMsg?.content?.length || 0) + content.length,
    },
  };
}

/**
 * 测试 LLM 连接
 */
export async function testConnection() {
  try {
    const result = await callLLM({
      messages: [{ role: 'user', content: '回复"连接成功"四个字' }],
      maxTokens: 20,
    });
    return { success: true, model: result.model, response: result.content };
  } catch (error) {
    return { success: false, error: error.message };
  }
}
