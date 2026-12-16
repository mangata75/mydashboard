/**
 * v2 P3：流程式专家团（pipeline DAG 执行器）
 *
 * 对应《WorkBuddy专家团两种模式-协调者设计》的 Runtime executor：
 * - 入口 DAG 声明（JSON，发布物）→ 拓扑序执行 → schema pipe 传上下文 → on_error 显式声明
 * - 协调逻辑是发布物：步骤、依赖、错误策略全部显式声明，LLM 不即兴决定编排
 *
 * DAG 形状：
 * {
 *   steps: {
 *     research: {
 *       expertName: '调研员',                 // 或 expertId
 *       inputFrom: { topic: '$initial.topic' }, // 字段 ← 引用（$initial / $stepId / $stepId.field）
 *       promptTemplate: '请调研：{topic}',      // 可选，缺省把 input 整体 JSON 化
 *       inputSchema: {...}, outputSchema: {...}, // 可选，覆盖专家默认契约
 *       onError: 'fail' | 'skip' | 'fallback',   // 默认 fail
 *       fallbackExpertName: '备用调研员',        // onError=fallback 时必填
 *     },
 *     analyze: { expertName: '分析师', inputFrom: { data: '$research' }, passthrough: true },
 *   },
 *   summary: { enabled: true, expertName: '总结专家' },  // enabled=false 或末步专家 passthrough=true 时跳过
 * }
 *
 * 依赖边从 inputFrom 引用推导（无需单独声明 edges）。
 */

import { getDB } from '../db/connection.js';
import { randomUUID } from 'crypto';
import { getExpertById, getExpertByName } from './expertManager.js';
import { validateSchema, tryParseJsonOutput } from './schemaValidator.js';
import { callLLM } from '../llm/client.js';
import { recordAudit } from '../audit/auditLog.js';

export const ON_ERROR_ACTIONS = ['fail', 'skip', 'fallback'];
export const RUN_STATUSES = ['running', 'completed', 'failed'];

// ========== CRUD ==========

export function createPipeline(params) {
  const db = getDB();
  const { name, description = '', dag } = params;
  if (!name || !name.trim().length === 0) {
    throw new Error('pipeline 名称不能为空');
  }
  if (!dag || typeof dag !== 'object') {
    throw new Error('dag 必须是对象（steps + summary）');
  }
  const normalized = validatePipeline(dag);   // 发布物校验在创建时就拦

  const existing = db.prepare('SELECT id FROM pipelines WHERE name = ?').get(name);
  if (existing) throw new Error(`pipeline 名称 "${name}" 已存在`);

  const id = randomUUID();
  db.prepare(`
    INSERT INTO pipelines (id, name, description, dag)
    VALUES (?, ?, ?, ?)
  `).run(id, name, description || '', JSON.stringify(normalized));
  return getPipelineById(id);
}

export function getPipelineById(id) {
  const db = getDB();
  const row = db.prepare('SELECT * FROM pipelines WHERE id = ?').get(id);
  return row ? _formatPipeline(row) : null;
}

export function getPipelineByName(name) {
  const db = getDB();
  const row = db.prepare('SELECT * FROM pipelines WHERE name = ?').get(name);
  return row ? _formatPipeline(row) : null;
}

export function listPipelines(includeInactive = false) {
  const db = getDB();
  let sql = 'SELECT * FROM pipelines';
  if (!includeInactive) sql += ' WHERE is_active = 1';
  sql += ' ORDER BY name ASC';
  return db.prepare(sql).all().map(_formatPipeline);
}

