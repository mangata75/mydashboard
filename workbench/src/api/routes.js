/**
 * API 路由层
 *
 * 所有 HTTP API 端点定义
 * 分为四个模块：聊天/网关、任务、专家、知识库
 */

import { Router } from 'express';
import { processMessage, getGatewayStatus } from '../gateway/index.js';
import {
  listConversations, deleteConversation, getConversationHistory,
  createConversation, saveMessage, writeMemory, retrieveMemories,
} from '../gateway/contextManager.js';
import {
  createTask, getTaskById, listTasks, updateTask, deleteTask,
  addDependency, removeDependency, getTaskStats,
  parkTask, resumeTask, abandonTask, switchTask, listSnapshots, createTaskSnapshot,
  bindSession, resolveSessionTask, touchSession, unbindSession, cleanupExpiredSessions,
} from '../tasks/taskManager.js';
import {
  createArtifact, getArtifactById, listArtifacts,
  archiveArtifact, archiveTaskArtifacts, promoteArtifact,
  getWorkspaceStats,
} from '../tasks/artifactManager.js';
import { startTtlCron, stopTtlCron, runTtlCleanup, isTtlCronRunning } from '../tasks/ttlCron.js';
import {
  createPipeline, getPipelineById, listPipelines, updatePipeline, deletePipeline,
  runPipeline, listPipelineRuns,
} from '../experts/pipeline.js';
import {
  createExpert, getExpertById, listExperts, updateExpert, deleteExpert,
  activateExpert, seedDefaultExperts, listExpertsByDomain,
} from '../experts/expertManager.js';
import { routeExpert } from '../gateway/router.js';
import {
  createDocument, getDocumentById, listDocuments, updateDocument,
  deleteDocument, getCategories, getAllTags,
} from '../knowledge/knowledgeManager.js';
import { searchKnowledge, getKnowledgeStats } from '../knowledge/retriever.js';
import { rebuildAllIndexes } from '../knowledge/indexer.js';
import { testConnection } from '../llm/client.js';
import { config, updateConfig, getLLMConfig } from '../config/index.js';

// ========== 聊天/网关路由 ==========

const chatRouter = Router();

// POST /api/chat - 发送消息（核心入口）
chatRouter.post('/chat', async (req, res) => {
  try {
    const { message, conversationId, expertId, title } = req.body;
    if (!message) return res.status(400).json({ error: '消息不能为空' });

    const result = await processMessage({
      userInput: message,
      conversationId: conversationId || null,
      expertId: expertId || null,
      title: title || null,
    });

    res.json(result);
  } catch (error) {
    console.error('[API] /chat 错误:', error);
    res.status(error.status || 500).json({ error: error.message });
  }
});

