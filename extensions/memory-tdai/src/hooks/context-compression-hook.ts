/**
 * TDAI Context Compression Hook
 * 
 * 在 before_prompt_build 阶段执行上下文压缩
 * 集成：动态 Token 预算分配 + 智能上下文压缩
 */

import type { MemoryTdaiConfig } from "../config.js";
import {
  TDAIContextManager,
  type CompressionConfig,
  type ContextCompressionResult
} from "../utils/context-compression.js";

const TAG = "[memory-tdai] [compression-hook]";

interface Logger {
  debug?: (message: string) => void;
  info: (message: string) => void;
  warn: (message: string) => void;
  error: (message: string) => void;
}

interface CompressionHookConfig {
  enabled: boolean;
  modelId: string;
  taskType: "chat" | "code" | "debug" | "analysis" | "planning";
  maxCompressionRatio: number;
  triggerThreshold: number;
  preservePatterns: string[];
}

/**
 * 从事件中提取对话历史
 */
function extractConversationHistory(event: any): any[] {
  // 尝试从 event 中提取对话历史
  // 不同版本的 OpenClaw 可能有不同的结构
  
  if (event.messages && Array.isArray(event.messages)) {
    return event.messages.filter((m: any) => 
      m.role === "user" || m.role === "assistant"
    );
  }
  
  if (event.conversationHistory && Array.isArray(event.conversationHistory)) {
    return event.conversationHistory;
  }
  
  if (event.history && Array.isArray(event.history)) {
    return event.history;
  }
  
  return [];
}

/**
 * 从事件中提取系统提示
 */
function extractSystemPrompt(event: any): string {
  if (typeof event.systemPrompt === "string") {
    return event.systemPrompt;
  }
  
  if (event.messages && Array.isArray(event.messages)) {
    const systemMsg = event.messages.find((m: any) => m.role === "system");
    if (systemMsg) {
      return typeof systemMsg.content === "string" 
        ? systemMsg.content 
        : JSON.stringify(systemMsg.content);
    }
  }
  
  return "";
}

/**
 * 从事件中提取当前用户消息
 */
function extractUserMessage(event: any): { content: string; role: string } | undefined {
  // 优先从 userText 获取
  if (event.userText && typeof event.userText === "string") {
    return { content: event.userText, role: "user" };
  }
  
  // 从 messages 数组中获取最后一条用户消息
  if (event.messages && Array.isArray(event.messages)) {
    const userMessages = event.messages.filter((m: any) => m.role === "user");
    if (userMessages.length > 0) {
      const lastUser = userMessages[userMessages.length - 1];
      return {
        content: typeof lastUser.content === "string" 
          ? lastUser.content 
          : JSON.stringify(lastUser.content),
        role: "user"
      };
    }
  }
  
  return undefined;
}

/**
 * 检测任务类型
 */
function detectTaskType(userMessage: string): CompressionHookConfig["taskType"] {
  const content = userMessage.toLowerCase();
  
  // 代码相关
  if (/\b(code|编程|代码|debug|调试|修复|fix|bug|error|exception)\b/.test(content)) {
    return "code";
  }
  
  // 调试相关
  if (/\b(debug|调试|trace|日志|log|错误|error|失败|fail)\b/.test(content)) {
    return "debug";
  }
  
  // 规划相关
  if (/\b(plan|规划|设计|架构|architect|方案|strategy)\b/.test(content)) {
    return "planning";
  }
  
  // 分析相关
  if (/\b(analy|分析|review|审查|评估|evaluat|compare|比较)\b/.test(content)) {
    return "analysis";
  }
  
  return "chat";
}

/**
 * 执行上下文压缩
 */
