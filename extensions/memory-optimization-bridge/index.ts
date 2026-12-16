/**
 * Memory Optimization Bridge - OpenClaw 插件扩展层
 * 
 * 在不修改 memory-tdai 源码的情况下，通过 OpenClaw 事件系统
 * 监听 memory-tdai 的钩子触发，自动调用 Python Bridge
 * 
 * 监听的事件：
 * - before_prompt_build: 在 prompt 构建前调用 Python 优化
 * - agent_end: 在对话结束后调用 Python 捕获
 */

import path from "node:path";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/core";

const TAG = "[memory-optimization-bridge]";

// Python Bridge 服务器地址
const BRIDGE_URL = "http://127.0.0.1:19876";

// Bridge 客户端（延迟初始化）
let bridgeClient: any = null;

/**
 * 初始化 Python Bridge 客户端
 */
async function initBridge(): Promise<any> {
  if (bridgeClient) return bridgeClient;
  
  // 动态导入或使用 fetch
  const fetch = (await import('node-fetch')).default;
  
  bridgeClient = {
    baseUrl: BRIDGE_URL,
    
    async isAvailable(): Promise<boolean> {
      try {
        const response = await fetch(`${this.baseUrl}/api/v1/health`, {
          method: 'GET',
          timeout: 2000
        });
        const data = await response.json() as any;
        return data.status === 'healthy';
      } catch {
        return false;
      }
    },
    
    async onRecall(data: {
      userText: string;
      tdaiMemories?: any[];
      sessionKey?: string;
    }): Promise<any> {
      try {
        const response = await fetch(`${this.baseUrl}/api/v1/events/recall`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            user_text: data.userText,
            tdai_memories: data.tdaiMemories || [],
            session_key: data.sessionKey || 'default'
          }),
          timeout: 5000
        });
        return await response.json();
      } catch (error) {
        console.error('[MemoryBridge] Recall API failed:', error);
        return { success: false, error: String(error) };
      }
    },
    
    async onCapture(data: {
      message: string;
      role: 'user' | 'assistant';
      sessionKey?: string;
    }): Promise<any> {
      try {
        const response = await fetch(`${this.baseUrl}/api/v1/events/capture`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: data.message,
            role: data.role,
            session_key: data.sessionKey || 'default'
          }),
          timeout: 5000
        });
        return await response.json();
      } catch (error) {
        console.error('[MemoryBridge] Capture API failed:', error);
        return { success: false, error: String(error) };
      }
    }
  };
  
  return bridgeClient;
}

/**
 * 主注册函数
 */
export default function register(api: OpenClawPluginApi) {
  api.logger.info(`${TAG} Registering memory optimization bridge...`);
  
  let bridge: any = null;
  let bridgeAvailable = false;
  
  // 初始化 Bridge 客户端
  initBridge().then(client => {
    bridge = client;
    bridgeAvailable = true;
    api.logger.info(`${TAG} Python Bridge client initialized`);
  }).catch(err => {
    api.logger.warn(`${TAG} Python Bridge not available: ${err.message}`);
  });
  
  // 监听 before_prompt_build 事件
  // 这个事件在 memory-tdai 的 auto-recall 之后触发
  api.on("before_prompt_build", async (event: any, ctx: any) => {
    api.logger.debug?.(`${TAG} before_prompt_build triggered`);
    
    if (!bridgeAvailable || !bridge) {
      api.logger.debug?.(`${TAG} Bridge not ready, skipping`);
      return;
    }
    
    try {
      // 获取用户输入（从 event 或 ctx）
      const userText = event?.userMessage?.content || 
                       ctx?.userMessage?.content || 
                       event?.prompt || 
                       '';
      
      if (!userText || userText.length === 0) {
        return;
      }
      
      // 调用 Python Bridge 进行优化
      const result = await bridge.onRecall({
        userText: userText,
        sessionKey: ctx?.sessionKey || 'default'
      });
      
      if (result.success && result.optimization_applied) {
        api.logger.debug?.(`${TAG} Python optimization applied: ${JSON.stringify(result)}`);
        
        // 可选：将增强的记忆注入到 ctx 中
        // 注意：这取决于 OpenClaw 的 API 设计
      }
    } catch (err) {
      api.logger.warn(`${TAG} Failed to call Python Bridge: ${err.message}`);
    }
  });
  
  // 监听 agent_end 事件
  // 这个事件在对话结束后触发
  api.on("agent_end", async (event: any, ctx: any) => {
    api.logger.debug?.(`${TAG} agent_end triggered`);
    
    if (!bridgeAvailable || !bridge) {
      return;
    }
    
    try {
      // 获取用户消息和 AI 回复
      const userMessage = event?.messages?.[0]?.content || ctx?.userMessage?.content || '';
      const assistantMessage = event?.messages?.[1]?.content || ctx?.assistantMessage?.content || '';
      
      // 通知 Python Bridge 捕获用户消息
      if (userMessage) {
        await bridge.onCapture({
          message: userMessage,
          role: 'user',
          sessionKey: ctx?.sessionKey || 'default'
        });
      }
      
      // 通知 Python Bridge 捕获 AI 回复
      if (assistantMessage) {
        await bridge.onCapture({
          message: assistantMessage,
          role: 'assistant',
          sessionKey: ctx?.sessionKey || 'default'
        });
      }
      
      api.logger.debug?.(`${TAG} Messages captured to Python Bridge`);
    } catch (err) {
      api.logger.warn(`${TAG} Failed to capture to Python Bridge: ${err.message}`);
    }
  });
  
  api.logger.info(`${TAG} Memory optimization bridge registered successfully`);
}