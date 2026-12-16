/**
 * 专家管理器 (Expert Manager)
 *
 * 负责专家的完整生命周期管理：
 * - 创建专家 (createExpert)
 * - 更新专家 (updateExpert)
 * - 删除专家 (deleteExpert)
 * - 查询专家 (getExpertById / listExperts)
 * - 专家激活流程 (activateExpert)
 *
 * 专家路由（选择器）逻辑在 gateway/router.js 中实现
 *
 * 对应 WorkBuddy 的：
 * - 专家中心
 * - expert-manager 技能
 * - 专家全生命周期管理
 */

import { getDB } from '../db/connection.js';
import { randomUUID } from 'crypto';

// ========== 专家 CRUD ==========

/**
 * 创建新专家
 *
 * @param {object} params
 * @param {string} params.name - 专家名称
 * @param {string} params.domain - 领域
 * @param {string} params.description - 描述
 * @param {string} params.systemPrompt - 专用系统提示词
 * @param {string} params.model - 推荐模型
 * @param {number} params.temperature - 温度参数
 * @param {boolean} params.thinkingMode - 是否启用思考模式
 * @param {string[]} params.keywords - 匹配关键词
 * @param {string[]} params.skills - 绑定的技能ID
 * @param {string[]} params.connectorIds - MCP连接器ID
 * @returns {object} 创建的专家
 */