export async function executeContextCompression(
  event: any,
  cfg: MemoryTdaiConfig,
  logger?: Logger
): Promise<ContextCompressionResult | null> {
  // 检查是否启用压缩
  // [P1-1] 双重压缩去重：TDAI 压缩默认关闭，上下文精简统一由 context-optimizer 负责
  //   （更成熟、有缓存、配置在 openclaw.json 支持热更新）
  //   如需重新启用 TDAI 压缩：export TDAI_COMPRESSION_ENABLED=true
  const compressionEnabled = process.env.TDAI_COMPRESSION_ENABLED === "true";
  
  if (!compressionEnabled) {
    logger?.debug?.(`${TAG} Context compression disabled`);
    return null;
  }
  
  // 获取配置
  const modelId = process.env.TDAI_MODEL_ID || "tc-code-latest";
  const maxCompressionRatio = parseFloat(process.env.TDAI_MAX_COMPRESSION_RATIO || "0.5");
  const triggerThreshold = parseFloat(process.env.TDAI_COMPRESSION_THRESHOLD || "0.8");
  
  // 提取信息
  const userMessage = extractUserMessage(event);
  const conversationHistory = extractConversationHistory(event);
  const systemPrompt = extractSystemPrompt(event);
  
  if (!userMessage) {
    logger?.debug?.(`${TAG} No user message found, skipping compression`);
    return null;
  }
  
  // 检测任务类型
  const taskType = detectTaskType(userMessage.content);
  
  logger?.debug?.(`${TAG} Task type detected: ${taskType}`);
  
  // 创建压缩配置
  const compressionConfig: CompressionConfig = {
    enabled: true,
    triggerThreshold,
    minReserveRatio: 0.1,
    strategy: "hybrid",
    preservePatterns: [
      "用户", "重要", "关键", "目标", "计划",
      "错误", "失败", "异常", "修复",
      "配置", "设置", "定义",
      "喜欢", "讨厌", "偏好"
    ],
    maxCompressionRatio
  };
  
  // 创建上下文管理器
  const contextManager = new TDAIContextManager(compressionConfig, logger);
  
  // 执行处理
  try {
    const result = contextManager.processContext(
      {
        userMessage,
        memories: event.memories,
        conversationHistory,
        systemPrompt
      },
      {
        modelId,
        taskType,
        maxCompressionRatio
      }
    );
    
    // 如果进行了压缩，更新 event 中的消息
    if (result.compressed && event.messages) {
      // 保留系统提示和用户消息，替换对话历史
      const systemMessages = event.messages.filter((m: any) => m.role === "system");
      const userMessages = result.messages.filter(m => m.role === "user");
      const assistantMessages = result.messages.filter(m => m.role === "assistant");
      
      // 重建消息数组
      event.messages = [
        ...systemMessages,
        ...userMessages.map(m => ({ role: m.role, content: m.content })),
        ...assistantMessages.map(m => ({ role: m.role, content: m.content }))
      ];
      
      logger?.info?.(
        `${TAG} Context compressed: ${result.originalTokens} → ${result.compressedTokens} tokens ` +
        `(${((1 - result.compressionRatio) * 100).toFixed(1)}% reduction)`
      );
    }
    
    return result;
  } catch (err) {
    logger?.error?.(`${TAG} Compression failed: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

/**
 * 注册压缩 hook
 * 
 * 在 TDAI 插件初始化时调用
 */
export function registerCompressionHook(
  api: any,
  cfg: MemoryTdaiConfig,
  logger?: Logger
): void {
  if (!api?.on) {
    logger?.warn?.(`${TAG} API not available, compression hook not registered`);
    return;
  }
  
  // 注册 before_prompt_build hook
  api.on("before_prompt_build", async (event: any, ctx: any) => {
    logger?.debug?.(`${TAG} before_prompt_build hook triggered`);
    
    const result = await executeContextCompression(event, cfg, logger);
    
    if (result) {
      // 将压缩信息附加到 event 供后续使用
      event.compressionInfo = {
        compressed: result.compressed,
        originalTokens: result.originalTokens,
        compressedTokens: result.compressedTokens,
        compressionRatio: result.compressionRatio,
        reason: result.reason
      };
    }
  });
  
  logger?.info?.(`${TAG} Context compression hook registered`);
}

// ============================
// 环境变量配置说明
// ============================

/*
 * TDAI_COMPRESSION_ENABLED: 是否启用 TDAI 上下文压缩 (默认: false，[P1-1] 由 context-optimizer 统一负责精简)
 * TDAI_MODEL_ID: 使用的模型 ID (默认: tc-code-latest)
 * TDAI_MAX_COMPRESSION_RATIO: 最大压缩比例 (默认: 0.5, 即保留50%)
 * TDAI_COMPRESSION_THRESHOLD: 触发压缩的阈值 (默认: 0.8, 即80%时触发)
 * 
 * 示例:
 * export TDAI_COMPRESSION_ENABLED=true
 * export TDAI_MODEL_ID=tc-code-latest
 * export TDAI_MAX_COMPRESSION_RATIO=0.5
 * export TDAI_COMPRESSION_THRESHOLD=0.8
 */