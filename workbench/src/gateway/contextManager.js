/**
 * 上下文管理器 (Context Manager)
 *
 * 负责管理对话上下文，包括：
 * - 对话历史管理
 * - 记忆检索与注入
 * - 环境信息收集
 * - 项目上下文感知
 *
 * 这对应 WorkBuddy 中的：
 * - conversation_history 管理
 * - 三层记忆系统（云端/用户级/工作区）
 * - 环境上下文注入（OS/Shell/IDE/工作目录）
 * - 项目文件结构感知
 */

import { getDB } from '../db/connection.js';
import { config } from '../config/index.js';
import { randomUUID } from 'crypto';

// ========== 环境信息 ==========

/**
 * 收集当前运行环境信息
 * 对应 WorkBuddy 的 <user_info> 注入
 */
export function getEnvironmentContext() {
  return {
    os: process.platform,
    nodeVersion: process.version,
    timestamp: new Date().toISOString(),
    workingDirectory: config.paths.root,
    config: {
      llmModel: config.llm.model,
      enableExpertRouting: config.gateway.enableExpertRouting,
      enableKnowledgeRetrieval: config.gateway.enableKnowledgeRetrieval,
    },
  };
}

// ========== 对话历史管理 ==========

/**
 * 创建新会话
 */
export function createConversation(title = '新对话', expertId = null, model = null) {
  const db = getDB();
  const id = randomUUID();
  db.prepare(`
    INSERT INTO conversations (id, title, expert_id, model)
    VALUES (?, ?, ?, ?)
  `).run(id, title, expertId, model || config.llm.model);
  return { id, title, expert_id: expertId, model: model || config.llm.model };
}

/**
 * 获取对话历史消息
 * @param {string} conversationId
 * @param {number} limit - 最大返回消息数
 * @returns {Array} 消息列表
 */
export function getConversationHistory(conversationId, limit = config.gateway.maxHistoryMessages) {
  const db = getDB();
  const rows = db.prepare(`
    SELECT id, role, content, metadata, created_at
    FROM messages
    WHERE conversation_id = ?
    ORDER BY created_at ASC
    LIMIT ?
  `).all(conversationId, limit);

  return rows.map(row => ({
    role: row.role,
    content: row.content,
    metadata: row.metadata ? JSON.parse(row.metadata) : null,
  }));
}

/**
 * 保存消息到数据库
 */
export function saveMessage(conversationId, role, content, metadata = null) {
  const db = getDB();
  const id = randomUUID();
  db.prepare(`
    INSERT INTO messages (id, conversation_id, role, content, metadata)
    VALUES (?, ?, ?, ?, ?)
  `).run(id, conversationId, role, content, metadata ? JSON.stringify(metadata) : null);

  // 更新会话的最后修改时间
  db.prepare(`UPDATE conversations SET updated_at = datetime('now') WHERE id = ?`)
    .run(conversationId);

  return { id, conversation_id: conversationId, role, content, metadata };
}

/**
 * 获取所有会话列表
 */
export function listConversations(limit = 50) {
  const db = getDB();
  return db.prepare(`
    SELECT c.*, e.name as expert_name,
      (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) as message_count
    FROM conversations c
    LEFT JOIN experts e ON c.expert_id = e.id
    ORDER BY c.updated_at DESC
    LIMIT ?
  `).all(limit);
}

/**
 * 删除会话（级联删除消息）
 */
export function deleteConversation(conversationId) {
  const db = getDB();
  db.prepare('DELETE FROM messages WHERE conversation_id = ?').run(conversationId);
  db.prepare('DELETE FROM conversations WHERE id = ?').run(conversationId);
}

// ========== 记忆系统 ==========

/**
 * 写入记忆
 * @param {string} scope - 'user' | 'workspace'
 * @param {string} content - 记忆内容
 * @param {string} category - 分类
 */
export function writeMemory(scope, content, category = 'fact') {
  const db = getDB();
  const id = randomUUID();
  db.prepare(`
    INSERT INTO memories (id, scope, category, content)
    VALUES (?, ?, ?, ?)
  `).run(id, scope, category, content);
  return { id, scope, category, content };
}

/**
 * 检索记忆
 * @param {string} scope - 检索范围
 * @param {string} query - 检索关键词（简单 LIKE 搜索）
 * @param {number} limit
 */
export function retrieveMemories(scope = null, query = null, limit = 10) {
  const db = getDB();
  let sql = `SELECT id, scope, category, content, created_at FROM memories WHERE 1=1`;
  const params = [];

  if (scope) {
    sql += ` AND scope = ?`;
    params.push(scope);
  }
  if (query) {
    sql += ` AND content LIKE ?`;
    params.push(`%${query}%`);
  }
  sql += ` ORDER BY created_at DESC LIMIT ?`;
  params.push(limit);

  return db.prepare(sql).all(...params);
}

/**
 * 获取用户偏好记忆
 */
export function getUserPreferences() {
  return retrieveMemories('user', null, 20);
}

/**
 * 获取工作区记忆
 */
export function getWorkspaceMemories(query = null, limit = 10) {
  return retrieveMemories('workspace', query, limit);
}

// ========== 上下文组装 ==========

/**
 * 组装完整上下文
 * 这是发送给 PromptEnhancer 的原始上下文数据
 *
 * @param {string} conversationId - 会话ID
 * @param {object} options - 选项
 * @param {boolean} options.includeMemory - 是否包含记忆
 * @param {boolean} options.includeEnvironment - 是否包含环境信息
 * @returns {object} 完整上下文对象
 */
export function assembleContext(conversationId, options = {}) {
  const {
    includeMemory = true,
    includeEnvironment = true,
  } = options;

  const context = {
    conversation: null,
    history: [],
    memories: {
      user: [],
      workspace: [],
    },
    environment: null,
  };

  // 获取会话信息
  if (conversationId) {
    const db = getDB();
    const conv = db.prepare(`
      SELECT c.*, e.name as expert_name, e.system_prompt as expert_prompt,
             e.model as expert_model, e.temperature as expert_temperature
      FROM conversations c
      LEFT JOIN experts e ON c.expert_id = e.id
      WHERE c.id = ?
    `).get(conversationId);

    if (conv) {
      context.conversation = conv;
      context.history = getConversationHistory(conversationId);
    }
  }

  // 获取记忆
  if (includeMemory) {
    context.memories.user = getUserPreferences();
    context.memories.workspace = getWorkspaceMemories(null, 5);
  }

  // 获取环境信息
  if (includeEnvironment) {
    context.environment = getEnvironmentContext();
  }

  return context;
}