export function updatePipeline(id, updates) {
  const db = getDB();
  const row = db.prepare('SELECT * FROM pipelines WHERE id = ?').get(id);
  if (!row) throw new Error(`pipeline ${id} 不存在`);

  const fields = [];
  const params = [];

  if (updates.name !== undefined) {
    const dup = db.prepare('SELECT id FROM pipelines WHERE name = ? AND id != ?').get(updates.name, id);
    if (dup) throw new Error(`pipeline 名称 "${updates.name}" 已存在`);
    fields.push('name = ?'); params.push(updates.name);
  }
  if (updates.description !== undefined) {
    fields.push('description = ?'); params.push(updates.description);
  }
  if (updates.dag !== undefined) {
    const normalized = validatePipeline(updates.dag);
    fields.push('dag = ?'); params.push(JSON.stringify(normalized));
  }
  if (updates.isActive !== undefined) {
    fields.push('is_active = ?'); params.push(updates.isActive ? 1 : 0);
  }
  if (fields.length === 0) return getPipelineById(id);

  fields.push("updated_at = datetime('now')");
  params.push(id);
  db.prepare(`UPDATE pipelines SET ${fields.join(', ')} WHERE id = ?`).run(...params);
  return getPipelineById(id);
}

export function deletePipeline(id) {
  return updatePipeline(id, { isActive: false });
}

// ========== DAG 校验（发布时一次性拦住坏声明） ==========

export function validatePipeline(dag) {
  const db = getDB();
  const steps = dag?.steps;
  if (!steps || typeof steps !== 'object' || Array.isArray(steps) || Object.keys(steps).length === 0) {
    throw new Error('dag.steps 必须是非空对象');
  }

  const normalized = { steps: {}, summary: { enabled: true, expertId: null, expertName: null } };

  // 步骤声明校验 + 专家解析
  for (const [stepId, step] of Object.entries(steps)) {
    if (typeof step !== 'object' || step === null) {
      throw new Error(`步骤 ${stepId} 必须是对象`);
    }
    const expert = _resolveExpert(db, step);
    if (!expert) {
      throw new Error(`步骤 ${stepId} 的专家不存在（expertId=${step.expertId || '无'}, expertName=${step.expertName || '无'}）`);
    }

    const onError = step.onError || step.on_error || 'fail';
    if (!ON_ERROR_ACTIONS.includes(onError)) {
      throw new Error(`步骤 ${stepId} 的 onError 非法: ${onError}（允许: ${ON_ERROR_ACTIONS.join(' | ')}）`);
    }
    if (onError === 'fallback' && !_resolveExpert(db, { expertId: step.fallbackExpertId, expertName: step.fallbackExpertName })) {
      throw new Error(`步骤 ${stepId} 声明 onError=fallback 但 fallback 专家不存在`);
    }

    // inputFrom 引用校验（引用的 step 必须存在，且不能引自己）
    const inputFrom = step.inputFrom || {};
    if (typeof inputFrom !== 'object' || Array.isArray(inputFrom)) {
      throw new Error(`步骤 ${stepId} 的 inputFrom 必须是对象 {字段: '$引用'}`);
    }
    for (const ref of Object.values(inputFrom)) {
      if (typeof ref !== 'string' || !ref.startsWith('$')) {
        throw new Error(`步骤 ${stepId} 的 inputFrom 引用必须是 '$xxx' 形式，得到: ${ref}`);
      }
      const target = ref.slice(1).split('.')[0];
      if (target === stepId) throw new Error(`步骤 ${stepId} 不能引用自己`);
      if (target !== 'initial' && !(target in steps)) {
        throw new Error(`步骤 ${stepId} 引用了不存在的来源 '${target}'`);
      }
    }

    normalized.steps[stepId] = {
      expertId: expert.id,
      expertName: expert.name,
      inputFrom,
      promptTemplate: step.promptTemplate || null,
      inputSchema: step.inputSchema || null,
      outputSchema: step.outputSchema || null,
      onError,
      fallbackExpertId: onError === 'fallback'
        ? _resolveExpert(db, { expertId: step.fallbackExpertId, expertName: step.fallbackExpertName }).id
        : null,
    };
  }

  // 环检测（拓扑排序，依赖边从 inputFrom 推导）—— 有环直接抛
  _topoSort(normalized.steps);

  // summary 声明校验
  const summary = dag.summary === undefined ? {} : dag.summary;
  if (summary.enabled === false) {
    normalized.summary = { enabled: false, expertId: null, expertName: null };
  } else {
    let summaryExpert = null;
    if (summary.expertId || summary.expertName) {
      summaryExpert = _resolveExpert(db, summary);
      if (!summaryExpert) throw new Error('summary 声明的专家不存在');
    }
    normalized.summary = {
      enabled: true,
      expertId: summaryExpert?.id || null,
      expertName: summaryExpert?.name || null,
    };
  }

  return { steps: normalized.steps, summary: normalized.summary };
}