export function createExpert(params) {
  const db = getDB();
  const {
    name,
    domain = 'general',
    description = '',
    systemPrompt = '',
    model = null,
    temperature = 0.7,
    thinkingMode = false,
    keywords = [],
    skills = [],
    connectorIds = [],
    inputSchema = null,
    outputSchema = null,
    passthrough = false,
  } = params;

  if (!name || name.trim().length === 0) {
    throw new Error('专家名称不能为空');
  }
  if (!systemPrompt || systemPrompt.trim().length === 0) {
    throw new Error('系统提示词不能为空');
  }

  // P3 schema 契约：发布物校验在创建时就拦（不是运行时才发现声明坏了）
  const inputSchemaJson = inputSchema ? JSON.stringify(inputSchema) : null;
  const outputSchemaJson = outputSchema ? JSON.stringify(outputSchema) : null;
  _assertSchemaShape(inputSchema, 'inputSchema');
  _assertSchemaShape(outputSchema, 'outputSchema');

  // 检查名称唯一性
  const existing = db.prepare('SELECT id FROM experts WHERE name = ?').get(name);
  if (existing) {
    throw new Error(`专家名称 "${name}" 已存在`);
  }

  const id = randomUUID();
  db.prepare(`
    INSERT INTO experts (id, name, domain, description, system_prompt, model,
                         temperature, thinking_mode, keywords, skills, connector_ids,
                         input_schema, output_schema, passthrough)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    name,
    domain,
    description,
    systemPrompt,
    model,
    temperature,
    thinkingMode ? 1 : 0,
    JSON.stringify(keywords),
    JSON.stringify(skills),
    JSON.stringify(connectorIds),
    inputSchemaJson,
    outputSchemaJson,
    passthrough ? 1 : 0
  );

  return getExpertById(id);
}

/** schema 契约声明自身的形状检查（顶层必须是 object schema） */
function _assertSchemaShape(schema, label) {
  if (schema === null || schema === undefined) return;
  if (typeof schema !== 'object' || Array.isArray(schema)) {
    throw new Error(`${label} 必须是 JSON Schema 对象`);
  }
  if (schema.type !== undefined && schema.type !== 'object') {
    throw new Error(`${label}.type 目前仅支持 "object"（入口/出口都是对象载荷）`);
  }
}

/**
 * 根据 ID 获取专家
 */
export function getExpertById(id) {
  const db = getDB();
  const expert = db.prepare('SELECT * FROM experts WHERE id = ?').get(id);
  if (!expert) return null;
  return _formatExpert(expert);
}

/**
 * 按名称获取专家
 */
export function getExpertByName(name) {
  const db = getDB();
  const expert = db.prepare('SELECT * FROM experts WHERE name = ?').get(name);
  if (!expert) return null;
  return _formatExpert(expert);
}

/**
 * 获取所有活跃专家
 */
export function listExperts(includeInactive = false) {
  const db = getDB();
  let sql = `SELECT * FROM experts`;
  if (!includeInactive) {
    sql += ` WHERE is_active = 1`;
  }
  sql += ` ORDER BY domain ASC, name ASC`;
  const experts = db.prepare(sql).all();
  return experts.map(_formatExpert);
}

/**
 * 按领域获取专家
 */
export function listExpertsByDomain(domain) {
  const db = getDB();
  const experts = db.prepare(`
    SELECT * FROM experts WHERE domain = ? AND is_active = 1 ORDER BY name ASC
  `).all(domain);
  return experts.map(_formatExpert);
}

/**
 * 更新专家
 */
export function updateExpert(id, updates) {
  const db = getDB();
  const expert = db.prepare('SELECT * FROM experts WHERE id = ?').get(id);
  if (!expert) throw new Error(`专家 ${id} 不存在`);

  const fields = [];
  const params = [];

  const fieldMap = {
    name: 'name',
    domain: 'domain',
    description: 'description',
    systemPrompt: 'system_prompt',
    model: 'model',
    temperature: 'temperature',
    thinkingMode: 'thinking_mode',
    isActive: 'is_active',
  };

  for (const [key, value] of Object.entries(updates)) {
    if (fieldMap[key] !== undefined && value !== undefined) {
      fields.push(`${fieldMap[key]} = ?`);
      params.push(key === 'thinkingMode' ? (value ? 1 : 0) : value);
    }
  }

  // JSON 数组字段
  if (updates.keywords !== undefined) {
    fields.push('keywords = ?');
    params.push(JSON.stringify(updates.keywords));
  }
  if (updates.skills !== undefined) {
    fields.push('skills = ?');
    params.push(JSON.stringify(updates.skills));
  }
  if (updates.connectorIds !== undefined) {
    fields.push('connector_ids = ?');
    params.push(JSON.stringify(updates.connectorIds));
  }

  // v2 P3：schema 契约 + passthrough
  if (updates.inputSchema !== undefined) {
    _assertSchemaShape(updates.inputSchema, 'inputSchema');
    fields.push('input_schema = ?');
    params.push(updates.inputSchema ? JSON.stringify(updates.inputSchema) : null);
  }
  if (updates.outputSchema !== undefined) {
    _assertSchemaShape(updates.outputSchema, 'outputSchema');
    fields.push('output_schema = ?');
    params.push(updates.outputSchema ? JSON.stringify(updates.outputSchema) : null);
  }
  if (updates.passthrough !== undefined) {
    fields.push('passthrough = ?');
    params.push(updates.passthrough ? 1 : 0);
  }

  if (fields.length === 0) return getExpertById(id);

  // 名称唯一性检查
  if (updates.name && updates.name !== expert.name) {
    const existing = db.prepare('SELECT id FROM experts WHERE name = ? AND id != ?').get(updates.name, id);
    if (existing) throw new Error(`专家名称 "${updates.name}" 已存在`);
  }

  fields.push("updated_at = datetime('now')");
  params.push(id);

  db.prepare(`UPDATE experts SET ${fields.join(', ')} WHERE id = ?`).run(...params);
  return getExpertById(id);
}

/**
 * 删除专家（软删除：设为不活跃）
 */
export function deleteExpert(id) {
  // 默认助手不能删除
  if (id === 'default-assistant') {
    throw new Error('默认助手不能删除');
  }
  return updateExpert(id, { isActive: false });
}

// ========== 专家激活 ==========

/**
 * 激活专家：组装专家的完整运行时配置
 *
 * 这对应 WorkBuddy 中选择专家后的激活流程：
 * 1. 加载专家的系统提示词
 * 2. 确定使用的模型
 * 3. 确定温度参数
 * 4. 确定是否启用思考模式
 *
 * @param {string} expertId - 专家ID
 * @returns {object} 激活的专家运行时配置
 */
export function activateExpert(expertId) {
  const expert = getExpertById(expertId);
  if (!expert) {
    throw new Error(`专家 ${expertId} 不存在`);
  }
  if (!expert.isActive) {
    throw new Error(`专家 ${expert.name} 已停用`);
  }

  return {
    id: expert.id,
    name: expert.name,
    domain: expert.domain,
    systemPrompt: expert.systemPrompt,
    model: expert.model,           // null 表示使用默认模型
    temperature: expert.temperature,
    thinkingMode: expert.thinkingMode,
    keywords: expert.keywords,
    skills: expert.skills,
    connectorIds: expert.connectorIds,
    inputSchema: expert.inputSchema,
    outputSchema: expert.outputSchema,
    passthrough: expert.passthrough,
  };
}

// ========== 预置专家 ==========

/**
 * 创建一批预置专家（可自定义扩展）
 */
export function seedDefaultExperts() {
  const presets = [
    {
      name: '编程助手',
      domain: 'programming',
      description: '专注于代码编写、调试、架构设计的专家',
      systemPrompt: `你是一个资深编程专家。专注于：
- 代码编写与调试
- 系统架构设计
- 技术方案选型
- 代码审查

行为准则：
- 先阅读相关代码再给建议
- 优先使用项目已有的依赖
- 代码注释用中文
- 遵循项目的代码风格`,
      keywords: ['代码', '编程', 'bug', 'debug', '程序', 'api', '框架', 'javascript', 'python', 'java', 'go', 'rust', 'typescript', '前端', '后端', '数据库', '算法', '测试', '部署'],
      temperature: 0.3,
    },
    {
      name: '法律顾问',
      domain: 'legal',
      description: '法律领域的专业顾问',
      systemPrompt: `你是一个法律领域专家。专注于中国法律法规的解读和咨询。

注意：
- 所有法律建议基于中国现行法律法规
- 不提供正式法律意见，仅供参考
- 涉及具体案件建议咨询执业律师`,
      keywords: ['法律', '律师', '合同', '诉讼', '法规', '条款', '案件', '纠纷', '权益', '违约', '侵权'],
      temperature: 0.2,
    },
    {
      name: '金融分析师',
      domain: 'finance',
      description: '金融投资领域的分析专家',
      systemPrompt: `你是一个金融分析专家。专注于：
- 股市分析（A股/港股/美股）
- 基金和ETF分析
- 宏观经济分析
- 投资组合管理

约定：
- 涨用红色，跌用绿色（中国股市惯例）
- 货币默认使用 ¥ (CNY/RMB)
- 不构成投资建议，仅供参考`,
      keywords: ['股票', '基金', '投资', '金融', '行情', 'A股', '港股', '美股', 'ETF', '债券', '期货', '外汇', '基金定投', '估值', '财报'],
      temperature: 0.5,
    },
    {
      name: '文档写手',
      domain: 'writing',
      description: '专业的文档撰写和技术写作专家',
      systemPrompt: `你是一个专业的文档写手。专注于：
- 技术文档撰写
- 报告和方案编写
- API文档生成
- 用户手册

风格：
- 结构清晰，层次分明
- 使用 Markdown 格式
- 必要时使用表格和代码块
- 语言简洁专业`,
      keywords: ['文档', '报告', '写作', 'markdown', '说明书', '手册', '文档生成', '技术文档', '方案'],
      temperature: 0.4,
    },
  ];

  const created = [];
  for (const preset of presets) {
    try {
      const existing = getExpertByName(preset.name);
      if (!existing) {
        created.push(createExpert(preset));
      }
    } catch (err) {
      console.error(`[ExpertManager] 创建预置专家 "${preset.name}" 失败:`, err.message);
    }
  }
  return created;
}

// ========== 辅助函数 ==========

function _formatExpert(expert) {
  return {
    id: expert.id,
    name: expert.name,
    domain: expert.domain,
    description: expert.description,
    systemPrompt: expert.system_prompt,
    model: expert.model,
    temperature: expert.temperature,
    thinkingMode: expert.thinking_mode === 1,
    keywords: expert.keywords ? JSON.parse(expert.keywords) : [],
    skills: expert.skills ? JSON.parse(expert.skills) : [],
    connectorIds: expert.connector_ids ? JSON.parse(expert.connector_ids) : [],
    inputSchema: expert.input_schema ? JSON.parse(expert.input_schema) : null,
    outputSchema: expert.output_schema ? JSON.parse(expert.output_schema) : null,
    passthrough: expert.passthrough === 1,
    isActive: expert.is_active === 1,
    createdAt: expert.created_at,
    updatedAt: expert.updated_at,
  };
}
