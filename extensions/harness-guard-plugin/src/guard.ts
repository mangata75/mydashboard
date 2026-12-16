/**
 * Harness Flow Constraint Guard
 * 
 * Implements strict phase ordering for Agent Development Harness:
 * Plan → Execute → Verify → Ship
 * 
 * Prevents skipping phases and enforces state transitions.
 */

import fs from "fs";
import path from "path";

// ============================
// P2-2 守卫清单（结构化配置化，默认值 = 既有行为，完全兼容）
// 硬策略：validateTransition（阶段顺序/前置完成/不可跳阶，代码强制，不可被插件重排）
// 软扩展：before_dispatch 的 priority 机制（其他插件可参与，但守卫规则本身不受影响）
// ============================

// 默认守卫清单（与改造前一致：plan → execute → verify → ship）
export const DEFAULT_PHASE_ORDER = ["plan", "execute", "verify", "ship"] as const;
type Phase = string;

// Phase state
type PhaseStatus = "pending" | "in_progress" | "completed" | "failed";

// Harness state
interface HarnessState {
  current_phase: Phase;
  phase_status: PhaseStatus;
  created_at?: string;
  updated_at?: string;
  [key: string]: string | undefined;
}

/**
 * Parse a field from HARNESS-STATE.md
 * Supports both Markdown format "- **field**: value" and plain "field: value"
 */
function parseField(content: string, field: string): string | undefined {
  // Try Markdown format first: - **field**: value
  let match = content.match(new RegExp(`-\\s*\\*\\*${field}\\*\\*:\\s*(\\S+)`, "m"));
  if (match) return match[1];
  
  // Fallback to plain format: field: value
  match = content.match(new RegExp(`${field}:\\s*(\\S+)`, "m"));
  return match ? match[1] : undefined;
}

/**
 * Parse full state from HARNESS-STATE.md
 */
function parseState(content: string): HarnessState {
  return {
    current_phase: parseField(content, "current_phase") as Phase || "plan",
    phase_status: parseField(content, "phase_status") as PhaseStatus || "pending",
    created_at: parseField(content, "created_at"),
    updated_at: parseField(content, "updated_at"),
  };
}

/**
 * 校验守卫清单合法性（P2-2）：至少 2 个阶段、无空值、无重复
 * 非法时返回 null（调用方回退默认）
 */
function validatePhaseOrder(order: readonly string[] | undefined): readonly string[] | null {
  if (!order || order.length < 2) return null;
  if (order.some((p) => !p || typeof p !== 'string' || !p.trim())) return null;
  if (new Set(order).size !== order.length) return null; // 重复阶段
  return order;
}

/**
 * Validate phase transition（守卫核心：不可被插件重排）
 */
function validateTransition(
  currentPhase: Phase,
  currentStatus: PhaseStatus,
  targetPhase: Phase,
  phaseOrder: readonly string[]
): { valid: boolean; error?: string } {
  const currentIndex = phaseOrder.indexOf(currentPhase);
  const targetIndex = phaseOrder.indexOf(targetPhase);
  
  // Unknown phase
  if (targetIndex === -1) {
    return { valid: false, error: `未知阶段: ${targetPhase}` };
  }
  
  // First phase is always allowed
  if (targetIndex === 0) {
    return { valid: true };
  }
  
  // Check if previous phase is completed
  if (targetIndex > 0) {
    const prevPhase = phaseOrder[targetIndex - 1];
    
    // Previous phase must be completed
    if (prevPhase !== currentPhase || currentStatus !== "completed") {
      return {
        valid: false,
        error: `请先完成 ${prevPhase} 阶段（当前: ${currentPhase}, 状态: ${currentStatus}）`,
      };
    }
  }
  
  // Can only move to next phase or stay in current
  if (targetIndex > currentIndex + 1) {
    return {
      valid: false,
      error: `不能跳过 ${phaseOrder[currentIndex + 1]} 阶段，请按顺序执行`,
    };
  }
  
  // Can re-enter current phase if in_progress
  if (targetPhase === currentPhase && currentStatus === "in_progress") {
    return { valid: true };
  }
  
  // Can re-enter completed phase (for verification)
  if (targetIndex <= currentIndex && currentStatus === "completed") {
    return { valid: true };
  }
  
  return { valid: true };
}