/** 从 inputFrom 引用推导依赖边 → Kahn 拓扑排序（带环检测） */
function _topoSort(steps) {
  const inDeg = {};
  const edges = {};   // from → [to]
  for (const id of Object.keys(steps)) { inDeg[id] = 0; edges[id] = []; }
  for (const [id, step] of Object.entries(steps)) {
    for (const ref of Object.values(step.inputFrom || {})) {
      const from = ref.slice(1).split('.')[0];
      if (from === 'initial') continue;   // 入口不占依赖
      if (!edges[from].includes(id)) {
        edges[from].push(id);
        inDeg[id]++;
      }
    }
  }
  const queue = Object.keys(inDeg).filter(id => inDeg[id] === 0).sort();
  const order = [];
  while (queue.length > 0) {
    const id = queue.shift();
    order.push(id);
    for (const next of edges[id]) {
      inDeg[next]--;
      if (inDeg[next] === 0) queue.push(next);
    }
  }
  if (order.length !== Object.keys(steps).length) {
    throw new Error('DAG 存在环（无法拓扑排序），请检查 inputFrom 引用');
  }
  return order;
}

// ========== 执行 ==========

/**
 * 执行 pipeline
 * @param {string} pipelineId
 * @param {object} initialInput - 入口载荷（$initial）
 * @param {object} [options]
 * @param {string} [options.conversationId] - 关联会话（审计用）
 * @param {string} [options.runId] - 外部指定 run id（幂等重跑用）
 * @returns {Promise<object>} run 结果
 */
