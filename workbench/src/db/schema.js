/**
 * 数据库 Schema 定义
 * 定义所有表的建表语句
 */

/**
 * 初始化数据库表结构
 * @param {Database} db - better-sqlite3 数据库实例
 */
export function initSchema(db) {
  // ========== 专家表 ==========
  db.exec(`
    CREATE TABLE IF NOT EXISTS experts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      domain TEXT NOT NULL,
      description TEXT,
      system_prompt TEXT NOT NULL,
      model TEXT,
      temperature REAL DEFAULT 0.7,
      thinking_mode INTEGER DEFAULT 0,
      keywords TEXT,          -- JSON 数组: ["法律", "律师", ...]
      skills TEXT,            -- JSON 数组: ["skill_id_1", ...]
      connector_ids TEXT,     -- JSON 数组: ["connector_id_1", ...]
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
  `);

  // ========== 会话表 ==========
  db.exec(`
    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      title TEXT,
      expert_id TEXT,
      model TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (expert_id) REFERENCES experts(id) ON DELETE SET NULL
    );
  `);

  // ========== 消息表 ==========
  db.exec(`
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      role TEXT NOT NULL,      -- 'user' | 'assistant' | 'system'
      content TEXT NOT NULL,
      metadata TEXT,           -- JSON: 工具调用、引用知识等元数据
      token_count INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id);
  `);

  // ========== 任务表 ==========
  // v2 方案：6 态状态机（pending | in_progress | parked | completed | abandoned | deleted）
  db.exec(`
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      subject TEXT NOT NULL,
      description TEXT,
      active_form TEXT,
      status TEXT DEFAULT 'pending',
      owner TEXT,
      priority INTEGER DEFAULT 0,
      metadata TEXT,                   -- JSON: 额外元数据
      parked_at TEXT,                  -- 何时挂起
      park_reason TEXT,                -- user_switch | await_input | resource_block | auto_timeout
      context_snapshot_id TEXT,        -- 关联 task_snapshots（挂起时的快照）
      lifecycle TEXT DEFAULT 'working',-- working | deliverable | ephemeral
      session_key TEXT,                -- 关联 OpenClaw 会话（workbench 侧映射，不写 mode_state）
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      completed_at TEXT
    );
  `);

  // 旧库迁移：tasks 表增量列（新库走上面的 CREATE，旧库走 ALTER）
  _addColumnIfMissing(db, 'tasks', 'parked_at', "ALTER TABLE tasks ADD COLUMN parked_at TEXT");
  _addColumnIfMissing(db, 'tasks', 'park_reason', "ALTER TABLE tasks ADD COLUMN park_reason TEXT");
  _addColumnIfMissing(db, 'tasks', 'context_snapshot_id', "ALTER TABLE tasks ADD COLUMN context_snapshot_id TEXT");
  _addColumnIfMissing(db, 'tasks', 'lifecycle', "ALTER TABLE tasks ADD COLUMN lifecycle TEXT DEFAULT 'working'");
  _addColumnIfMissing(db, 'tasks', 'session_key', "ALTER TABLE tasks ADD COLUMN session_key TEXT");
  db.exec(`CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_tasks_session ON tasks(session_key);`);

  // ========== 任务快照表（v2 §3.2） ==========
  // 挂起(park)/放弃(abandon)时落快照，恢复(resume)时重建工作上下文。
  // 诚实边界：OpenClaw plan 步骤内容不持久化，快照只能存"我们观察到的状态"，
  // 跨会话恢复靠 digest + 产物清单 + 未决问题重建，而非完整回放步骤。
  db.exec(`
    CREATE TABLE IF NOT EXISTS task_snapshots (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      kind TEXT NOT NULL,              -- park | manual | auto
      messages_digest TEXT,            -- 摘要（LLM 提炼或规则生成的一段文本）
      artifact_ids TEXT NOT NULL,      -- JSON 数组：快照时刻关联的产物 id 列表
      open_questions TEXT,             -- JSON 数组：未决问题清单
      openclaw_state TEXT,             -- 只读快照 {mode, planState}（不写回 OpenClaw）
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_snapshots_task ON task_snapshots(task_id, created_at);
  `);

  // ========== Session 映射表（R3 强一致三件套：TTL + 校验 + 降级） ==========
  // workbench ↔ OpenClaw 会话的映射，存在 workbench 自己的库（不写 mode_state.json）。
  // - expires_at 到期 → 查询降级为"无活动任务"（不注入错误上下文）
  // - 每次 resolve 回查 task 存在性与状态
  // - bridge 每次成功上报 touch 续期
  db.exec(`
    CREATE TABLE IF NOT EXISTS session_map (
      session_key TEXT PRIMARY KEY,    -- OpenClaw sessionKey（如 agent:main:ddingtalk:direct:xxx）
      task_id TEXT NOT NULL,
      conversation_id TEXT,
      last_seen_at TEXT,               -- 最近一次 bridge 上报时间（touch 续期）
      expires_at TEXT NOT NULL,        -- TTL 到期即 stale
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_session_map_expires ON session_map(expires_at);
  `);

  // ========== 任务依赖关系表 ==========
  db.exec(`
    CREATE TABLE IF NOT EXISTS task_dependencies (
      task_id TEXT NOT NULL,
      blocked_by_task_id TEXT NOT NULL,
      PRIMARY KEY (task_id, blocked_by_task_id),
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
      FOREIGN KEY (blocked_by_task_id) REFERENCES tasks(id) ON DELETE CASCADE
    );
  `);

  // ========== 知识库 - 文档表 ==========
  db.exec(`
    CREATE TABLE IF NOT EXISTS knowledge_documents (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      source TEXT,               -- 来源：manual, upload, url
      source_url TEXT,
      category TEXT,             -- 分类
      tags TEXT,                 -- JSON 数组
      content TEXT NOT NULL,     -- 原始内容
      word_count INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_kd_category ON knowledge_documents(category);
  `);

  // ========== 知识库 - 文本块表（分块索引）==========
  db.exec(`
    CREATE TABLE IF NOT EXISTS knowledge_chunks (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      chunk_index INTEGER NOT NULL,    -- 块在文档中的序号
      content TEXT NOT NULL,           -- 分块文本
      keyword_vector TEXT,             -- JSON: 关键词权重向量 { keyword: tfidf_score }
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (document_id) REFERENCES knowledge_documents(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_kc_doc ON knowledge_chunks(document_id);
  `);

  // ========== 全局倒排索引表 ==========
  db.exec(`
    CREATE TABLE IF NOT EXISTS knowledge_inverted_index (
      keyword TEXT NOT NULL,
      chunk_id TEXT NOT NULL,
      tfidf_score REAL NOT NULL,
      PRIMARY KEY (keyword, chunk_id),
      FOREIGN KEY (chunk_id) REFERENCES knowledge_chunks(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_kii_keyword ON knowledge_inverted_index(keyword);
  `);

  // ========== 记忆表 ==========
  // v2 N1：memories 重定位为"产品 UI 偏好"（ui_hint / user_pref / workspace_note）
  // AI 推理记忆一律走 OpenClaw L1，workbench 不重复造轮子（禁止 ai_memory）
  db.exec(`
    CREATE TABLE IF NOT EXISTS memories (
      id TEXT PRIMARY KEY,
      scope TEXT NOT NULL,           -- 'user' | 'workspace'
      category TEXT,                 -- 'preference' | 'fact' | 'log'
      content TEXT NOT NULL,
      kind TEXT DEFAULT 'ui_hint',   -- v2: ui_hint | user_pref | workspace_note（禁止 ai_memory）
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_mem_scope ON memories(scope);
  `);
  _addColumnIfMissing(db, 'memories', 'kind', "ALTER TABLE memories ADD COLUMN kind TEXT DEFAULT 'ui_hint'");

  // ========== v2 P1：工作空间产物表（产物一等公民） ==========
  // 生命周期：ephemeral（临时草稿，24h 自动清）| working（任务执行产物，任务终态后 7 天）
  //          | deliverable（用户认可交付物，不随任务清理）| archival（长期归档，默认 1 年）
  // promote 单向门：promoted_to_doc_id 写死后工作区可清、知识库留，避免双份堆积。
  db.exec(`
    CREATE TABLE IF NOT EXISTS workspace_artifacts (
      id TEXT PRIMARY KEY,
      task_id TEXT,
      conversation_id TEXT,
      workspace_key TEXT,
      owner_expert_id TEXT,
      lifecycle TEXT NOT NULL DEFAULT 'ephemeral',  -- ephemeral | working | deliverable | archival
      kind TEXT,                     -- file | code_snippet | analysis | plan | report | data
      path TEXT,
      content TEXT,                  -- 内联内容（小产物直接存；大文件只登记 path）
      content_hash TEXT,             -- 内容指纹（去重 + 变更检测）
      byte_size INTEGER DEFAULT 0,
      title TEXT NOT NULL,
      summary TEXT,
      tags TEXT,                     -- JSON 数组
      expires_at TEXT,               -- TTL 触发点（null = 不自动清）
      promoted_to_doc_id TEXT,       -- promote 单向门：写死后不可再 promote
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_wa_task ON workspace_artifacts(task_id, lifecycle);
    CREATE INDEX IF NOT EXISTS idx_wa_conv ON workspace_artifacts(conversation_id, lifecycle);
    CREATE INDEX IF NOT EXISTS idx_wa_expires ON workspace_artifacts(expires_at) WHERE expires_at IS NOT NULL;
  `);
  // 旧库迁移：content 列（P1 定稿补充）
  _addColumnIfMissing(db, 'workspace_artifacts', 'content', "ALTER TABLE workspace_artifacts ADD COLUMN content TEXT");

  // M2 命名空间隔离：禁止与 OpenClaw L2 场景块命名（"技术研究-xxx.md"风格）冲突，
  // title 必须以 ws:（工作空间级）或 task:（任务级）开头
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS wa_title_prefix
    BEFORE INSERT ON workspace_artifacts
    WHEN NEW.title NOT LIKE 'ws:%' AND NEW.title NOT LIKE 'task:%'
    BEGIN
      SELECT RAISE(ABORT, 'workspace_artifacts.title 必须以 ws: 或 task: 开头');
    END;
  `);

  // ========== v2 P3：专家 schema 契约（专家是发布物，R2 落地） ==========
  // input_schema / output_schema：JSON Schema 子集，转发前输入规整、回来后输出验证
  // passthrough：该专家产物已是用户可读终稿，跳过 pipeline 末尾的 Summary 环节
  _addColumnIfMissing(db, 'experts', 'input_schema', "ALTER TABLE experts ADD COLUMN input_schema TEXT");
  _addColumnIfMissing(db, 'experts', 'output_schema', "ALTER TABLE experts ADD COLUMN output_schema TEXT");
  _addColumnIfMissing(db, 'experts', 'passthrough', "ALTER TABLE experts ADD COLUMN passthrough INTEGER DEFAULT 0");

  // ========== v2 P3：流程式专家团（pipeline DAG 声明，协调者=Runtime executor） ==========
  // dag：JSON —— steps（inputFrom 引用推导依赖边）+ summary 配置。
  // 协调逻辑是发布物：DAG 由显式声明驱动，LLM 不即兴决定编排。
  db.exec(`
    CREATE TABLE IF NOT EXISTS pipelines (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      description TEXT,
      dag TEXT NOT NULL,               -- JSON: {steps: {...}, summary: {enabled, expertId}}
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
  `);

  // pipeline 执行审计（每次 run 一行：状态 / 各步骤结果 / 错误）
  db.exec(`
    CREATE TABLE IF NOT EXISTS pipeline_runs (
      id TEXT PRIMARY KEY,
      pipeline_id TEXT NOT NULL,
      status TEXT NOT NULL,            -- running | completed | failed | aborted
      initial_input TEXT,              -- JSON：入口载荷
      steps_result TEXT,               -- JSON：{stepId: {status, output, error, durationMs}}
      final_output TEXT,               -- JSON：Summary/末步产物
      error TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      completed_at TEXT,
      FOREIGN KEY (pipeline_id) REFERENCES pipelines(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_pipeline_runs ON pipeline_runs(pipeline_id, created_at);
  `);

  // ========== v2 P4：操作审计日志 ==========
  // 谁在何时对什么对象做了什么关键动作。埋点范围：任务状态机变更（switch/park/resume/abandon）、
  // 产物治理（promote/archive/TTL 清理）、pipeline run、TTL cron 启停。
  // 只追加不修改（append-only），删除任务不级联（审计先于对象消亡留存）。
  db.exec(`
    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      action TEXT NOT NULL,            -- task.switch | task.park | task.resume | task.abandon |
                                      -- artifact.promote | artifact.archive | artifact.ttl_cleanup |
                                      -- session.bind | session.unbind | pipeline.run | cron.start | cron.stop
      actor TEXT,                      -- 触发者：user | bridge | cron | system
      object_type TEXT,                -- task | artifact | session | pipeline | cron
      object_id TEXT,                  -- 对象 id（task_id / artifact_id / pipeline_id / session_key）
      summary TEXT,                    -- 一句话人话描述
      detail TEXT,                     -- JSON：完整上下文（from/to 状态、原因、产物数等）
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_log(action, created_at);
    CREATE INDEX IF NOT EXISTS idx_audit_object ON audit_log(object_type, object_id);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);
  `);

  // ========== 插入默认专家（通用助手）==========
  const stmt = db.prepare('SELECT COUNT(*) as count FROM experts WHERE id = ?');
  const row = stmt.get('default-assistant');
  if (!row || row.count === 0) {
    db.prepare(`
      INSERT INTO experts (id, name, domain, description, system_prompt, keywords, is_active)
      VALUES (?, ?, ?, ?, ?, ?, 1)
    `).run(
      'default-assistant',
      '通用助手',
      'general',
      '通用的AI助手，适用于日常对话和一般任务',
      '你是一个强大、实用的AI助手。直接帮用户解决问题，不要说废话。先自己想办法，实在卡住再问。对外部操作谨慎，对内部操作大胆。',
      JSON.stringify([])
    );
  }
}

/**
 * 迁移辅助：列不存在时执行 ALTER（幂等）
 * @param {Database} db
 * @param {string} table
 * @param {string} column
 * @param {string} alterSql
 */
function _addColumnIfMissing(db, table, column, alterSql) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some(c => c.name === column)) {
    db.exec(alterSql);
  }
}