/**
 * Main guard logic
 */
export function harnessGuard(
  content: string,
  context: {
    sessionKey?: string;
    channelId?: string;
    senderId?: string;
    workspaceDir?: string;
    /** P2-2: 守卫清单（阶段顺序），未配置或非法时回退默认 */
    phaseOrder?: readonly string[];
  }
): { handled: boolean; text?: string } | undefined {
  // P2-2: 解析守卫清单（自定义优先，非法回退默认）
  const phaseOrder = validatePhaseOrder(context.phaseOrder) || DEFAULT_PHASE_ORDER;

  // Only intercept harness commands
  if (!content?.trim().startsWith("/harness-")) {
    return undefined;
  }
  
  const parts = content.trim().split(/\s+/);
  const command = parts[0]; // /harness-execute
  const phase = command.replace("/harness-", "").toLowerCase();
  
  console.log(`[harness-guard] Intercepting command: ${command}, phase: ${phase}`);
  
  // First phase is always allowed
  if (phase === phaseOrder[0]) {
    console.log(`[harness-guard] First phase (${phaseOrder[0]}) is always allowed`);
    return undefined;
  }
  
  // Resolve state file path
  // Try workspace dir first, then scan subdirectories for projects
  let stateFilePath: string | undefined;
  const workspaceDir = context.workspaceDir || "/root/.openclaw/workspace";
  
  // 1. Check --project argument
  const projectMatch = content.match(/--project\s+(\S+)/);
  if (projectMatch) {
    const projectPath = path.join(workspaceDir, projectMatch[1], ".harness", "HARNESS-STATE.md");
    if (fs.existsSync(projectPath)) {
      stateFilePath = projectPath;
    }
  }
  
  // 2. Check workspace/.harness/
  if (!stateFilePath) {
    const directPath = path.join(workspaceDir, ".harness", "HARNESS-STATE.md");
    if (fs.existsSync(directPath)) {
      stateFilePath = directPath;
    }
  }
  
  // 3. Auto-scan subdirectories for .harness/HARNESS-STATE.md
  if (!stateFilePath) {
    try {
      const dirs = fs.readdirSync(workspaceDir, { withFileTypes: true });
      for (const dir of dirs) {
        if (dir.isDirectory() && !dir.name.startsWith(".") && dir.name !== "node_modules") {
          const projectStatePath = path.join(workspaceDir, dir.name, ".harness", "HARNESS-STATE.md");
          if (fs.existsSync(projectStatePath)) {
            stateFilePath = projectStatePath;
            console.log(`[harness-guard] Auto-detected project: ${dir.name}`);
            break;
          }
        }
      }
    } catch (err) {
      console.error(`[harness-guard] Failed to scan workspace:`, err);
    }
  }
  
  // State file not found
  if (!stateFilePath) {
    console.log(`[harness-guard] State file not found in workspace: ${workspaceDir}`);
    return {
      handled: true,
      text: `❌ Harness 未初始化，请先执行 \`/harness-${phaseOrder[0]}\` 创建开发计划\n\n提示：可在项目目录下执行，或使用 \`/harness-execute --project <项目名>\``,
    };
  }
  
  // Read and parse state
  let stateContent: string;
  try {
    stateContent = fs.readFileSync(stateFilePath, "utf-8");
  } catch (err) {
    console.error(`[harness-guard] Failed to read state file:`, err);
    return {
      handled: true,
      text: `❌ 无法读取 Harness 状态文件: ${stateFilePath}`,
    };
  }
  
  const state = parseState(stateContent);
  console.log(`[harness-guard] Current state:`, state);
  
  // Validate transition（守卫核心，按守卫清单顺序校验）
  const validation = validateTransition(
    state.current_phase,
    state.phase_status,
    phase as Phase,
    phaseOrder
  );
  
  if (!validation.valid) {
    console.log(`[harness-guard] Transition blocked:`, validation.error);
    return {
      handled: true,
      text: `❌ ${validation.error}`,
    };
  }
  
  // Transition allowed
  console.log(`[harness-guard] Transition allowed to ${phase}`);
  return undefined;
}

// Export types
export type { HarnessState, Phase, PhaseStatus };