export async function runPipeline(pipelineId, initialInput, options = {}) {
  const db = getDB();
  const pipeline = getPipelineById(pipelineId);
  if (!pipeline) throw new Error(`pipeline ${pipelineId} 不存在`);
  if (!pipeline.isActive) throw new Error(`pipeline "${pipeline.name}" 已停用`);

  const dag = typeof pipeline.dag === 'string' ? JSON.parse(pipeline.dag) : pipeline.dag;
  const topoOrder = _topoSort(dag.steps);

  const runId = options.runId || randomUUID();
  db.prepare(`
    INSERT INTO pipeline_runs (id, pipeline_id, status, initial_input)
    VALUES (?, ?, 'running', ?)
  `).run(runId, pipelineId, JSON.stringify(initialInput ?? null));

  const context = { initial: initialInput ?? null };   // $initial
  const stepsResult = {};
  let aborted = false;
  let abortError = null;

  for (const stepId of topoOrder) {
    const step = dag.steps[stepId];
    const startedAt = Date.now();

    if (aborted) {
      stepsResult[stepId] = { status: 'skipped_by_abort', output: null, error: abortError };
      continue;
    }

    const expert = getExpertById(step.expertId);
    const result = await _executeStep(step, expert, context);
    const durationMs = Date.now() - startedAt;

    // on_error 语义（显式声明，无隐式漂移）
    if (result.error) {
      if (step.onError === 'fail') {
        stepsResult[stepId] = { status: 'failed', output: null, error: result.error, durationMs };
        aborted = true;
        abortError = `步骤 ${stepId} 失败（onError=fail）: ${result.error}`;
        continue;
      }
      if (step.onError === 'fallback' && step.fallbackExpertId) {
        const fallbackExpert = getExpertById(step.fallbackExpertId);
        const fbResult = await _executeStep(step, fallbackExpert, context);
        if (fbResult.error) {
          // fallback 也失败 → 按 fail 处理（不再递归 fallback，防环）
          stepsResult[stepId] = {
            status: 'failed', output: null,
            error: `主专家失败: ${result.error}；fallback 也失败: ${fbResult.error}`,
            durationMs: Date.now() - startedAt,
          };
          aborted = true;
          abortError = `步骤 ${stepId} 主/fallback 双失败`;
          continue;
        }
        stepsResult[stepId] = {
          status: 'completed_via_fallback', output: fbResult.output,
          schemaOk: fbResult.schemaOk, error: null, durationMs: Date.now() - startedAt,
          fallbackFrom: step.expertId,
        };
        context[stepId] = fbResult.output;
        continue;
      }
      // skip：记错误、输出置 null，下游引用拿到 null（由下游 schema 拦或容忍）
      stepsResult[stepId] = { status: 'skipped_on_error', output: null, error: result.error, durationMs };
      context[stepId] = null;
      continue;
    }

    stepsResult[stepId] = {
      status: 'completed', output: result.output,
      schemaOk: result.schemaOk, error: null, durationMs,
    };
    context[stepId] = result.output;
  }

  // ===== Summary 环节（默认开；末步专家 passthrough=true 或 summary.enabled=false 跳过） =====
  let finalOutput = null;
  let summaryInfo = { skipped: true, reason: null };

  if (!aborted) {
    const lastStepId = topoOrder[topoOrder.length - 1];
    const lastExpert = getExpertById(dag.steps[lastStepId].expertId);
    if (dag.summary?.enabled === false) {
      summaryInfo = { skipped: true, reason: 'pipeline 显式关闭 summary' };
      finalOutput = context[lastStepId];
    } else if (lastExpert?.passthrough) {
      summaryInfo = { skipped: true, reason: `末步专家 ${lastExpert.name} passthrough=true（产物已是用户终稿）` };
      finalOutput = context[lastStepId];
    } else {
      const summaryExpert = dag.summary?.expertId
        ? getExpertById(dag.summary.expertId)
        : getExpertByName('总结专家') || getExpertById('default-assistant');
      const summaryInput = {
        initial: context.initial,
        steps: Object.fromEntries(topoOrder.map(id => [id, {
          expert: dag.steps[id].expertName,
          status: stepsResult[id].status,
          output: context[id],
        }])),
      };
      const summaryResult = await _executeStep(
        { inputFrom: null, promptTemplate: null, inputSchema: null, outputSchema: null },
        summaryExpert, { summary: summaryInput },
      );
      if (summaryResult.error) {
        // Summary 失败不废掉整个 run：降级用末步产物 + 标记
        summaryInfo = { skipped: true, reason: `summary 执行失败（降级末步产物）: ${summaryResult.error}` };
        finalOutput = context[lastStepId];
      } else {
        summaryInfo = { skipped: false, expert: summaryExpert.name };
        finalOutput = summaryResult.output;
      }
    }
  }

  const status = aborted ? 'failed' : 'completed';
  db.prepare(`
    UPDATE pipeline_runs
    SET status = ?, steps_result = ?, final_output = ?, error = ?,
        completed_at = datetime('now')
    WHERE id = ?
  `).run(
    status,
    JSON.stringify(stepsResult),
    JSON.stringify(finalOutput),
    abortError,
    runId,
  );

  recordAudit({
    action: 'pipeline.run',
    actor: 'user',
    objectType: 'pipeline',
    objectId: pipelineId,
    summary: `pipeline「${pipeline.name}」run ${status}（${topoOrder.length} 步，summary ${summaryInfo.skipped ? '跳过' : '执行'}）`,
    detail: {
      runId,
      status,
      steps: Object.fromEntries(topoOrder.map(id => [id, stepsResult[id].status])),
      summarySkipped: summaryInfo.skipped,
      summaryReason: summaryInfo.reason || null,
      error: abortError,
    },
  });

  return {
    runId,
    pipelineId,
    status,
    steps: stepsResult,
    summary: summaryInfo,
    finalOutput,
    error: abortError,
  };
}

// ========== 步骤执行（schema pipe 单点） ==========

