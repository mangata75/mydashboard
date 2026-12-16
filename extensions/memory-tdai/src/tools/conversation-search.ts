/**
 * conversation_search tool: Agent-callable tool for searching L0 conversation records.
 *
 * 2026-04-08 重大变更：
 * - 检索源从 L0 单条消息改为 Q-A 配对 (qa_pairs)
 * - 不再检索 l0_vec，只检索 qa_vec
 * - 返回格式改为 Q-A 配对
 *
 * Supports three search strategies with automatic degradation:
 *   1. **hybrid** (default) — FTS5 keyword + vector embedding in parallel,
 *      merged via Reciprocal Rank Fusion (RRF).
 *   2. **embedding** — pure vector similarity (when FTS5 is unavailable).
 *   3. **fts** — pure FTS5 keyword search (when embedding is unavailable).
 *
 * The tool is registered via `api.registerTool()` in index.ts.
 */

import type { VectorStore } from "../store/vector-store.js";
import { buildFtsQuery } from "../store/vector-store.js";
import type { EmbeddingService } from "../store/embedding.js";
import { isPollutedReply } from "../utils/sanitize.js";

// ============================
// Types
// ============================

interface Logger {
  debug?: (message: string) => void;
  info: (message: string) => void;
  warn?: (message: string) => void;
  error?: (message: string) => void;
}

export interface ConversationSearchResultItem {
  id: string;
  session_key: string;
  /** Q-A 配对内容 */
  question: string;
  answer: string;
  /** 合并后的完整内容 */
  content: string;
  score: number;
  created_at: string;
}

export interface ConversationSearchResult {
  results: ConversationSearchResultItem[];
  total: number;
  /** Actual search strategy used: "hybrid", "embedding", "fts", or "none". */
  strategy: string;
  /** Optional message, e.g. when embedding is not configured. */
  message?: string;
}

const TAG = "[memory-tdai][tdai_conversation_search]";

/** Standard RRF constant from the original RRF paper. */
const RRF_K = 60;

/**
 * Merge multiple ranked lists via Reciprocal Rank Fusion.
 */
function rrfMerge(...lists: ConversationSearchResultItem[][]): ConversationSearchResultItem[] {
  const map = new Map<string, { item: ConversationSearchResultItem; rrfScore: number }>();

  for (const list of lists) {
    for (let rank = 0; rank < list.length; rank++) {
      const item = list[rank];
      const score = 1 / (RRF_K + rank + 1);
      const existing = map.get(item.id);
      if (existing) {
        existing.rrfScore += score;
      } else {
        map.set(item.id, { item, rrfScore: score });
      }
    }
  }

  return [...map.values()]
    .sort((a, b) => b.rrfScore - a.rrfScore)
    .map(({ item, rrfScore }) => ({ ...item, score: rrfScore }));
}

// ============================
// Search implementation
// ============================

