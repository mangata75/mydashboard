/** Single automatic injection point. Keep writes and scheduling in the main plugin. */
import {candidates, compose, isSmallTalk, scopeFor} from "../recall-policy.js";

import fs from "node:fs/promises";
import path from "node:path";
import type { MemoryTdaiConfig } from "../config.js";
import { currentContext } from "../store/derived-memory.js";
import type { VectorStore } from "../store/vector-store.js";
import type { EmbeddingService } from "../store/embedding.js";
import { sanitizeText } from "../utils/sanitize.js";

/**
 * [P0-3] Extract ALL sections with the given name from scene block content.
 *
 * Bug fix: some scene files (161KB/162KB) contain DUPLICATE `## 用户核心特征`
 * headers (2-3 occurrences). The old implementation only took the first
 * occurrence → later core features were silently dropped. This version finds
 * every occurrence and merges them (deduplicated by exact line block), so no
 * content is lost.
 *
 * Returns the merged content (empty string if no section found).
 */
function extractSection(content: string, sectionName: string): string {
  // Find ALL occurrences of the section header
  const headerRegex = new RegExp(`^## ${sectionName}`, "gm");
  const matches: Array<{ index: number; len: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = headerRegex.exec(content)) !== null) {
    matches.push({ index: m.index, len: m[0].length });
  }
  if (matches.length === 0) return "";

  // Collect content of each occurrence (from its header to the next ## header)
  const parts: string[] = [];
  for (let i = 0; i < matches.length; i++) {
    const startIndex = matches[i].index;
    const headerLen = matches[i].len;
    // Next `## ` header after this one (any section name)
    const nextHeaderRegex = /\n## /g;
    nextHeaderRegex.lastIndex = startIndex + headerLen;
    const nextMatch = nextHeaderRegex.exec(content);
    const endIndex = nextMatch ? nextMatch.index : content.length;

    const sectionContent = content.substring(startIndex, endIndex);
    const lines = sectionContent.split("\n");
    const body = lines.slice(1).join("\n").trim();
    if (body) parts.push(body);
  }

  if (parts.length === 0) return "";

  // Deduplicate identical blocks (exact match) while preserving order
  const seen = new Set<string>();
  const uniqueParts: string[] = [];
  for (const p of parts) {
    if (!seen.has(p)) {
      seen.add(p);
      uniqueParts.push(p);
    }
  }

  return uniqueParts.join("\n\n");
}

/**
 * [A1+A3+C] L2 injection: top-k scene selection by heat + keyword relevance,
 * then per-section truncation to control injection size.
 *
 * A3: Only process top-K scenes (by heat + keyword match) instead of all 12 files.
 * A1: Truncate each merged section to a hard char limit.
 * C: 用户偏好 limit reduced (persona Chapter 3 already covers core preferences → dedup).
 *
 * Limits (chars per section after merge):
 *   核心特征: ≤ 300, 用户偏好: ≤ 200, 隐性信号: ≤ 300
 */
const L2_LIMITS = { core: 300, pref: 200, implicit: 300 };
const L2_TOP_K = 3;

/**
 * Time-curve decay for L2 scene heat (half-life model).
 *
 * Cumulative heat only grows (UPDATE +1 / MERGE sum+1) — it reflects total
 * lifetime activity, not current relevance. Multiplying by a half-life decay
 * converts it into a "recent activity" weight, so a low-heat but freshly-active
 * scene can challenge a stale high-heat scene in top-K selection (mitigates the
 * L2 马太效应 blind spot).
 *
 *   score = heat * 0.5^(ageDays / halfLifeDays)
 *
 * @param heat - cumulative heat stored in scene META / scene_index
 * @param updated - ISO timestamp of last scene update; missing/invalid → no decay
 * @param halfLifeDays - half-life in days (default 15)
 * @param now - current epoch ms (injectable for tests)
 */
export function applyHeatDecay(heat: number, updated: string | undefined, halfLifeDays: number = 15, now: number = Date.now()): number {
  if (!updated || heat <= 0) return heat;
  const updatedMs = new Date(updated).getTime();
  if (Number.isNaN(updatedMs)) return heat;
  const ageDays = (now - updatedMs) / 86400000;
  if (ageDays <= 0) return heat; // future-dated or updated just now → keep full heat
  return heat * Math.pow(0.5, ageDays / halfLifeDays);
}