async function _executeStep(step, expert, context) {
  try {
    if (!expert) return { error: `专家不存在` };

    // 1. inputFrom 解析 → 输入载荷
    let payload;
    if (step.inputFrom && Object.keys(step.inputFrom).length > 0) {
      payload = {};
      for (const [field, ref] of Object.entries(step.inputFrom)) {
        payload[field] = _resolveRef(context, ref);
      }
    } else {
      payload = context.summary || context.initial;   // summary 步骤无 inputFrom
    }

    // 2. 输入契约（step 覆盖 > 专家默认）
    const inputSchema = step.inputSchema || expert.inputSchema || null;
    if (inputSchema) {
      const { valid, errors } = validateSchema(payload, inputSchema);
      if (!valid) {
        return { error: `输入契约违规: ${errors.map(e => `${e.path} ${e.message}`).join('; ')}` };
      }
    }

    // 3. 渲染 prompt
    const userMsg = step.promptTemplate
      ? _renderTemplate(step.promptTemplate, payload)
      : JSON.stringify(payload, null, 2);

    // 4. 输出契约（有则强约束提示词 + 出口校验）
    const outputSchema = step.outputSchema || expert.outputSchema || null;
    const systemMsg = expert.systemPrompt + (outputSchema
      ? `\n\n【输出契约】你的回复必须是一个 JSON 对象，符合：${JSON.stringify(outputSchema)}\n不要输出任何 JSON 以外的内容（包括解释和 markdown 围栏）。`
      : '');

    const llm = await callLLM({
      messages: [
        { role: 'system', content: systemMsg },
        { role: 'user', content: userMsg },
      ],
      model: expert.model || undefined,
      temperature: expert.temperature,
    });

    // 5. 出口契约校验
    let output = llm.content;
    let schemaOk = null;
    if (outputSchema) {
      const parsed = tryParseJsonOutput(llm.content);
      if (!parsed.ok) {
        return { error: `输出契约违规（${parsed.error}）` };
      }
      const { valid, errors } = validateSchema(parsed.data, outputSchema);
      if (!valid) {
        return { error: `输出契约违规: ${errors.map(e => `${e.path} ${e.message}`).join('; ')}` };
      }
      output = parsed.data;
      schemaOk = true;
    }

    return { output, schemaOk };
  } catch (err) {
    return { error: err.message };
  }
}

/** 解析 '$initial' / '$stepId' / '$stepId.field.nested' 引用 */
function _resolveRef(context, ref) {
  const parts = ref.slice(1).split('.');
  let cur = context;
  for (const p of parts) {
    if (cur === null || cur === undefined) return null;
    cur = cur[p];
  }
  return cur === undefined ? null : cur;
}

/** 简单 {field} 模板渲染（值不是字符串则 JSON 化） */
function _renderTemplate(template, payload) {
  return template.replace(/\{(\w+)\}/g, (m, key) => {
    const v = payload[key];
    if (v === undefined) return m;
    return typeof v === 'string' ? v : JSON.stringify(v);
  });
}

// ========== 辅助 ==========

function _resolveExpert(db, ref) {
  if (ref?.expertId) return db.prepare('SELECT id, name FROM experts WHERE id = ?').get(ref.expertId) || null;
  if (ref?.expertName) return db.prepare('SELECT id, name FROM experts WHERE name = ?').get(ref.expertName) || null;
  return null;
}

function _formatPipeline(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    dag: typeof row.dag === 'string' ? JSON.parse(row.dag) : row.dag,
    isActive: row.is_active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** run 记录查询（审计） */
export function listPipelineRuns(pipelineId, limit = 20) {
  const db = getDB();
  return db.prepare(`
    SELECT * FROM pipeline_runs WHERE pipeline_id = ?
    ORDER BY created_at DESC LIMIT ?
  `).all(pipelineId, limit).map(r => ({
    id: r.id,
    pipelineId: r.pipeline_id,
    status: r.status,
    initialInput: r.initial_input ? JSON.parse(r.initial_input) : null,
    stepsResult: r.steps_result ? JSON.parse(r.steps_result) : null,
    finalOutput: r.final_output ? JSON.parse(r.final_output) : null,
    error: r.error,
    createdAt: r.created_at,
    completedAt: r.completed_at,
  }));
}
