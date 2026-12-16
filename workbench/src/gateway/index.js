/**
 * 网关系统主模块 (Gateway)
 *
 * 网关是整个工作台的核心调度层，负责：
 * 1. 接收用户请求
 * 2. 执行提示词增强管线
 * 3. 路由到合适的专家
 * 4. 检索知识库
 * 5. 调用 LLM 生成响应
 * 6. 返回结果
 *
 * 数据流：
 * 用户输入 → [上下文管理] → [专家路由] → [知识库检索] → [提示词增强] → [LLM调用] → 响应
 */

import { config } from '../config/index.js';
import { enhancePrompt } from './promptEnhancer.js';
import { routeExpert } from './router.js';
import {
  assembleContext,
  saveMessage,
  createConversation,
  getConversationHistory,
} from './contextManager.js';
import { searchKnowledge } from '../knowledge/retriever.js';
import { callLLM } from '../llm/client.js';
import { validateSchema, tryParseJsonOutput } from '../experts/schemaValidator.js';

/**
 * 处理用户消息的完整流程
 *
 * @param {object} params
 * @param {string} params.userInput - 用户输入
 * @param {string|null} params.conversationId - 会话ID（null表示新会话）
 * @param {string|null} params.expertId - 强制指定的专家ID
 * @param {string|null} params.title - 新会话标题
 * @returns {Promise<object>} 响应结果
 */