export async function extractL2FromSceneBlocks(dataDir: string, userText?: string, l2HeatHalfLifeDays: number = 15, agentId: string = "main"): Promise<string> {
  // L2 隔离：主 agent(main) 读全局 scene_blocks/；专家 agent 读 scene_blocks/<agentId>/（2026-09-04 D1/D2 隔离改造）
  const blocksDir = agentId === "main"
    ? path.join(dataDir, "scene_blocks")
    : path.join(dataDir, "scene_blocks", agentId);

  // 1. Read scene_index.json for heat values + summaries (A3: ranking)
  interface SceneIdxEntry { filename: string; heat: number; summary: string; updated?: string; }
  let sceneIndex: SceneIdxEntry[] = [];
  try {
    const idxRaw = await fs.readFile(path.join(dataDir, ".metadata", "scene_index.json"), "utf-8");
    sceneIndex = JSON.parse(idxRaw);
  } catch {
    // No index file → fallback to all files
  }

  let targetFiles: string[];

  if (sceneIndex.length > 0) {
    // 2. A3: Rank scenes by heat + keyword relevance to userText
    const userKeywords = userText
      ? userText.toLowerCase().split(/[\s,，。、；;:?？!！()（）]+/).filter(w => w.length >= 2)
      : [];

    const scored = sceneIndex.map(e => {
      // 时间曲线降权: 累计 heat × 半衰期衰减 → 近期活跃度权重
      let score = applyHeatDecay(e.heat || 0, e.updated, l2HeatHalfLifeDays);
      if (userKeywords.length > 0) {
        const sumLower = (e.summary || "").toLowerCase();
        const nameLower = (e.filename || "").toLowerCase();
        for (const kw of userKeywords) {
          if (sumLower.includes(kw) || nameLower.includes(kw)) score += 50;
        }
      }
      return { filename: e.filename, score };
    });
    scored.sort((a, b) => b.score - a.score);
    targetFiles = scored.slice(0, L2_TOP_K).map(e => e.filename);
  } else {
    // Fallback: process all md files
    try {
      const allFiles = await fs.readdir(blocksDir);
      targetFiles = allFiles.filter(f => f.endsWith(".md"));
    } catch {
      return "";
    }
  }

  // 3. Extract sections from target files only (A3: top-k instead of all)
  let mergedCoreFeatures = "";
  let mergedPreferences = "";
  let mergedImplicitSignals = "";

  for (const file of targetFiles) {
    try {
      const content = await fs.readFile(path.join(blocksDir, file), "utf-8");
      const contentWithoutMeta = content.replace(/-----META-START-----[\s\S]*?-----META-END-----/, "").trim();

      const coreFeatures = extractSection(contentWithoutMeta, "用户核心特征");
      const preferences = extractSection(contentWithoutMeta, "用户偏好");
      const implicitSignals = extractSection(contentWithoutMeta, "隐性信号");

      if (coreFeatures) mergedCoreFeatures += (mergedCoreFeatures ? "\n\n" : "") + coreFeatures;
      if (preferences) mergedPreferences += (mergedPreferences ? "\n\n" : "") + preferences;
      if (implicitSignals) mergedImplicitSignals += (mergedImplicitSignals ? "\n\n" : "") + implicitSignals;
    } catch {
      // Skip unreadable files
    }
  }

  // Keep whole lines. The coordinator applies the final byte budget.
  const truncateSection = (text: string, limit: number): string => {
    if (text.length <= limit) return text;
    return text.split(/\r?\n/).filter(line => line.length <= limit).slice(0,12).join("\n");
  };

  const sections: string[] = [];
  if (mergedCoreFeatures) {
    sections.push(`## 核心特征\n${truncateSection(mergedCoreFeatures, L2_LIMITS.core)}`);
  }
  if (mergedPreferences) {
    sections.push(`## 用户偏好\n${truncateSection(mergedPreferences, L2_LIMITS.pref)}`);
  }
  if (mergedImplicitSignals) {
    sections.push(`## 隐性信号\n${truncateSection(mergedImplicitSignals, L2_LIMITS.implicit)}`);
  }

  return sections.join("\n\n");
}

interface Logger {
  debug?: (message: string) => void;
  info: (message: string) => void;
  warn: (message: string) => void;
  error: (message: string) => void;
}

export interface RecallResult {
  /** Injected before user message (prepended to the user's prompt text by openclaw) */
  prependContext?: string;
  /** Appended to system prompt (all memory context: persona, scene navigation) */
  appendSystemContext?: string;
}

export async function performAutoRecall(params: {
  userText: string;
  actorId: string;
  sessionKey: string;
  cfg: MemoryTdaiConfig;
  pluginDataDir: string;
  logger?: Logger;
  vectorStore?: VectorStore;
  embeddingService?: EmbeddingService;
}): Promise<RecallResult | undefined> {

  const {pluginDataDir,logger} = params;
  const userText = sanitizeText(params.userText || "").trim().slice(-1500);
  if (!userText || isSmallTalk(userText)) return;
  const scope = scopeFor(params.sessionKey);
  if (!scope.session) return;
  const rows = await candidates(userText,scope);
  let scene = "", persona = "";
  try {
    if (!rows.some(r => r.source === "time_window") && !/昨天|昨日|上周|前天/.test(userText)) {
      ({scene,persona} = currentContext(pluginDataDir,scope,userText,rows));
    }
  } catch {
    // Never fall back to a stale unscoped profile or retry in the foreground.
    logger?.warn("[tdai-v52] derived read unavailable; using scoped evidence only");
  }
  const appendSystemContext = compose(userText,scope,rows,persona,scene);
  logger?.info("[tdai-v52] injection candidates="+rows.length+" l2="+Number(!!scene)+
    " l3="+Number(!!persona)+" bytes="+Buffer.byteLength(appendSystemContext));
  return appendSystemContext ? {appendSystemContext} : undefined;
}
