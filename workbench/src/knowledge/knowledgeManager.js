/**
 * 知识库管理器 (Knowledge Manager)
 *
 * 负责文档的完整生命周期管理：
 * - 创建文档 (createDocument)
 * - 更新文档 (updateDocument)
 * - 删除文档 (deleteDocument)
 * - 查询文档 (getDocument / listDocuments)
 * - 自动索引（创建/更新文档时自动触发索引构建）
 *
 * 对应 WorkBuddy 的知识库系统管理功能
 */

import { getDB } from '../db/connection.js';
import { indexDocument } from './indexer.js';
import { randomUUID } from 'crypto';

/**
 * 创建知识文档
 *
 * @param {object} params
 * @param {string} params.title - 文档标题
 * @param {string} params.content - 文档内容
 * @param {string} params.source - 来源类型
 * @param {string} params.sourceUrl - 来源URL
 * @param {string} params.category - 分类
 * @param {string[]} params.tags - 标签
 * @returns {object} 创建的文档
 */
export function createDocument(params) {
  const db = getDB();
  const {
    title,
    content,
    source = 'manual',
    sourceUrl = null,
    category = '未分类',
    tags = [],
  } = params;

  if (!title || title.trim().length === 0) {
    throw new Error('文档标题不能为空');
  }
  if (!content || content.trim().length === 0) {
    throw new Error('文档内容不能为空');
  }

  const id = randomUUID();
  const wordCount = content.length;

  db.prepare(`
    INSERT INTO knowledge_documents (id, title, source, source_url, category, tags, content, word_count)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, title, source, sourceUrl, category, JSON.stringify(tags), content, wordCount);

  // 自动构建索引
  const chunkCount = indexDocument(id, content);

  return getDocumentById(id);
}

/**
 * 根据 ID 获取文档（不含内容可选）
 */
export function getDocumentById(id, includeContent = true) {
  const db = getDB();
  const doc = db.prepare('SELECT * FROM knowledge_documents WHERE id = ?').get(id);
  if (!doc) return null;

  const result = {
    id: doc.id,
    title: doc.title,
    source: doc.source,
    sourceUrl: doc.source_url,
    category: doc.category,
    tags: doc.tags ? JSON.parse(doc.tags) : [],
    wordCount: doc.word_count,
    isActive: doc.is_active === 1,
    createdAt: doc.created_at,
    updatedAt: doc.updated_at,
  };

  if (includeContent) {
    result.content = doc.content;
  }

  // 获取块数
  const chunkInfo = db.prepare('SELECT COUNT(*) as count FROM knowledge_chunks WHERE document_id = ?').get(id);
  result.chunkCount = chunkInfo.count;

  return result;
}

/**
 * 获取文档列表
 * @param {object} options - 过滤选项
 * @param {string} options.category - 分类过滤
 * @param {string} options.tag - 标签过滤
 * @param {boolean} options.includeInactive - 是否包含不活跃文档
 * @param {number} options.limit
 */
export function listDocuments(options = {}) {
  const db = getDB();
  const {
    category = null,
    tag = null,
    includeInactive = false,
    limit = 100,
  } = options;

  let sql = `SELECT * FROM knowledge_documents`;
  const params = [];
  const conditions = [];

  if (!includeInactive) {
    conditions.push('is_active = 1');
  }
  if (category) {
    conditions.push('category = ?');
    params.push(category);
  }
  if (tag) {
    conditions.push('tags LIKE ?');
    params.push(`%"${tag}"%`);
  }

  if (conditions.length > 0) {
    sql += ' WHERE ' + conditions.join(' AND ');
  }
  sql += ' ORDER BY updated_at DESC LIMIT ?';
  params.push(limit);

  const docs = db.prepare(sql).all(...params);
  return docs.map(doc => ({
    id: doc.id,
    title: doc.title,
    source: doc.source,
    sourceUrl: doc.source_url,
    category: doc.category,
    tags: doc.tags ? JSON.parse(doc.tags) : [],
    wordCount: doc.word_count,
    isActive: doc.is_active === 1,
    createdAt: doc.created_at,
    updatedAt: doc.updated_at,
  }));
}

/**
 * 更新文档（内容变更时自动重建索引）
 */
export function updateDocument(id, updates) {
  const db = getDB();
  const doc = db.prepare('SELECT * FROM knowledge_documents WHERE id = ?').get(id);
  if (!doc) throw new Error(`文档 ${id} 不存在`);

  const fields = [];
  const params = [];

  const allowedFields = ['title', 'source', 'source_url', 'category'];
  for (const field of allowedFields) {
    if (updates[field] !== undefined) {
      const dbField = field === 'source_url' ? 'source_url' : field;
      fields.push(`${dbField} = ?`);
      params.push(updates[field]);
    }
  }

  if (updates.tags !== undefined) {
    fields.push('tags = ?');
    params.push(JSON.stringify(updates.tags));
  }

  let contentChanged = false;
  if (updates.content !== undefined && updates.content !== doc.content) {
    fields.push('content = ?');
    params.push(updates.content);
    fields.push('word_count = ?');
    params.push(updates.content.length);
    contentChanged = true;
  }

  if (updates.isActive !== undefined) {
    fields.push('is_active = ?');
    params.push(updates.isActive ? 1 : 0);
  }

  if (fields.length === 0) return getDocumentById(id);

  fields.push("updated_at = datetime('now')");
  params.push(id);

  db.prepare(`UPDATE knowledge_documents SET ${fields.join(', ')} WHERE id = ?`).run(...params);

  // 如果内容变更，重建索引
  if (contentChanged) {
    const updatedDoc = db.prepare('SELECT content FROM knowledge_documents WHERE id = ?').get(id);
    indexDocument(id, updatedDoc.content);
  }

  return getDocumentById(id);
}

/**
 * 删除文档（级联删除索引）
 */
export function deleteDocument(id) {
  const db = getDB();
  // 删除索引块（会级联删除倒排索引项）
  db.prepare('DELETE FROM knowledge_chunks WHERE document_id = ?').run(id);
  db.prepare('DELETE FROM knowledge_documents WHERE id = ?').run(id);
  return { id, deleted: true };
}

/**
 * 获取所有分类列表
 */
export function getCategories() {
  const db = getDB();
  return db.prepare(`
    SELECT category, COUNT(*) as count
    FROM knowledge_documents WHERE is_active = 1
    GROUP BY category ORDER BY count DESC
  `).all();
}

/**
 * 获取所有标签列表
 */
export function getAllTags() {
  const db = getDB();
  const docs = db.prepare('SELECT tags FROM knowledge_documents WHERE is_active = 1 AND tags IS NOT NULL').all();
  const tagSet = new Set();
  for (const doc of docs) {
    try {
      const tags = JSON.parse(doc.tags);
      for (const tag of tags) {
        tagSet.add(tag);
      }
    } catch {}
  }
  return Array.from(tagSet).sort();
}