export async function processMessage(params) {
  const {
    userInput,
    conversationId = null,
    expertId = null,
    title = null,
  } = params;

  // ========== 1. 会话管理 ==========
  let conversation = null;
  if (conversationId) {
    // 已有会话，获取上下文
    conversation = assembleContext(conversationId, {
      includeMemory: config.gateway.enableMemoryInjection,
      includeEnvironment: true,
    });
  } else {
    // 新会话：先路由专家，再创建会话
    conversation = {
      conversation: null,
      history: [],
      memories: { user: [], workspace: [] },
      environment: null,
    };
  }

  // ========== 2. 专家路由（P3 三策略：keywords | embedding | llm） ==========
  let routingResult = null;
  if (config.gateway.enableExpertRouting) {
    routingResult = await routeExpert(userInput, expertId || conversation?.conversation?.expert_id);
  } else {
    routingResult = {
      expert: { id: 'default-assistant', name: '通用助手', system_prompt: '', temperature: 0.7 },
      score: 0,
      matchedKeywords: [],
      alternatives: [],
      forced: false,
    };
  }

  const { expert, matchedKeywords, alternatives } = routingResult;

  // 如果是新会话，现在创建
  if (!conversationId) {
    const convTitle = title || (userInput.length > 30 ? userInput.substring(0, 30) + '...' : userInput);
    const newConv = createConversation(convTitle, expert?.id, expert?.model);
    conversation.conversation = {
      id: newConv.id,
      title: newConv.title,
      expert_id: expert?.id,
      model: expert?.model,
    };
  }

  const convId = conversation.conversation?.id || conversationId;

  // ========== 2.5 P3 schema 契约：入口校验（专家是发布物，违规 4xx 不静默） ==========
  // 注：路由返回的 expert 是 raw DB row（input_schema）或 _formatExpert 形态（inputSchema），双兼容
  const _inputSchema = expert?.inputSchema
    || (expert?.input_schema ? JSON.parse(expert.input_schema) : null);
  if (_inputSchema) {
    const { valid, errors } = validateSchema({ message: userInput }, _inputSchema);
    if (!valid) {
      const err = new Error(
        `专家 "${expert.name}" 输入契约违规: ${errors.map(e => `${e.path} ${e.message}`).join('; ')}`
      );
      err.status = 400;
      throw err;
    }
  }

  // ========== 3. 知识库检索 ==========
  let knowledgeResults = [];
  if (config.gateway.enableKnowledgeRetrieval) {
    try {
      knowledgeResults = searchKnowledge(userInput, config.knowledge.maxRetrievalResults);
    } catch (err) {
      console.error('[Gateway] 知识库检索失败:', err.message);
    }
  }

  // ========== 4. 提示词增强 ==========
  const enhanced = enhancePrompt({
    userInput,
    history: conversation.history,
    expert,
    matchedKeywords,
    knowledgeResults,
    environment: conversation.environment,
    context: conversation,
  });

  // ========== 5. 保存用户消息 ==========
  saveMessage(convId, 'user', userInput, {
    expertId: expert?.id,
    matchedKeywords,
    knowledgeResults: knowledgeResults.length,
  });

  // ========== 6. 调用 LLM ==========
  const llmResponse = await callLLM({
    messages: enhanced.messages,
    model: enhanced.model,
    temperature: enhanced.temperature,
    maxTokens: enhanced.maxTokens,
  });

  // ========== 6.5 P3 schema 契约：出口校验（不重试；violation 在结果里明示，不静默吞） ==========
  let schemaReport = null;
  let finalContent = llmResponse.content;
  const _outputSchema = expert?.outputSchema
    || (expert?.output_schema ? JSON.parse(expert.output_schema) : null);
  if (_outputSchema) {
    const parsed = tryParseJsonOutput(llmResponse.content);
    if (!parsed.ok) {
      schemaReport = { ok: false, error: parsed.error };
    } else {
      const { valid, errors } = validateSchema(parsed.data, _outputSchema);
      schemaReport = valid
        ? { ok: true, data: parsed.data }
        : { ok: false, violations: errors.map(e => `${e.path} ${e.message}`) };
      if (valid) finalContent = parsed.data;   // 结构化产物直接透出（JSON 已验证）
    }
  }

  // ========== 7. 保存助手消息 ==========
  saveMessage(convId, 'assistant', finalContent, {
    model: enhanced.model,
    expertId: expert?.id,
    tokenCount: llmResponse.usage?.total_tokens || 0,
    routing: {
      expertId: expert?.id,
      expertName: expert?.name,
      score: routingResult.score,
      matchedKeywords,
      alternatives: alternatives.map(a => ({
        id: a.expert.id,
        name: a.expert.name,
        score: a.score,
      })),
    },
    knowledgeRetrieval: {
      resultCount: knowledgeResults.length,
      sources: knowledgeResults.map(kr => kr.documentTitle),
    },
  });

  // ========== 8. 返回结果 ==========
  return {
    conversationId: convId,
    content: finalContent,
    model: enhanced.model,
    schema: schemaReport,
    expert: {
      id: expert?.id,
      name: expert?.name,
      domain: expert?.domain,
      matchedKeywords,
      score: routingResult.score,
      alternatives: alternatives.map(a => ({
        id: a.expert.id,
        name: a.expert.name,
        score: a.score,
      })),
    },
    knowledge: {
      resultCount: knowledgeResults.length,
      sources: knowledgeResults.map(kr => ({
        documentId: kr.documentId,
        documentTitle: kr.documentTitle,
        score: kr.score,
      })),
    },
    usage: llmResponse.usage,
    systemPromptLength: enhanced.systemPrompt.length,
  };
}

/**
 * 获取网关状态信息
 */
export function getGatewayStatus() {
  return {
    config: {
      enablePromptEnhancement: config.gateway.enablePromptEnhancement,
      enableExpertRouting: config.gateway.enableExpertRouting,
      enableKnowledgeRetrieval: config.gateway.enableKnowledgeRetrieval,
      enableMemoryInjection: config.gateway.enableMemoryInjection,
    },
    llm: {
      model: config.llm.model,
      apiBase: config.llm.apiBase,
      hasApiKey: !!config.llm.apiKey,
    },
    knowledge: {
      chunkSize: config.knowledge.chunkSize,
      maxRetrievalResults: config.knowledge.maxRetrievalResults,
      minRelevanceScore: config.knowledge.minRelevanceScore,
    },
  };
}
