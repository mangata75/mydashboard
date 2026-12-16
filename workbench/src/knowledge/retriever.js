/**
 * 知识库检索器 (Retriever)
 *
 * 负责：
 * 1. 关键词提取（从用户查询中）
 * 2. 倒排索引查询
 * 3. 相关度评分
 * 4. 结果排序和过滤
 *
 * 检索流程：
 * 1. 从用户查询中提取关键词
 * 2. 在倒排索引中查找匹配的块
 * 3. 累加 TF-IDF 分数
 * 4. 按分数排序
 * 5. 过滤低分结果
 * 6. 返回检索结果（含原文和来源信息）
 */

import { getDB } from '../db/connection.js';
import { config } from '../config/index.js';
import { extractKeywords } from './indexer.js';

/**
 * 检索知识库
 *
 * @param {string} query - 查询文本
 * @param {number} limit - 返回最大结果数
 * @param {string|null} category - 限制分类
 * @returns {Array} 检索结果列表
 */
export function searchKnowledge(query, limit = null, category = null) {
  const maxResults = limit || config.knowledge.maxRetrievalResults;
  const minScore = config.knowledge.minRelevanceScore;

  if (!query || query.trim().length === 0) return [];

  const db = getDB();

  // 1. 从查询中提取关键词
  const queryKeywords = extractKeywords(query);
  if (Object.keys(queryKeywords).length === 0) return [];

  // 2. 在倒排索引中查找匹配的块
  //    累加每个块的 TF-IDF 分数
  const chunkScores = new Map();  // chunkId → accumulatedScore

  // 构建占位符
  const keywords = Object.keys(queryKeywords);
  if (keywords.length === 0) return [];

  const placeholders = keywords.map(() => '?').join(',');

  let sql = `
    SELECT keyword, chunk_id, tfidf_score
    FROM knowledge_inverted_index
    WHERE keyword IN (${placeholders})
  `;
  const params = [...keywords];

  // 获取倒排索引条目
  const indexEntries = db.prepare(sql).all(...params);

  // 累加每个块的分数
  for (const entry of indexEntries) {
    // 查询关键词的权重作为乘数
    const queryWeight = queryKeywords[entry.keyword] || 0;
    const combinedScore = entry.tfidf_score * queryWeight;
    chunkScores.set(entry.chunk_id, (chunkScores.get(entry.chunk_id) || 0) + combinedScore);
  }

  if (chunkScores.size === 0) return [];

  // 3. 获取块内容并过滤
  const chunkIds = Array.from(chunkScores.keys());
  const chunkPlaceholders = chunkIds.map(() => '?').join(',');

  let chunkSql = `
    SELECT kc.id, kc.content, kc.document_id,
           kd.title as document_title, kd.category
    FROM knowledge_chunks kc
    JOIN knowledge_documents kd ON kc.document_id = kd.id
    WHERE kc.id IN (${chunkPlaceholders}) AND kd.is_active = 1
  `;
  const chunkParams = [...chunkIds];

  if (category) {
    chunkSql += ` AND kd.category = ?`;
    chunkParams.push(category);
  }

  const chunks = db.prepare(chunkSql).all(...chunkParams);

  // 4. 组装结果并排序
  const results = chunks.map(chunk => ({
    chunkId: chunk.id,
    documentId: chunk.document_id,
    documentTitle: chunk.document_title,
    category: chunk.category,
    content: chunk.content,
    score: chunkScores.get(chunk.id) || 0,
  }));

  // 按分数降序
  results.sort((a, b) => b.score - a.score);

  // 过滤低分结果
  const filtered = results.filter(r => r.score >= minScore);

  // 截断到最大数量
  return filtered.slice(0, maxResults);
}

/**
 * 检索知识库（返回格式化的上下文文本）
 * 用于注入到 Prompt Enhancer
 *
 * @param {string} query - 查询文本
 * @param {number} limit
 * @returns {Array} 检索结果（与 searchKnowledge 相同格式）
 */
export function retrieveForContext(query, limit = null) {
  return searchKnowledge(query, limit);
}

/**
 * 获取知识库统计信息
 */
export function getKnowledgeStats() {
  const db = getDB();
  const docStats = db.prepare(`
    SELECT
      COUNT(*) as total,
      COUNT(CASE WHEN is_active = 1 THEN 1 END) as active,
      SUM(word_count) as total_words
    FROM knowledge_documents
  `).get();

  const chunkCount = db.prepare('SELECT COUNT(*) as count FROM knowledge_chunks').get();
  const indexCount = db.prepare('SELECT COUNT(*) as count FROM knowledge_inverted_index').get();
  const categories = db.prepare(`
    SELECT category, COUNT(*) as count
    FROM knowledge_documents WHERE is_active = 1
    GROUP BY category ORDER BY count DESC
  `).all();

  return {
    documents: {
      total: docStats.total || 0,
      active: docStats.active || 0,
      totalWords: docStats.total_words || 0,
    },
    chunks: chunkCount.count,
    indexEntries: indexCount.count,
    categories,
  };
}
