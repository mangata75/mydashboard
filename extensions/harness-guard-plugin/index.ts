/**
 * Harness Guard Plugin - OpenClaw Plugin Entry
 * 
 * Registers before_dispatch hook to enforce Harness flow constraints.
 */

import { definePluginEntry } from "openclaw/plugin-sdk/core";
import { harnessGuard } from "./src/guard.js";

// ============================================
// ============================================

/**
 * Plugin registration
 */
export default definePluginEntry({
  id: "harness-guard-plugin",
  name: "Harness Guard",
  description: "Enforces strict phase ordering for Agent Development Harness",
  
  register: (api) => {
    // ==========================================
    // ==========================================
    
    console.log("[harness-guard-plugin] Registering before_dispatch hook");
    console.log("[harness-guard-plugin] API object:", {
      id: api.id,
      name: api.name,
      hasOn: typeof api.on === "function",
      registrationMode: (api as any).registrationMode,
    });
    
    // Register before_dispatch hook with highest priority
    const hookResult = api.on("before_dispatch", async (event, ctx) => {
      console.log("[harness-guard-plugin] before_dispatch triggered");
      console.log("[harness-guard-plugin] Event:", {
        content: event.content?.substring(0, 50),
        sessionKey: event.sessionKey,
        channel: event.channel,
      });
      
      // P2-2: 读取守卫清单配置（phaseOrder），未配置/非法时守卫内部回退默认
      const pluginConfig = (api as any).config || {};
      const phaseOrder: string[] | undefined =
        Array.isArray(pluginConfig.phaseOrder) && pluginConfig.phaseOrder.length >= 2
          ? pluginConfig.phaseOrder
          : undefined;
      if (phaseOrder) {
        console.log(`[harness-guard-plugin] 守卫清单(phaseOrder): ${phaseOrder.join(" → ")}`);
      }
      
      // Run guard logic
      const result = harnessGuard(event.content || "", {
        sessionKey: event.sessionKey,
        channelId: event.channel,
        senderId: event.senderId,
        workspaceDir: ctx?.sessionKey ? resolveWorkspaceDir(ctx.sessionKey) : undefined,
        phaseOrder,
      });
      
      // If guard returned a result, return it (handled)
      if (result) {
        console.log("[harness-guard-plugin] Guard result:", result);
        return result;
      }
      
      // No blocking, continue to next handler
      return undefined;
    }, { priority: 100 }); // Highest priority, first to execute
    
    console.log("[harness-guard-plugin] api.on returned:", hookResult);
    console.log("[harness-guard-plugin] Hook registration complete");
  },
});

/**
 * Resolve workspace directory from session key
 * Session key format: "agentId:channelId:conversationId" or similar
 */
function resolveWorkspaceDir(sessionKey: string): string | undefined {
  // Default workspace
  const defaultWorkspace = "/root/.openclaw/workspace";
  
  // For now, use default workspace
  // In future, could parse session key to find project-specific workspace
  return defaultWorkspace;
}

// Re-export guard logic for testing
export { harnessGuard } from "./src/guard.js";