// GET /api/conversations - 获取会话列表
chatRouter.get('/conversations', (req, res) => {
  try {
    const conversations = listConversations(parseInt(req.query.limit) || 50);
    res.json(conversations);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/conversations/:id - 获取会话历史
chatRouter.get('/conversations/:id', (req, res) => {
  try {
    const history = getConversationHistory(req.params.id, parseInt(req.query.limit) || 100);
    res.json(history);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/conversations - 创建新会话
chatRouter.post('/conversations', (req, res) => {
  try {
    const { title, expertId } = req.body;
    const conv = createConversation(title || '新对话', expertId || null);
    res.json(conv);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/conversations/:id - 删除会话
chatRouter.delete('/conversations/:id', (req, res) => {
  try {
    deleteConversation(req.params.id);
    res.json({ id: req.params.id, deleted: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/memories - 写入记忆
chatRouter.post('/memories', (req, res) => {
  try {
    const { scope, content, category } = req.body;
    const mem = writeMemory(scope || 'workspace', content, category);
    res.json(mem);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/memories - 检索记忆
chatRouter.get('/memories', (req, res) => {
  try {
    const { scope, query } = req.query;
    const mems = retrieveMemories(scope, query, parseInt(req.query.limit) || 20);
    res.json(mems);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/chat/gateway/status - 网关状态
chatRouter.get('/gateway/status', (req, res) => {
  res.json(getGatewayStatus());
});

// ========== v2 P0：任务切换协调（§4 统一入口） ==========

// POST /api/chat/gateway/switch-task - 任务切换（park / queue / abandon）
//
// body: {
//   fromTaskId: 'xxx',            // 被切走的任务（可空 = 无前任务）
//   toTask: { id } | { subject, description, ... } | null,   // 目标任务（可空 = 只挂起不切换）
//   action: 'park' | 'queue' | 'abandon',   // 默认 park（未表达时最安全的语义）
//   sessionKey: 'agent:main:...',  // OpenClaw 会话（可空）
//   openclawState: { mode, planState },     // 只读快照（可空）
//   openQuestions: [], digest: null          // 快照补充信息（可空）
// }
chatRouter.post('/gateway/switch-task', (req, res) => {
  try {
    const { fromTaskId, toTask, action, sessionKey, openclawState, openQuestions, digest } = req.body;
    if (!fromTaskId && !toTask) {
      return res.status(400).json({ error: 'fromTaskId 与 toTask 至少提供一个' });
    }
    const result = switchTask({
      fromTaskId: fromTaskId || null,
      toTask: toTask || null,
      action: action || 'park',   // 默认 park：未表达切换语义时最安全
      sessionKey: sessionKey || null,
      openclawState: openclawState || null,
      openQuestions: openQuestions || [],
      digest: digest || null,
    });
    res.json(result);
  } catch (error) {
    // 非法状态转换等业务错误 → 4xx，不做隐式漂移
    res.status(400).json({ error: error.message });
  }
});

// ========== v2 P0：Session 映射（R3：TTL + 校验 + 降级） ==========

// POST /api/chat/session-map - 绑定 session → task（bridge plugin 首次上报时调用）
chatRouter.post('/session-map', (req, res) => {
  try {
    const { sessionKey, taskId, conversationId } = req.body;
    const bound = bindSession(sessionKey, taskId, conversationId || null);
    res.json(bound);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// GET /api/chat/session-map/:sessionKey - 解析当前活动任务（过期/终态自动降级）
chatRouter.get('/session-map/:sessionKey', (req, res) => {
  try {
    const result = resolveSessionTask(req.params.sessionKey);
    if (!result) return res.json({ bound: false });
    if (result.stale) {
      return res.json({ bound: false, stale: true, taskId: result.taskId, reason: result.reason });
    }
    res.json({ bound: true, task: result.task, conversationId: result.conversationId });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/chat/session-map/:sessionKey/touch - 续期（bridge 每次成功上报调用）
chatRouter.post('/session-map/:sessionKey/touch', (req, res) => {
  try {
    const renewed = touchSession(req.params.sessionKey);
    res.json({ renewed });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/chat/session-map/:sessionKey - 解绑
chatRouter.delete('/session-map/:sessionKey', (req, res) => {
  try {
    const removed = unbindSession(req.params.sessionKey);
    res.json({ removed });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/chat/session-map-cleanup - 清理过期映射（TTL cron 调用，轻量可关）
chatRouter.post('/session-map-cleanup', (req, res) => {
  try {
    res.json(cleanupExpiredSessions());
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/llm/test - 测试 LLM 连接
chatRouter.post('/llm/test', async (req, res) => {
  try {
    const result = await testConnection();
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ========== 任务路由 ==========

const taskRouter = Router();

// POST /api/tasks - 创建任务
taskRouter.post('/', (req, res) => {
  try {
    const task = createTask(req.body);
    res.status(201).json(task);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// GET /api/tasks - 获取任务列表
taskRouter.get('/', (req, res) => {
  try {
    const { status, owner, orderBy, limit } = req.query;
    const tasks = listTasks({
      status: status || null,
      owner: owner || null,
      orderBy: orderBy || 'created_at',
      limit: parseInt(limit) || 100,
    });
    res.json(tasks);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/tasks/stats - 任务统计
taskRouter.get('/stats', (req, res) => {
  try {
    res.json(getTaskStats());
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/tasks/:id - 获取单个任务
taskRouter.get('/:id', (req, res) => {
  try {
    const task = getTaskById(req.params.id);
    if (!task) return res.status(404).json({ error: '任务不存在' });
    res.json(task);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/tasks/:id - 更新任务
taskRouter.put('/:id', (req, res) => {
  try {
    const task = updateTask(req.params.id, req.body);
    res.json(task);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// DELETE /api/tasks/:id - 删除任务
taskRouter.delete('/:id', (req, res) => {
  try {
    const task = deleteTask(req.params.id);
    res.json(task);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/tasks/:id/dependencies - 添加依赖
taskRouter.post('/:id/dependencies', (req, res) => {
  try {
    const { blockedByTaskId } = req.body;
    const task = addDependency(req.params.id, blockedByTaskId);
    res.json(task);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// DELETE /api/tasks/:id/dependencies/:depId - 移除依赖
taskRouter.delete('/:id/dependencies/:depId', (req, res) => {
  try {
    const task = removeDependency(req.params.id, req.params.depId);
    res.json(task);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ========== v2 P0：挂起 / 恢复 / 放弃 / 快照 ==========

// POST /api/tasks/:id/park - 挂起任务（落快照）
taskRouter.post('/:id/park', (req, res) => {
  try {
    const { reason, openQuestions, openclawState, digest } = req.body || {};
    const task = parkTask(req.params.id, {
      reason, openQuestions, openclawState, digest,
    });
    res.json(task);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// POST /api/tasks/:id/resume - 恢复任务（返回恢复上下文）
taskRouter.post('/:id/resume', (req, res) => {
  try {
    const result = resumeTask(req.params.id);
    res.json(result);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// POST /api/tasks/:id/abandon - 放弃任务（落审计快照，保留 30 天）
taskRouter.post('/:id/abandon', (req, res) => {
  try {
    const { openQuestions, openclawState, digest } = req.body || {};
    const task = abandonTask(req.params.id, { openQuestions, openclawState, digest });
    res.json(task);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// GET /api/tasks/:id/snapshots - 任务快照列表（新→旧）
taskRouter.get('/:id/snapshots', (req, res) => {
  try {
    const snapshots = listSnapshots(req.params.id);
    res.json(snapshots);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ========== 专家路由 ==========

const expertRouter = Router();

// POST /api/experts - 创建专家
expertRouter.post('/', (req, res) => {
  try {
    const expert = createExpert(req.body);
    res.status(201).json(expert);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// GET /api/experts - 获取专家列表
expertRouter.get('/', (req, res) => {
  try {
    const { domain, includeInactive } = req.query;
    let experts;
    if (domain) {
      experts = listExpertsByDomain(domain);
    } else {
      experts = listExperts(includeInactive === 'true');
    }
    res.json(experts);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/experts/:id - 获取单个专家
expertRouter.get('/:id', (req, res) => {
  try {
    const expert = getExpertById(req.params.id);
    if (!expert) return res.status(404).json({ error: '专家不存在' });
    res.json(expert);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/experts/:id - 更新专家
expertRouter.put('/:id', (req, res) => {
  try {
    const expert = updateExpert(req.params.id, req.body);
    res.json(expert);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// DELETE /api/experts/:id - 删除专家
expertRouter.delete('/:id', (req, res) => {
  try {
    deleteExpert(req.params.id);
    res.json({ id: req.params.id, deleted: true });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// POST /api/experts/:id/activate - 激活专家
expertRouter.post('/:id/activate', (req, res) => {
  try {
    const active = activateExpert(req.params.id);
    res.json(active);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// POST /api/experts/route - 路由测试（输入消息，返回匹配的专家）
// v2 P3：可选 strategy 参数（keywords | embedding | llm），缺省用配置
expertRouter.post('/route', async (req, res) => {
  try {
    const { message, expertId, strategy } = req.body;
    const result = await routeExpert(message, expertId || null, strategy ? { strategy } : {});
    res.json(result);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// POST /api/experts/seed - 创建预置专家
expertRouter.post('/seed', (req, res) => {
  try {
    const created = seedDefaultExperts();
    res.json({ created: created.length, experts: created });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ========== 知识库路由 ==========

const knowledgeRouter = Router();

// POST /api/knowledge/documents - 创建文档
knowledgeRouter.post('/documents', (req, res) => {
  try {
    const doc = createDocument(req.body);
    res.status(201).json(doc);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// GET /api/knowledge/documents - 文档列表
knowledgeRouter.get('/documents', (req, res) => {
  try {
    const { category, tag, includeInactive, limit } = req.query;
    const docs = listDocuments({
      category: category || null,
      tag: tag || null,
      includeInactive: includeInactive === 'true',
      limit: parseInt(limit) || 100,
    });
    res.json(docs);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/knowledge/documents/:id - 获取单个文档
knowledgeRouter.get('/documents/:id', (req, res) => {
  try {
    const includeContent = req.query.content !== 'false';
    const doc = getDocumentById(req.params.id, includeContent);
    if (!doc) return res.status(404).json({ error: '文档不存在' });
    res.json(doc);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/knowledge/documents/:id - 更新文档
knowledgeRouter.put('/documents/:id', (req, res) => {
  try {
    const doc = updateDocument(req.params.id, req.body);
    res.json(doc);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// DELETE /api/knowledge/documents/:id - 删除文档
knowledgeRouter.delete('/documents/:id', (req, res) => {
  try {
    deleteDocument(req.params.id);
    res.json({ id: req.params.id, deleted: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/knowledge/search - 搜索知识库
knowledgeRouter.post('/search', (req, res) => {
  try {
    const { query, category, limit } = req.body;
    const results = searchKnowledge(query, limit, category);
    res.json({ query, results, count: results.length });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/knowledge/stats - 知识库统计
knowledgeRouter.get('/stats', (req, res) => {
  try {
    res.json(getKnowledgeStats());
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/knowledge/categories - 分类列表
knowledgeRouter.get('/categories', (req, res) => {
  try {
    res.json(getCategories());
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/knowledge/tags - 标签列表
knowledgeRouter.get('/tags', (req, res) => {
  try {
    res.json(getAllTags());
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/knowledge/rebuild - 重建所有索引
knowledgeRouter.post('/rebuild', (req, res) => {
  try {
    const result = rebuildAllIndexes();
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ========== v2 P1：工作空间路由（/workspace 命令族，与 /expert /scope /team 平级） ==========

const workspaceRouter = Router();

// GET /api/workspace - 产物列表
// query: lifecycle | taskId | conversationId | workspaceKey | limit
workspaceRouter.get('/', (req, res) => {
  try {
    const { lifecycle, taskId, conversationId, workspaceKey, limit } = req.query;
    const artifacts = listArtifacts({
      lifecycle: lifecycle || null,
      taskId: taskId || null,
      conversationId: conversationId || null,
      workspaceKey: workspaceKey || null,
      limit: parseInt(limit) || 100,
    });
    res.json(artifacts);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/workspace/stats - 工作空间统计（配额水位）
// query: conversationId | workspaceKey（缺省为全局）
workspaceRouter.get('/stats', (req, res) => {
  try {
    res.json(getWorkspaceStats(req.query.conversationId || null, req.query.workspaceKey || null));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/workspace - 创建产物（bridge after_tool_call 捕获 / 用户手动登记）
workspaceRouter.post('/', (req, res) => {
  try {
    const artifact = createArtifact(req.body);
    res.status(201).json(artifact);
  } catch (error) {
    // 配额超限 / M2 前缀违规 / 参数错误 → 4xx
    res.status(400).json({ error: error.message });
  }
});

// GET /api/workspace/:id - 获取单个产物
workspaceRouter.get('/:id', (req, res) => {
  try {
    const artifact = getArtifactById(req.params.id);
    if (!artifact) return res.status(404).json({ error: '产物不存在' });
    res.json(artifact);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/workspace/:id/archive - 归档产物（lifecycle → archival，保留 1 年）
workspaceRouter.post('/:id/archive', (req, res) => {
  try {
    res.json(archiveArtifact(req.params.id));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// POST /api/workspace/archive-task - 归档某任务全部未 promote 产物
// body: { taskId }
workspaceRouter.post('/archive-task', (req, res) => {
  try {
    const { taskId } = req.body;
    res.json(archiveTaskArtifacts(taskId));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// POST /api/workspace/:id/promote - 提升产物进知识库（单向门）
// body: { content?, category?, tags? }
workspaceRouter.post('/:id/promote', (req, res) => {
  try {
    const result = promoteArtifact(req.params.id, req.body || {});
    res.json(result);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// POST /api/workspace/task/:taskId/snapshot - 为任务显式落快照（/workspace snapshot <task_id>）
workspaceRouter.post('/task/:taskId/snapshot', (req, res) => {
  try {
    const { digest, openQuestions, openclawState } = req.body || {};
    res.json(createTaskSnapshot(req.params.taskId, 'manual', {
      digest, openQuestions, openclawState,
    }));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// POST /api/workspace/ttl-cleanup/run - 手动触发一轮 TTL 清理
workspaceRouter.post('/ttl-cleanup/run', (req, res) => {
  try {
    res.json(runTtlCleanup());
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/workspace/ttl-cron/start | stop - 手动控制 TTL cron
workspaceRouter.post('/ttl-cron/:action', (req, res) => {
  try {
    const { action } = req.params;
    if (action === 'start') {
      res.json({ started: startTtlCron(), running: isTtlCronRunning() });
    } else if (action === 'stop') {
      stopTtlCron();
      res.json({ started: false, running: isTtlCronRunning() });
    } else {
      res.status(400).json({ error: `无效动作: ${action}` });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/workspace/ttl-cron/status - cron 状态
workspaceRouter.get('/ttl-cron/status', (req, res) => {
  res.json({ running: isTtlCronRunning() });
});

// ========== 系统配置路由 ==========

const systemRouter = Router();

// GET /api/config - 获取配置（LLM 显示 OpenClaw 联动后的实际生效值）
systemRouter.get('/config', (req, res) => {
  const llm = getLLMConfig();
  res.json({
    port: config.port,
    llm: {
      apiBase: llm.apiBase,
      model: llm.model,
      hasApiKey: !!llm.apiKey,
      temperature: llm.temperature,
      maxTokens: llm.maxTokens,
      fallbackCount: (llm.fallbacks || []).length,
      llmSource: 'openclaw', // 2026-09-09 联动：单一事实源 = openclaw.json
    },
    gateway: config.gateway,
    knowledge: config.knowledge,
  });
});

// PUT /api/config - 更新配置
systemRouter.put('/config', (req, res) => {
  try {
    updateConfig(req.body);
    res.json({ success: true, config: { llm: config.llm, gateway: config.gateway } });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// ========== v2 P3：流程式专家团 pipeline 路由 ==========

const pipelineRouter = Router();

// POST /api/pipelines - 创建 pipeline（DAG 声明，发布时校验）
pipelineRouter.post('/', (req, res) => {
  try {
    const pipeline = createPipeline(req.body);
    res.status(201).json(pipeline);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// GET /api/pipelines - pipeline 列表
pipelineRouter.get('/', (req, res) => {
  try {
    res.json(listPipelines(req.query.includeInactive === 'true'));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/pipelines/:id - 单个 pipeline
pipelineRouter.get('/:id', (req, res) => {
  const pipeline = getPipelineById(req.params.id);
  if (!pipeline) return res.status(404).json({ error: 'pipeline 不存在' });
  res.json(pipeline);
});

// PUT /api/pipelines/:id - 更新（DAG 变更同样发布时校验）
pipelineRouter.put('/:id', (req, res) => {
  try {
    res.json(updatePipeline(req.params.id, req.body));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// DELETE /api/pipelines/:id - 停用（软删）
pipelineRouter.delete('/:id', (req, res) => {
  try {
    res.json(deletePipeline(req.params.id));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// POST /api/pipelines/:id/run - 执行 pipeline
// body: { input: {...}, runId? }
pipelineRouter.post('/:id/run', async (req, res) => {
  try {
    const { input, runId } = req.body || {};
    const result = await runPipeline(req.params.id, input ?? {}, runId ? { runId } : {});
    res.json(result);
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

// GET /api/pipelines/:id/runs - 执行审计（新→旧）
pipelineRouter.get('/:id/runs', (req, res) => {
  try {
    res.json(listPipelineRuns(req.params.id, parseInt(req.query.limit) || 20));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

export { chatRouter, taskRouter, expertRouter, knowledgeRouter, systemRouter, workspaceRouter, pipelineRouter };