export async function executeConversationSearch(params: {
  query: string;
  limit: number;
  sessionKey?: string;
  vectorStore?: VectorStore;
  embeddingService?: EmbeddingService;
  logger?: Logger;
}): Promise<ConversationSearchResult> {
  const {
    query,
    limit,
    sessionKey: sessionFilter,
    vectorStore,
    embeddingService,
    logger,
  } = params;

  logger?.debug?.(
    `${TAG} CALLED (QA-mode with orphan fallback): query="${query.slice(0, 100)}", limit=${limit}, ` +
    `sessionFilter=${sessionFilter ?? "(none)"}, ` +
    `vectorStore=${vectorStore ? "available" : "UNAVAILABLE"}, ` +
    `embeddingService=${embeddingService ? "available" : "UNAVAILABLE"}`,
  );

  if (!query || query.trim().length === 0) {
    logger?.debug?.(`${TAG} Empty query, returning empty`);
    return { results: [], total: 0, strategy: "none" };
  }

  if (!vectorStore) {
    logger?.warn?.(`${TAG} VectorStore not available`);
    return { results: [], total: 0, strategy: "none" };
  }

  // ── Determine available capabilities ──
  const hasEmbedding = !!embeddingService;

  if (!hasEmbedding) {
    logger?.warn?.(`${TAG} EmbeddingService not available — QA search requires embedding`);
    return {
      results: [],
      total: 0,
      strategy: "none",
      message:
        "Embedding service is not configured. " +
        "QA pair search requires an embedding provider. " +
        "Please configure an embedding provider in the embedding.provider setting.",
    };
  }

  // ── Over-retrieve for later filtering ──
  const candidateK = sessionFilter ? limit * 4 : limit * 3;

  try {
    logger?.debug?.(`${TAG} [QA-search] Generating query embedding...`);
    const queryEmbedding = await embeddingService.embed(query);
    logger?.debug?.(
      `${TAG} [QA-search] Embedding OK, dims=${queryEmbedding.length}, searching top-${candidateK} QA pairs...`,
    );

    // ── Step 1: 检索 Q-A 配对向量（主要检索源）──
    const qaResults = vectorStore.searchQa(queryEmbedding, candidateK);
    logger?.debug?.(`${TAG} [QA-search] Found ${qaResults.length} QA pair candidates`);

    const qaItems: ConversationSearchResultItem[] = [];
    for (const { qa_id, distance } of qaResults) {
      const qa = vectorStore.getQa(qa_id);
      if (!qa) continue;
      // 确认态/污染态 QA 不进手动搜索（2026-09-01：防 agent 捞到污染乱码）
      if (qa.status === "ack") continue;
      if (isPollutedReply(qa.answer) || isPollutedReply(qa.question)) continue;

      qaItems.push({
        id: qa_id,
        session_key: qa.session_key,
        question: qa.question,
        answer: qa.answer,
        content: qa.combined_text,
        score: 1.0 - distance,
        created_at: qa.created_at,
      });
    }

    logger?.debug?.(`${TAG} [QA-search] Loaded ${qaItems.length} QA pairs with metadata`);

    // ── Step 2: 如果 QA 结果不足，降级到 orphan_messages ──
    let orphanItems: ConversationSearchResultItem[] = [];
    const qaCount = qaItems.length;
    const needMore = limit - qaCount;

    if (needMore > 0) {
      logger?.debug?.(`${TAG} [Orphan-search] QA results insufficient (${qaCount}/${limit}), searching orphan messages...`);
      const orphanResults = vectorStore.searchOrphan(queryEmbedding, needMore * 2);
      logger?.debug?.(`${TAG} [Orphan-search] Found ${orphanResults.length} orphan candidates`);

      for (const { id, distance } of orphanResults) {
        const orphan = vectorStore.getOrphan(id);
        if (!orphan) continue;

        orphanItems.push({
          id,
          session_key: orphan.session_key,
          question: "", // orphan 没有 question/answer 区分
          answer: orphan.content,
          content: `[${orphan.role}] ${orphan.content} (source: ${orphan.source})`,
          score: (1.0 - distance) * 0.8, // orphan 结果降低权重
          created_at: orphan.created_at,
        });
      }

      logger?.debug?.(`${TAG} [Orphan-search] Loaded ${orphanItems.length} orphan messages`);
    }

    // ── 合并结果 ──
    let results = [...qaItems, ...orphanItems];

    // ── Apply session key filter ──
    if (sessionFilter) {
      const preFilterCount = results.length;
      results = results.filter((r) => r.session_key === sessionFilter);
      logger?.debug?.(`${TAG} After session filter "${sessionFilter}": ${results.length}/${preFilterCount}`);
    }

    // ── Trim to requested limit ──
    const trimmed = results.slice(0, limit);

    const strategy = orphanItems.length > 0 ? "qa+orphan" : "embedding";
    logger?.debug?.(
      `${TAG} RESULT (strategy=${strategy}): returning ${trimmed.length} results ` +
      `(QA: ${qaItems.length}, Orphan: ${orphanItems.length}) ` +
      `(scores: [${trimmed.map((r) => r.score.toFixed(3)).join(", ")}])`,
    );

    return {
      results: trimmed,
      total: trimmed.length,
      strategy,
    };
  } catch (err) {
    logger?.warn?.(
      `${TAG} [QA-search] Failed: ${err instanceof Error ? err.message : String(err)}`,
    );
    return {
      results: [],
      total: 0,
      strategy: "none",
      message: "QA search failed: " + (err instanceof Error ? err.message : String(err)),
    };
  }
}

// ============================
// Tool response formatter
// ============================

export function formatConversationSearchResponse(result: ConversationSearchResult): string {
  if (result.message) {
    return result.message;
  }
  if (result.results.length === 0) {
    return "No matching Q-A pairs found.";
  }

  const lines: string[] = [
    `Found ${result.total} matching Q-A pair(s):`,
    "",
  ];

  for (const item of result.results) {
    const scoreStr = typeof item.score === "number" ? ` (score: ${item.score.toFixed(3)})` : "";
    const dateStr = item.created_at ? ` [${item.created_at}]` : "";
    lines.push(`---`);
    lines.push(`**Q-A Pair** Session: ${item.session_key}${dateStr}${scoreStr}`);
    lines.push("");
    lines.push(`**Q:** ${item.question}`);
    lines.push("");
    lines.push(`**A:** ${item.answer}`);
    lines.push("");
  }

  return lines.join("\n");
}
