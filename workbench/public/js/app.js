/**
 * 工作台AI助手 - 前端主应用（dsh 极简风格重构版）
 *
 * 面板：对话 / 任务 / 专家 / 知识库 / 工作空间 / 工作流 / 审计 / 监控
 * 数据：全部对接 3210 自有 API（SQLite），零后端改动
 * 设计：移植 harness-dashboard(51015) 的 dsh 极简风格
 */

const API = '/api';

// ========== API 调用封装 ==========

async function api(path, options = {}) {
  const res = await fetch(`${API}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// ========== 状态管理 ==========

const state = {
  activePanel: 'chat',
  currentConvId: null,
  conversations: [],
  tasks: [],
  experts: [],
  documents: [],
  artifacts: [],
  pipelines: [],
  config: null,
  auditItems: [],
  auditOffset: 0,
};

const SCENE_LABELS = {
  chat: '对话',
  tasks: '任务',
  experts: '专家',
  knowledge: '知识库',
  workspace: '工作空间',
  pipeline: '工作流',
  audit: '审计',
  monitor: '监控',
};

// ========== 初始化 ==========

async function init() {
  setupNavigation();
  setupChat();
  setupTasks();
  setupExperts();
  setupKnowledge();
  setupWorkspace();
  setupPipeline();
  setupAudit();
  setupMonitor();
  setupConfig();
  setupStatusBar();

  await loadConversations();
  await loadGatewayStatus();
}

// ========== 导航 ==========

function setupNavigation() {
  document.querySelectorAll('.nav-tab').forEach(tab => {
    tab.addEventListener('click', () => switchPanel(tab.dataset.panel));
  });
}

function switchPanel(name) {
  state.activePanel = name;
  document.querySelectorAll('.nav-tab').forEach(t => t.classList.toggle('active', t.dataset.panel === name));
  document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === `panel-${name}`));
  document.getElementById('sbScene').textContent = SCENE_LABELS[name] || name;

  // 加载对应面板的数据
  if (name === 'tasks') loadTasks();
  if (name === 'experts') loadExperts();
  if (name === 'knowledge') loadDocuments();
  if (name === 'workspace') loadWorkspace();
  if (name === 'pipeline') loadPipelines();
  if (name === 'audit') loadAudit(true);
  if (name === 'monitor') loadMonitor();
}

// ========== 对话模块 ==========

function setupChat() {
  const input = document.getElementById('chatInput');
  const sendBtn = document.getElementById('sendBtn');
  const newConvBtn = document.getElementById('newConvBtn');

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 120) + 'px';
  });
  sendBtn.addEventListener('click', sendMessage);
  newConvBtn.addEventListener('click', () => {
    state.currentConvId = null;
    document.getElementById('chatMessages').innerHTML = `
      <div class="chat-empty">
        <svg class="chat-empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
        <p>开始一个新对话</p>
        <p class="hint">输入消息，系统会自动路由到合适的专家</p>
      </div>`;
    document.getElementById('expertBadge').style.display = 'none';
  });
}

async function sendMessage() {
  const input = document.getElementById('chatInput');
  const msg = input.value.trim();
  if (!msg) return;

  input.value = '';
  input.style.height = 'auto';

  appendMessage('user', msg);
  const sendBtn = document.getElementById('sendBtn');
  sendBtn.disabled = true;
  sendBtn.classList.add('sending');

  try {
    const result = await api('/chat/chat', {
      method: 'POST',
      body: { message: msg, conversationId: state.currentConvId },
    });

    state.currentConvId = result.conversationId;
    appendMessage('assistant', result.content, result);

    // 显示专家信息
    const badge = document.getElementById('expertBadge');
    const nameEl = document.getElementById('expertName');
    if (result.expert && result.expert.name) {
      badge.style.display = 'flex';
      nameEl.textContent = result.expert.name;
      if (result.expert.matchedKeywords?.length > 0) {
        nameEl.textContent += ` (匹配: ${result.expert.matchedKeywords.join(', ')})`;
      }
    }

    // 刷新对话列表
    loadConversations();
  } catch (err) {
    appendMessage('assistant', `[错误] ${err.message}`);
  } finally {
    sendBtn.disabled = false;
    sendBtn.classList.remove('sending');
  }
}

function appendMessage(role, content, meta = null) {
  const container = document.getElementById('chatMessages');
  const empty = container.querySelector('.chat-empty');
  if (empty) empty.remove();

  const div = document.createElement('div');
  div.className = `chat-msg ${role}`;

  let html = '';
  if (role === 'assistant' && meta) {
    html += `<div class="chat-msg-role">${meta.model || ''} · 专家: ${meta.expert?.name || '通用'}</div>`;
  }
  html += escapeHtml(content);
  div.innerHTML = html;
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
}

async function loadConversations() {
  try {
    state.conversations = await api('/chat/conversations');
    renderConversations();
  } catch (err) {
    console.error('加载对话列表失败:', err);
  }
}

function renderConversations() {
  const list = document.getElementById('convList');
  if (state.conversations.length === 0) {
    list.innerHTML = '<div class="inline-msg" style="padding:12px 8px;font-size:11px;">暂无对话</div>';
    return;
  }
  list.innerHTML = state.conversations.map(conv => `
    <div class="sidebar-item ${conv.id === state.currentConvId ? 'active' : ''}" onclick="selectConversation('${conv.id}')">
      <div class="sidebar-item-title">${escapeHtml(conv.title)}</div>
      <div class="sidebar-item-meta">${conv.message_count || 0} 条消息 · ${formatDate(conv.updated_at)}</div>
    </div>
  `).join('');
}

async function selectConversation(convId) {
  state.currentConvId = convId;
  renderConversations();

  try {
    const history = await api(`/chat/conversations/${convId}`);
    const container = document.getElementById('chatMessages');
    container.innerHTML = '';

    if (history.length === 0) {
      container.innerHTML = '<div class="chat-empty"><p>暂无消息</p></div>';
      return;
    }

    for (const msg of history) {
      appendMessage(msg.role, msg.content);
    }
  } catch (err) {
    console.error('加载对话历史失败:', err);
  }
}

// ========== 任务模块（v2 P4：6 态状态机 + 切换 + 快照） ==========

const TASK_STATUS_LABELS = {
  pending: '待处理',
  in_progress: '进行中',
  parked: '已挂起',
  completed: '已完成',
  abandoned: '已放弃',
  deleted: '已删除',
};

function setupTasks() {
  document.getElementById('newTaskBtn').addEventListener('click', () => showTaskModal());
  document.getElementById('taskFilterStatus').addEventListener('change', () => loadTasks());
}

async function loadTasks() {
  try {
    const filter = document.getElementById('taskFilterStatus').value;
    const query = filter ? `?status=${filter}` : '';
    state.tasks = await api(`/tasks${query}`);
    renderTasks();

    const stats = await api('/tasks/stats');
    document.getElementById('statTotal').textContent = stats.total;
    document.getElementById('statPending').textContent = stats.pending;
    document.getElementById('statInProgress').textContent = stats.inProgress;
    document.getElementById('statParked').textContent = stats.parked;
    document.getElementById('statCompleted').textContent = stats.completed;
    document.getElementById('statAbandoned').textContent = stats.abandoned;
  } catch (err) {
    console.error('加载任务失败:', err);
  }
}

function renderTasks() {
  const list = document.getElementById('taskList');
  if (state.tasks.length === 0) {
    list.innerHTML = '<div class="inline-msg" style="padding:48px;">暂无任务</div>';
    return;
  }

  list.innerHTML = state.tasks.map(task => `
    <div class="task-card">
      <div class="task-card-header">
        <div>
          <div class="task-card-title">${escapeHtml(task.subject)}</div>
          ${task.description ? `<div class="task-card-desc">${escapeHtml(task.description)}</div>` : ''}
        </div>
        <span class="task-status-badge ${task.status}">${TASK_STATUS_LABELS[task.status] || task.status}</span>
      </div>
      <div class="task-card-meta">
        ${task.owner ? `<span>负责人: ${escapeHtml(task.owner)}</span>` : ''}
        ${task.parkReason ? `<span style="color:#d97706;">挂起原因: ${escapeHtml(task.parkReason)}</span>` : ''}
        ${task.sessionKey ? `<span title="${escapeHtml(task.sessionKey)}">会话: ...${escapeHtml(task.sessionKey.slice(-12))}</span>` : ''}
        ${task.isBlocked ? '<span style="color:#ef4444;">被阻塞</span>' : ''}
        <span>${formatDate(task.createdAt)}</span>
      </div>
      <div class="task-card-actions">
        ${task.status === 'pending' ? `<button class="btn-sm btn-primary" onclick="updateTaskStatus('${task.id}','in_progress')">开始</button>` : ''}
        ${task.status === 'in_progress' ? `<button class="btn-sm btn-primary" onclick="updateTaskStatus('${task.id}','completed')">完成</button>` : ''}
        ${['in_progress', 'pending'].includes(task.status) ? `<button class="btn-sm btn-park" onclick="parkTaskUi('${task.id}')">挂起</button>` : ''}
        ${task.status === 'parked' ? `<button class="btn-sm btn-primary" onclick="resumeTaskUi('${task.id}')">恢复</button>` : ''}
        ${task.status === 'parked' ? `<button class="btn-sm btn-secondary" onclick="showSwitchModal(null,'${task.id}')">切换到此任务</button>` : ''}
        ${['in_progress', 'pending', 'parked'].includes(task.status) ? `<button class="btn-sm btn-danger" onclick="abandonTaskUi('${task.id}')">放弃</button>` : ''}
        ${['parked', 'abandoned'].includes(task.status) ? `<button class="btn-sm btn-secondary" onclick="showSnapshotsModal('${task.id}')">快照</button>` : ''}
        <button class="btn-sm btn-secondary" onclick="showTaskModal('${task.id}')">编辑</button>
        <button class="btn-sm btn-danger" onclick="deleteTask('${task.id}')">删除</button>
      </div>
    </div>
  `).join('');
}

function showTaskModal(taskId = null) {
  const task = taskId ? state.tasks.find(t => t.id === taskId) : null;
  showModal(`
    <h2>${task ? '编辑任务' : '新建任务'}</h2>
    <div class="modal-form">
      <label>标题 *</label>
      <input type="text" id="taskSubject" value="${task ? escapeHtml(task.subject) : ''}" placeholder="例如：修复登录Bug" />
      <label>描述</label>
      <textarea id="taskDesc" placeholder="详细描述...">${task ? escapeHtml(task.description || '') : ''}</textarea>
      <label>负责人</label>
      <input type="text" id="taskOwner" value="${task ? escapeHtml(task.owner || '') : ''}" placeholder="负责人" />
      <label>优先级</label>
      <input type="number" id="taskPriority" value="${task ? task.priority : 0}" min="0" max="10" />
    </div>
    <div class="modal-actions">
      <button class="btn-secondary" onclick="closeModal()">取消</button>
      <button class="btn-primary" onclick="saveTask('${taskId || ''}')">保存</button>
    </div>
  `);
}

async function saveTask(taskId) {
  const data = {
    subject: document.getElementById('taskSubject').value,
    description: document.getElementById('taskDesc').value,
    owner: document.getElementById('taskOwner').value || null,
    priority: parseInt(document.getElementById('taskPriority').value) || 0,
  };

  try {
    if (taskId) {
      await api(`/tasks/${taskId}`, { method: 'PUT', body: data });
    } else {
      await api('/tasks', { method: 'POST', body: data });
    }
    closeModal();
    loadTasks();
  } catch (err) {
    alert('保存失败: ' + err.message);
  }
}

async function updateTaskStatus(taskId, status) {
  try {
    await api(`/tasks/${taskId}`, { method: 'PUT', body: { status } });
    loadTasks();
  } catch (err) {
    alert('更新失败: ' + err.message);
  }
}

async function deleteTask(taskId) {
  if (!confirm('确定删除此任务？')) return;
  try {
    await api(`/tasks/${taskId}`, { method: 'DELETE' });
    loadTasks();
  } catch (err) {
    alert('删除失败: ' + err.message);
  }
}

// ========== v2 P4：任务挂起 / 恢复 / 放弃 / 切换 / 快照 ==========

async function parkTaskUi(taskId) {
  const reasons = { user_switch: '用户切换', await_input: '等待输入', resource_block: '资源阻塞', auto_timeout: '自动超时' };
  const reason = prompt(
    `挂起原因：\n${Object.entries(reasons).map(([k, v]) => `${k}（${v}）`).join('\n')}\n\n输入原因代码（默认 user_switch）:`,
    'user_switch'
  );
  if (reason === null) return;
  try {
    await api(`/tasks/${taskId}/park`, { method: 'POST', body: { reason: reason.trim() || 'user_switch' } });
    loadTasks();
  } catch (err) {
    alert('挂起失败: ' + err.message);
  }
}

async function resumeTaskUi(taskId) {
  try {
    const result = await api(`/tasks/${taskId}/resume`, { method: 'POST' });
    const ctx = result.resumeContext;
    loadTasks();
    if (ctx?.digest) {
      showModal(`
        <h2>任务已恢复</h2>
        <div class="modal-form">
          <label>挂起时快照摘要</label>
          <div class="digest-box">${escapeHtml(ctx.digest)}</div>
          ${ctx.openQuestions?.length ? `<label>未决问题（${ctx.openQuestions.length}）</label>
          <ul style="padding-left:20px;font-size:12px;color:#d97706;">${ctx.openQuestions.map(q => `<li>${escapeHtml(String(q))}</li>`).join('')}</ul>` : ''}
        </div>
        <div class="modal-actions">
          <button class="btn-primary" onclick="closeModal()">知道了</button>
        </div>
      `);
    }
  } catch (err) {
    alert('恢复失败: ' + err.message);
  }
}

async function abandonTaskUi(taskId) {
  if (!confirm('确定放弃此任务？\n（放弃 ≠ 删除：保留快照与审计痕迹，默认 30 天后清理）')) return;
  try {
    await api(`/tasks/${taskId}/abandon`, { method: 'POST', body: {} });
    loadTasks();
  } catch (err) {
    alert('放弃失败: ' + err.message);
  }
}

/**
 * 切换任务对话框：三语义（park / queue / abandon）+ 目标任务选择 + sessionKey
 */
function showSwitchModal(fromTaskId = null, toTaskId = null) {
  const candidates = state.tasks.filter(t => !['deleted', 'abandoned'].includes(t.status));
  const current = fromTaskId
    ? state.tasks.find(t => t.id === fromTaskId)
    : state.tasks.find(t => t.status === 'in_progress');
  const otherTasks = candidates.filter(t => t.id !== current?.id);

  showModal(`
    <h2>切换任务</h2>
    <div class="modal-form">
      <label>当前任务（被切走）</label>
      <select id="switchFrom" ${fromTaskId ? 'disabled' : ''}>
        <option value="">（无）</option>
        ${candidates.map(t => `<option value="${t.id}" ${current?.id === t.id ? 'selected' : ''}>${escapeHtml(t.subject)} [${TASK_STATUS_LABELS[t.status]}]</option>`).join('')}
      </select>
      <label>原任务处理方式（切换语义）</label>
      <select id="switchAction">
        <option value="park">挂起 park（保留上下文，可恢复，默认）</option>
        <option value="queue">排队 queue（回到待处理队尾）</option>
        <option value="abandon">放弃 abandon（保留审计痕迹）</option>
      </select>
      <label>目标任务（切换到）</label>
      <select id="switchToExisting">
        <option value="">（新建任务，见下方标题）</option>
        ${otherTasks.map(t => `<option value="${t.id}" ${toTaskId === t.id ? 'selected' : ''}>${escapeHtml(t.subject)} [${TASK_STATUS_LABELS[t.status]}]</option>`).join('')}
      </select>
      <label>新任务标题（目标任务选"新建"时生效）</label>
      <input type="text" id="switchToNew" placeholder="例如：排查线上告警" />
      <label>OpenClaw 会话 Key（可选，切换后自动重绑映射）</label>
      <input type="text" id="switchSessionKey" value="${current?.sessionKey ? escapeHtml(current.sessionKey) : ''}" placeholder="agent:main:..." />
    </div>
    <div class="modal-actions">
      <button class="btn-secondary" onclick="closeModal()">取消</button>
      <button class="btn-primary" onclick="doSwitchTask()">执行切换</button>
    </div>
  `);
  if (fromTaskId) {
    const el = document.getElementById('switchFrom');
    el.dataset.taskId = fromTaskId;
  }
}

async function doSwitchTask() {
  const fromEl = document.getElementById('switchFrom');
  const fromTaskId = fromEl.dataset.taskId || fromEl.value || null;
  const action = document.getElementById('switchAction').value;
  const toExisting = document.getElementById('switchToExisting').value;
  const toNew = document.getElementById('switchToNew').value.trim();
  const sessionKey = document.getElementById('switchSessionKey').value.trim() || null;

  let toTask = null;
  if (toExisting) {
    toTask = { id: toExisting };
  } else if (toNew) {
    toTask = { subject: toNew };
  }

  if (!fromTaskId && !toTask) {
    alert('请至少提供当前任务或目标任务');
    return;
  }

  try {
    const result = await api('/chat/gateway/switch-task', {
      method: 'POST',
      body: { fromTaskId, toTask, action, sessionKey },
    });
    closeModal();
    const fromLabel = result.fromTask ? `「${result.fromTask.subject}」→ ${TASK_STATUS_LABELS[result.fromTask.status]}` : '（无前任务）';
    const toLabel = result.toTask ? `「${result.toTask.subject}」→ ${TASK_STATUS_LABELS[result.toTask.status]}` : '（仅处理原任务）';
    alert(`切换完成：\n原任务 ${fromLabel}\n目标任务 ${toLabel}${sessionKey ? '\n会话映射已同步' : ''}`);
    switchPanel('tasks');
    loadTasks();
  } catch (err) {
    alert('切换失败: ' + err.message);
  }
}

async function showSnapshotsModal(taskId) {
  try {
    const snapshots = await api(`/tasks/${taskId}/snapshots`);
    const task = state.tasks.find(t => t.id === taskId);
    const rows = (snapshots.items || snapshots).map(s => `
      <div class="snapshot-item">
        <div class="snapshot-head">
          <span class="snapshot-kind">${s.kind === 'park' ? '挂起快照' : s.kind === 'auto' ? '自动快照' : '手动快照'}</span>
          <span class="snapshot-time">${formatDate(s.createdAt)}</span>
        </div>
        ${s.digest ? `<div style="font-size:12px;color:#71717a;white-space:pre-wrap;">${escapeHtml(s.digest)}</div>` : ''}
        ${s.openQuestions?.length ? `<div style="margin-top:6px;font-size:11px;color:#d97706;">未决问题: ${s.openQuestions.map(q => escapeHtml(String(q))).join('；')}</div>` : ''}
        ${s.artifactIds?.length ? `<div style="margin-top:6px;font-size:11px;color:#0891b2;">关联产物 ${s.artifactIds.length} 个</div>` : ''}
      </div>
    `).join('');

    showModal(`
      <h2>任务快照 — ${escapeHtml(task?.subject || taskId.slice(0, 8))}</h2>
      <div class="modal-form" style="max-height:60vh;overflow-y:auto;">
        ${rows || '<div class="inline-msg">暂无快照</div>'}
      </div>
      <div class="modal-actions">
        <button class="btn-primary" onclick="closeModal()">关闭</button>
      </div>
    `);
  } catch (err) {
    alert('加载快照失败: ' + err.message);
  }
}

// ========== 专家模块（ExpertsPanel dsh 风格，真实数据） ==========

const EXPERT_ICONS = {
  general: '🔧', code: '💻', dev: '💻', engineering: '🔧', tech: '🔧',
  legal: '⚖️', law: '⚖️', finance: '📈', stock: '📈', financial: '📈',
  design: '🎨', ui: '🎨', video: '🎬', media: '🎬', marketing: '📣',
  data: '📊', analysis: '📊', research: '🔬', test: '🧪', qa: '🧪',
  api: '🔌', document: '📄', writing: '✍️', content: '📝', education: '🎓',
  security: '🛡️', ops: '🛠️', devops: '🛠️', default: '✨',
};

function expertIcon(domain) {
  return EXPERT_ICONS[(domain || '').toLowerCase()] || EXPERT_ICONS.default;
}

function setupExperts() {
  document.getElementById('newExpertBtn').addEventListener('click', () => showExpertModal());
  document.getElementById('seedExpertsBtn').addEventListener('click', async () => {
    try {
      const result = await api('/experts/seed', { method: 'POST' });
      alert(`已创建 ${result.created} 个预置专家`);
      loadExperts();
    } catch (err) {
      alert(err.message);
    }
  });
}

async function loadExperts() {
  try {
    state.experts = await api('/experts');
    renderExperts();
  } catch (err) {
    console.error('加载专家失败:', err);
  }
}

function renderExperts() {
  const list = document.getElementById('expertList');
  const countEl = document.getElementById('expertCount');
  if (countEl) countEl.textContent = state.experts.length;

  if (state.experts.length === 0) {
    list.innerHTML = '<div class="empty-dashed"><span style="font-size:24px;">✨</span><p class="main">暂无专家</p><p class="sub">点击右上角「创建预置专家」快速开始</p></div>';
    return;
  }

  list.innerHTML = state.experts.map(expert => `
    <div class="expert-card" onclick="showExpertModal('${expert.id}')" title="点击编辑">
      <span class="expert-card-icon">${expertIcon(expert.domain)}</span>
      <div class="expert-card-body">
        <div class="expert-card-name">${escapeHtml(expert.name)}</div>
        <div class="expert-card-desc">${escapeHtml(expert.description || '')}${expert.keywords?.length ? ` · ${expert.keywords.slice(0, 4).map(k => '#' + escapeHtml(k)).join(' ')}` : ''}</div>
      </div>
      <div class="expert-card-actions" onclick="event.stopPropagation()">
        <button class="btn-sm btn-secondary" onclick="showExpertModal('${expert.id}')">编辑</button>
        <button class="btn-sm btn-danger" onclick="deleteExpert('${expert.id}')">删除</button>
      </div>
      <svg class="expert-card-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>
    </div>
  `).join('');
}

function showExpertModal(expertId = null) {
  const expert = expertId ? state.experts.find(e => e.id === expertId) : null;
  showModal(`
    <h2>${expert ? '编辑专家' : '新建专家'}</h2>
    <div class="modal-form">
      <label>名称 *</label>
      <input type="text" id="expertName" value="${expert ? escapeHtml(expert.name) : ''}" placeholder="例如：法律顾问" />
      <label>领域</label>
      <input type="text" id="expertDomain" value="${expert ? escapeHtml(expert.domain) : ''}" placeholder="例如：legal" />
      <label>描述</label>
      <textarea id="expertDesc">${expert ? escapeHtml(expert.description || '') : ''}</textarea>
      <label>系统提示词 *</label>
      <textarea id="expertPrompt" style="min-height:120px;">${expert ? escapeHtml(expert.systemPrompt || '') : ''}</textarea>
      <label>关键词（逗号分隔）</label>
      <input type="text" id="expertKeywords" value="${expert ? expert.keywords?.join(', ') : ''}" placeholder="法律,律师,合同" />
      <label>温度 (0-2)</label>
      <input type="number" id="expertTemp" value="${expert ? expert.temperature : 0.7}" step="0.1" min="0" max="2" />
      <label>指定模型（可选）</label>
      <input type="text" id="expertModel" value="${expert?.model || ''}" placeholder="留空使用默认模型" />
    </div>
    <div class="modal-actions">
      <button class="btn-secondary" onclick="closeModal()">取消</button>
      <button class="btn-primary" onclick="saveExpert('${expertId || ''}')">保存</button>
    </div>
  `);
}

async function saveExpert(expertId) {
  const data = {
    name: document.getElementById('expertName').value,
    domain: document.getElementById('expertDomain').value || 'general',
    description: document.getElementById('expertDesc').value,
    systemPrompt: document.getElementById('expertPrompt').value,
    keywords: document.getElementById('expertKeywords').value.split(',').map(k => k.trim()).filter(Boolean),
    temperature: parseFloat(document.getElementById('expertTemp').value) || 0.7,
    model: document.getElementById('expertModel').value || null,
  };

  try {
    if (expertId) {
      await api(`/experts/${expertId}`, { method: 'PUT', body: data });
    } else {
      await api('/experts', { method: 'POST', body: data });
    }
    closeModal();
    loadExperts();
  } catch (err) {
    alert('保存失败: ' + err.message);
  }
}

async function deleteExpert(expertId) {
  if (!confirm('确定删除此专家？')) return;
  try {
    await api(`/experts/${expertId}`, { method: 'DELETE' });
    loadExperts();
  } catch (err) {
    alert('删除失败: ' + err.message);
  }
}

// ========== 知识库模块 ==========

function setupKnowledge() {
  document.getElementById('newDocBtn').addEventListener('click', () => showDocModal());
  document.getElementById('rebuildIndexBtn').addEventListener('click', async () => {
    try {
      const result = await api('/knowledge/rebuild', { method: 'POST' });
      alert(`索引重建完成：${result.documentCount} 个文档，${result.totalChunks} 个块`);
      loadDocuments();
    } catch (err) {
      alert(err.message);
    }
  });
  document.getElementById('kbSearchBtn').addEventListener('click', searchKnowledge);
  document.getElementById('kbSearchInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') searchKnowledge();
  });
}

async function loadDocuments() {
  try {
    state.documents = await api('/knowledge/documents');
    const stats = await api('/knowledge/stats');
    renderDocuments();
    renderKbStats(stats);
  } catch (err) {
    console.error('加载文档失败:', err);
  }
}

function renderKbStats(stats) {
  const el = document.getElementById('kbStats');
  el.innerHTML = `
    <div class="stat-card"><span class="stat-value">${stats.documents?.total || 0}</span><span class="stat-label">文档</span></div>
    <div class="stat-card"><span class="stat-value">${stats.chunks || 0}</span><span class="stat-label">文本块</span></div>
    <div class="stat-card"><span class="stat-value">${stats.indexEntries || 0}</span><span class="stat-label">索引项</span></div>
  `;
}

function renderDocuments() {
  const list = document.getElementById('kbDocList');
  if (state.documents.length === 0) {
    list.innerHTML = '<div class="inline-msg" style="padding:48px;">暂无文档</div>';
    return;
  }
  list.innerHTML = state.documents.map(doc => `
    <div class="kb-doc-card">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
        <div>
          <div class="kb-doc-title">${escapeHtml(doc.title)}</div>
          <div class="kb-doc-meta">分类: ${escapeHtml(doc.category)} | ${doc.wordCount} 字 | ${doc.chunkCount} 块 | ${formatDate(doc.updatedAt)}</div>
        </div>
        <div style="display:flex;gap:4px;flex-shrink:0;">
          <button class="btn-sm btn-secondary" onclick="showDocModal('${doc.id}')">编辑</button>
          <button class="btn-sm btn-danger" onclick="deleteDoc('${doc.id}')">删除</button>
        </div>
      </div>
    </div>
  `).join('');
}

function showDocModal(docId = null) {
  const doc = docId ? state.documents.find(d => d.id === docId) : null;
  showModal(`
    <h2>${doc ? '编辑文档' : '添加文档'}</h2>
    <div class="modal-form">
      <label>标题 *</label>
      <input type="text" id="docTitle" value="${doc ? escapeHtml(doc.title) : ''}" placeholder="文档标题" />
      <label>分类</label>
      <input type="text" id="docCategory" value="${doc ? escapeHtml(doc.category || '') : ''}" placeholder="例如：技术文档" />
      <label>内容 *</label>
      <textarea id="docContent" style="min-height:200px;">${doc ? escapeHtml(doc.content || '') : ''}</textarea>
      <label>标签（逗号分隔）</label>
      <input type="text" id="docTags" value="${doc ? (doc.tags || []).join(', ') : ''}" placeholder="tag1, tag2" />
    </div>
    <div class="modal-actions">
      <button class="btn-secondary" onclick="closeModal()">取消</button>
      <button class="btn-primary" onclick="saveDoc('${docId || ''}')">保存</button>
    </div>
  `);
}

async function saveDoc(docId) {
  const data = {
    title: document.getElementById('docTitle').value,
    category: document.getElementById('docCategory').value || '未分类',
    content: document.getElementById('docContent').value,
    tags: document.getElementById('docTags').value.split(',').map(t => t.trim()).filter(Boolean),
  };

  try {
    if (docId) {
      await api(`/knowledge/documents/${docId}`, { method: 'PUT', body: data });
    } else {
      await api('/knowledge/documents', { method: 'POST', body: data });
    }
    closeModal();
    loadDocuments();
  } catch (err) {
    alert('保存失败: ' + err.message);
  }
}

async function deleteDoc(docId) {
  if (!confirm('确定删除此文档？')) return;
  try {
    await api(`/knowledge/documents/${docId}`, { method: 'DELETE' });
    loadDocuments();
  } catch (err) {
    alert('删除失败: ' + err.message);
  }
}

async function searchKnowledge() {
  const query = document.getElementById('kbSearchInput').value.trim();
  if (!query) return;

  const resultsEl = document.getElementById('kbResults');
  resultsEl.innerHTML = '<div class="inline-msg"><span class="loading"></span> 搜索中...</div>';

  try {
    const result = await api('/knowledge/search', { method: 'POST', body: { query } });
    if (result.results.length === 0) {
      resultsEl.innerHTML = '<div class="inline-msg">未找到相关内容</div>';
      return;
    }
    resultsEl.innerHTML = result.results.map(r => `
      <div class="kb-result-item">
        <div class="kb-result-title">${escapeHtml(r.documentTitle)}</div>
        <div class="kb-result-content">${escapeHtml(r.content.substring(0, 200))}${r.content.length > 200 ? '...' : ''}</div>
        <div class="kb-result-score">相关度: ${r.score.toFixed(4)} | 分类: ${escapeHtml(r.category || '未分类')}</div>
      </div>
    `).join('');
  } catch (err) {
    resultsEl.innerHTML = `<div class="inline-err">搜索失败: ${escapeHtml(err.message)}</div>`;
  }
}

// ========== 工作空间模块（v2 P1：产物治理，新增面板） ==========

const LIFECYCLE_LABELS = { ephemeral: 'ephemeral', working: 'working', deliverable: 'deliverable', archival: 'archival' };
const KIND_LABELS = { file: '文件', code_snippet: '代码', analysis: '分析', plan: '方案', report: '报告', data: '数据' };

function setupWorkspace() {
  document.getElementById('wsFilterLifecycle').addEventListener('change', loadArtifacts);
  document.getElementById('wsFilterKind').addEventListener('change', loadArtifacts);
  document.getElementById('wsCleanupBtn').addEventListener('click', async () => {
    if (!confirm('立即执行一轮 TTL 清理？（过期产物 + 过期会话映射）')) return;
    try {
      const result = await api('/workspace/ttl-cleanup/run', { method: 'POST' });
      alert(`清理完成：产物 ${result.artifacts?.removed ?? 0} 个，会话映射 ${result.sessions?.removed ?? 0} 条`);
      loadWorkspace();
    } catch (err) {
      alert('清理失败: ' + err.message);
    }
  });
}

async function loadWorkspace() {
  try {
    const stats = await api('/workspace/stats');
    renderWorkspaceStats(stats);
    await loadArtifacts();
  } catch (err) {
    console.error('加载工作空间失败:', err);
  }
}

function renderWorkspaceStats(stats) {
  const el = document.getElementById('wsStats');
  const counts = stats.counts || {};
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  el.innerHTML = `
    <div class="stat-card"><span class="stat-value">${total}</span><span class="stat-label">产物总数</span></div>
    <div class="stat-card"><span class="stat-value">${counts.ephemeral || 0}</span><span class="stat-label">ephemeral</span></div>
    <div class="stat-card"><span class="stat-value">${counts.working || 0}</span><span class="stat-label">working</span></div>
    <div class="stat-card"><span class="stat-value" style="color:#059669;">${counts.deliverable || 0}</span><span class="stat-label">deliverable</span></div>
    <div class="stat-card"><span class="stat-value">${counts.archival || 0}</span><span class="stat-label">archival</span></div>
    <div class="stat-card"><span class="stat-value">${formatBytes(stats.totalBytes)}</span><span class="stat-label">占用</span></div>
  `;
}

async function loadArtifacts() {
  try {
    const lifecycle = document.getElementById('wsFilterLifecycle').value;
    const kind = document.getElementById('wsFilterKind').value;
    const params = new URLSearchParams();
    if (lifecycle) params.set('lifecycle', lifecycle);
    if (kind) params.set('kind', kind);
    const qs = params.toString();
    state.artifacts = await api(`/workspace${qs ? '?' + qs : ''}`);
    renderArtifacts();
  } catch (err) {
    console.error('加载产物失败:', err);
  }
}

function renderArtifacts() {
  const list = document.getElementById('wsList');
  if (state.artifacts.length === 0) {
    list.innerHTML = '<div class="empty-dashed"><span style="font-size:24px;">📦</span><p class="main">暂无产物</p><p class="sub">bridge 自动捕获写文件产物 · 标题须 ws:/task: 前缀</p></div>';
    return;
  }

  list.innerHTML = state.artifacts.map(a => {
    const title = escapeHtml(a.title || '');
    const prefixMatch = a.title ? a.title.match(/^(ws:|task:)/) : null;
    const titleHtml = prefixMatch
      ? `<span class="prefix">${escapeHtml(prefixMatch[1])}</span>${title.slice(prefixMatch[1].length)}`
      : title;
    return `
    <div class="artifact-card">
      <div class="artifact-card-header">
        <div>
          <div class="artifact-title">${titleHtml}</div>
          ${a.summary ? `<div class="artifact-summary">${escapeHtml(a.summary)}</div>` : ''}
        </div>
        <span class="lifecycle-badge ${a.lifecycle}">${LIFECYCLE_LABELS[a.lifecycle] || a.lifecycle}</span>
      </div>
      <div class="artifact-meta">
        ${a.kind ? `<span class="kind-tag">${KIND_LABELS[a.kind] || a.kind}</span>` : ''}
        ${a.byteSize ? `<span>${formatBytes(a.byteSize)}</span>` : ''}
        ${a.ownerExpertId ? `<span>专家: ${escapeHtml(String(a.ownerExpertId).slice(0, 12))}</span>` : ''}
        ${a.workspaceKey ? `<span>空间: ${escapeHtml(a.workspaceKey)}</span>` : ''}
        <span>${formatDate(a.createdAt)}</span>
        ${a.expiresAt ? `<span style="color:#d97706;">过期: ${formatDate(a.expiresAt)}</span>` : ''}
      </div>
      <div class="artifact-actions">
        <button class="btn-sm btn-secondary" onclick="showArtifactModal('${a.id}')">查看</button>
        ${['ephemeral', 'working'].includes(a.lifecycle) ? `<button class="btn-sm btn-secondary" onclick="archiveArtifact('${a.id}')">归档</button>` : ''}
        ${['working', 'deliverable'].includes(a.lifecycle) ? `<button class="btn-sm btn-primary" onclick="promoteArtifact('${a.id}')">提升到知识库</button>` : ''}
      </div>
    </div>`;
  }).join('');
}

async function showArtifactModal(artifactId) {
  try {
    const a = await api(`/workspace/${artifactId}`);
    showModal(`
      <h2>产物详情</h2>
      <div class="modal-form">
        <label>标题</label>
        <div style="font-size:13px;font-weight:500;word-break:break-all;">${escapeHtml(a.title)}</div>
        ${a.summary ? `<label>摘要</label><div style="font-size:12px;color:#52525b;">${escapeHtml(a.summary)}</div>` : ''}
        <label>类型 / 生命周期</label>
        <div style="display:flex;gap:8px;align-items:center;">
          <span class="kind-tag">${KIND_LABELS[a.kind] || a.kind}</span>
          <span class="lifecycle-badge ${a.lifecycle}">${LIFECYCLE_LABELS[a.lifecycle] || a.lifecycle}</span>
        </div>
        ${a.path ? `<label>路径</label><div style="font-size:12px;color:#52525b;word-break:break-all;">${escapeHtml(a.path)}</div>` : ''}
        ${a.content ? `<label>内容</label><div class="digest-box">${escapeHtml(a.content.substring(0, 3000))}${a.content.length > 3000 ? '…' : ''}</div>` : ''}
        <label>元数据</label>
        <div style="font-size:11px;color:#a1a1aa;line-height:1.8;">
          ${a.tags?.length ? `<div>标签: ${a.tags.map(t => '#' + escapeHtml(t)).join(' ')}</div>` : ''}
          <div>创建: ${formatDate(a.createdAt)}</div>
          ${a.expiresAt ? `<div>过期: ${formatDate(a.expiresAt)}</div>` : ''}
        </div>
      </div>
      <div class="modal-actions">
        <button class="btn-primary" onclick="closeModal()">关闭</button>
      </div>
    `);
  } catch (err) {
    alert('加载产物失败: ' + err.message);
  }
}

async function archiveArtifact(artifactId) {
  if (!confirm('归档此产物？（lifecycle → archival，保留 1 年）')) return;
  try {
    await api(`/workspace/${artifactId}/archive`, { method: 'POST' });
    loadArtifacts();
  } catch (err) {
    alert('归档失败: ' + err.message);
  }
}

async function promoteArtifact(artifactId) {
  const a = state.artifacts.find(x => x.id === artifactId);
  showModal(`
    <h2>提升产物到知识库</h2>
    <p style="font-size:12px;color:#71717a;margin-bottom:12px;">「${escapeHtml(a?.title || '')}」将写入 knowledge_documents（单向门，不可重复提升）</p>
    <div class="modal-form">
      <label>分类</label>
      <input type="text" id="promoteCategory" value="产物归档" />
      <label>标签（逗号分隔）</label>
      <input type="text" id="promoteTags" value="${a?.tags?.join(', ') || ''}" />
    </div>
    <div class="modal-actions">
      <button class="btn-secondary" onclick="closeModal()">取消</button>
      <button class="btn-primary" onclick="doPromoteArtifact('${artifactId}')">确认提升</button>
    </div>
  `);
}

async function doPromoteArtifact(artifactId) {
  try {
    const result = await api(`/workspace/${artifactId}/promote`, {
      method: 'POST',
      body: {
        category: document.getElementById('promoteCategory').value || '产物归档',
        tags: document.getElementById('promoteTags').value.split(',').map(t => t.trim()).filter(Boolean),
      },
    });
    closeModal();
    alert(`已提升至知识库：${result.docId ? '文档 ' + result.docId.slice(0, 8) + '…' : '完成'}`);
    loadArtifacts();
  } catch (err) {
    alert('提升失败: ' + err.message);
  }
}

// ========== 工作流模块（v2 P3：pipeline DAG，新增面板） ==========

function setupPipeline() {
  document.getElementById('newPipelineBtn').addEventListener('click', () => showPipelineModal());
  document.getElementById('refreshPipelineBtn').addEventListener('click', loadPipelines);
}

async function loadPipelines() {
  try {
    state.pipelines = await api('/pipelines');
    renderPipelines();
  } catch (err) {
    console.error('加载 pipeline 失败:', err);
  }
}

function renderPipelines() {
  const list = document.getElementById('pipelineList');
  if (state.pipelines.length === 0) {
    list.innerHTML = '<div class="empty-dashed"><span style="font-size:24px;">🔄</span><p class="main">暂无工作流</p><p class="sub">点击右上角「新建流程」创建 DAG 声明</p></div>';
    return;
  }

  list.innerHTML = state.pipelines.map(p => {
    const steps = p.dag?.steps || {};
    const stepIds = Object.keys(steps);
    return `
    <div class="pipeline-card">
      <div class="pipeline-card-header">
        <div>
          <div class="pipeline-name">${escapeHtml(p.name)}</div>
          ${p.description ? `<div class="pipeline-desc">${escapeHtml(p.description)}</div>` : ''}
        </div>
        <span class="task-status-badge ${p.isActive ? 'in_progress' : 'abandoned'}">${p.isActive ? '启用' : '停用'}</span>
      </div>
      <div class="pipeline-meta">
        <span>${stepIds.length} 个步骤</span>
        <span>${p.dag?.summary?.enabled === false ? '无汇总' : '含汇总'}</span>
        <span>更新: ${formatDate(p.updatedAt)}</span>
      </div>
      <div class="pipeline-dag">
        ${stepIds.map((sid, i) => `
          ${i > 0 ? '<div class="dag-arrow"></div>' : ''}
          <div class="dag-node pending" title="${escapeHtml(steps[sid].expertName || steps[sid].expertId || '')} · onError=${escapeHtml(steps[sid].onError || 'fail')}">
            <span class="dag-step-name">${escapeHtml(sid)}</span>
            <span class="dag-expert">${escapeHtml(steps[sid].expertName || steps[sid].expertId || '?')}</span>
          </div>
        `).join('')}
      </div>
      <div class="pipeline-actions">
        <button class="btn-sm btn-primary" onclick="runPipelineUi('${p.id}')" ${p.isActive ? '' : 'disabled'}>运行</button>
        <button class="btn-sm btn-secondary" onclick="showPipelineRuns('${p.id}')">运行历史</button>
        <button class="btn-sm btn-secondary" onclick="showPipelineModal('${p.id}')">编辑</button>
        ${p.isActive ? `<button class="btn-sm btn-danger" onclick="deactivatePipeline('${p.id}')">停用</button>` : ''}
      </div>
    </div>`;
  }).join('');
}

function showPipelineModal(pipelineId = null) {
  const p = pipelineId ? state.pipelines.find(x => x.id === pipelineId) : null;
  showModal(`
    <h2>${p ? '编辑工作流' : '新建工作流'}</h2>
    <div class="modal-form">
      <label>名称 *</label>
      <input type="text" id="pipeName" value="${p ? escapeHtml(p.name) : ''}" placeholder="例如：调研→分析→报告" />
      <label>描述</label>
      <input type="text" id="pipeDesc" value="${p ? escapeHtml(p.description || '') : ''}" placeholder="一句话描述" />
      <label>DAG 声明（JSON）*</label>
      <textarea id="pipeDag" style="min-height:200px;font-family:ui-monospace,monospace;font-size:11px;" placeholder='{"steps":{"research":{"expertId":"expert-id","inputFrom":{"topic":"$initial.topic"}}},"summary":{}}'>${p ? escapeHtml(JSON.stringify(p.dag, null, 2)) : ''}</textarea>
      <p style="font-size:10px;color:#a1a1aa;">steps 必填（expertId 或 expertName）；inputFrom 引用 $initial / $stepId；onError: fail|skip|fallback</p>
    </div>
    <div class="modal-actions">
      <button class="btn-secondary" onclick="closeModal()">取消</button>
      <button class="btn-primary" onclick="savePipeline('${pipelineId || ''}')">保存</button>
    </div>
  `);
}

async function savePipeline(pipelineId) {
  let dag;
  try {
    dag = JSON.parse(document.getElementById('pipeDag').value);
  } catch (e) {
    alert('DAG JSON 解析失败: ' + e.message);
    return;
  }
  const data = {
    name: document.getElementById('pipeName').value,
    description: document.getElementById('pipeDesc').value,
    dag,
  };
  try {
    if (pipelineId) {
      await api(`/pipelines/${pipelineId}`, { method: 'PUT', body: data });
    } else {
      await api('/pipelines', { method: 'POST', body: data });
    }
    closeModal();
    loadPipelines();
  } catch (err) {
    alert('保存失败: ' + err.message);
  }
}

async function runPipelineUi(pipelineId) {
  const p = state.pipelines.find(x => x.id === pipelineId);
  if (!p) return;
  const steps = p.dag?.steps || {};
  const sampleInput = {};
  // 从第一步的 inputFrom 构造简单示例输入
  const firstStep = steps[Object.keys(steps)[0]];
  if (firstStep?.inputFrom) {
    for (const [field, ref] of Object.entries(firstStep.inputFrom)) {
      if (String(ref).startsWith('$initial.')) {
        const key = String(ref).replace('$initial.', '');
        sampleInput[key] = '示例输入';
      }
    }
  }
  const inputJson = Object.keys(sampleInput).length
    ? JSON.stringify(sampleInput)
    : prompt(`输入 pipeline 初始输入（JSON，或留空）:`, '{}');
  if (inputJson === null) return;
  let input = {};
  try { input = JSON.parse(inputJson || '{}'); } catch (e) { alert('JSON 解析失败'); return; }

  try {
    const result = await api(`/pipelines/${pipelineId}/run`, { method: 'POST', body: { input } });
    alert(`✅ 已触发执行：${result.status === 'failed' ? '失败 - ' + (result.error || '') : '完成'}\nrunId: ${(result.runId || result.id || '').slice(0, 8)}…`);
    showPipelineRuns(pipelineId);
    loadPipelines();
  } catch (err) {
    alert('运行失败: ' + err.message);
  }
}

async function showPipelineRuns(pipelineId) {
  const p = state.pipelines.find(x => x.id === pipelineId);
  try {
    const runs = await api(`/pipelines/${pipelineId}/runs?limit=10`);
    const rows = runs.map(r => {
      // DAG 节点状态
      const sr = r.stepsResult || {};
      const stepNodes = Object.keys(sr).map((sid, i) => {
        const st = sr[sid]?.status || 'pending';
        const cls = st === 'completed' || st === 'completed_via_fallback' ? 'completed' : st === 'failed' ? 'failed' : st === 'running' ? 'running' : 'pending';
        const marker = st === 'completed' || st === 'completed_via_fallback' ? '✓' : st === 'failed' ? '!' : st === 'running' ? '•' : '';
        return `${i > 0 ? '<div class="dag-arrow ' + (cls === 'completed' ? 'completed' : '') + '"></div>' : ''}
          <div class="dag-node ${cls}" title="${escapeHtml(sid)}: ${st}${sr[sid]?.error ? ' - ' + escapeHtml(String(sr[sid].error).slice(0, 80)) : ''}">
            <span class="dag-step-name">${escapeHtml(sid.slice(0, 8))}</span>
            <span style="font-size:12px;">${marker}</span>
          </div>`;
      }).join('');
      return `
        <div class="snapshot-item">
          <div class="snapshot-head">
            <span class="snapshot-kind"><span class="run-status-badge ${r.status}">${r.status}</span></span>
            <span class="snapshot-time">${formatDate(r.createdAt)}${r.completedAt ? ' · ' + formatDate(r.completedAt) : ''}</span>
          </div>
          <div class="pipeline-dag" style="border-top:none;padding-top:0;">${stepNodes || '<span style="font-size:11px;color:#a1a1aa;">无步骤结果</span>'}</div>
          ${r.finalOutput ? `<div style="margin-top:8px;"><label style="font-size:11px;color:#71717a;">最终输出</label><div class="digest-box" style="max-height:160px;">${escapeHtml(typeof r.finalOutput === 'string' ? r.finalOutput : JSON.stringify(r.finalOutput, null, 2))}</div></div>` : ''}
          ${r.error ? `<div style="margin-top:6px;font-size:11px;color:#ef4444;">${escapeHtml(r.error)}</div>` : ''}
        </div>`;
    }).join('');

    showModal(`
      <h2>运行历史 — ${escapeHtml(p?.name || '')}</h2>
      <div class="modal-form" style="max-height:62vh;overflow-y:auto;">
        ${rows || '<div class="inline-msg">暂无运行记录</div>'}
      </div>
      <div class="modal-actions">
        <button class="btn-primary" onclick="closeModal()">关闭</button>
      </div>
    `);
  } catch (err) {
    alert('加载运行历史失败: ' + err.message);
  }
}

async function deactivatePipeline(pipelineId) {
  if (!confirm('停用此工作流？（软删，可重新启用）')) return;
  try {
    await api(`/pipelines/${pipelineId}`, { method: 'DELETE' });
    loadPipelines();
  } catch (err) {
    alert('停用失败: ' + err.message);
  }
}

// ========== 审计模块（v2 P4） ==========

function setupAudit() {
  document.getElementById('auditFilterAction').addEventListener('change', () => loadAudit(true));
  document.getElementById('auditRefreshBtn').addEventListener('click', () => loadAudit(true));
  document.getElementById('auditLoadMoreBtn').addEventListener('click', () => loadAudit(false));
}

async function loadAudit(reset = false) {
  try {
    if (reset) {
      state.auditOffset = 0;
      state.auditItems = [];
    }
    const action = document.getElementById('auditFilterAction').value;
    const query = `?limit=50&offset=${state.auditOffset || 0}${action ? `&action=${encodeURIComponent(action)}` : ''}`;
    const result = await api(`/audit${query}`);
    state.auditItems = (state.auditItems || []).concat(result.items);
    state.auditOffset = (state.auditOffset || 0) + result.items.length;

    const list = document.getElementById('auditList');
    if (state.auditItems.length === 0) {
      list.innerHTML = '<div class="inline-msg" style="padding:48px;">暂无审计记录</div>';
      document.getElementById('auditLoadMoreBtn').style.display = 'none';
      return;
    }
    document.getElementById('auditLoadMoreBtn').style.display =
      state.auditItems.length >= result.total ? 'none' : 'inline-block';

    const actorLabels = { user: '用户', bridge: 'Bridge', cron: '定时', system: '系统' };
    list.innerHTML = state.auditItems.map(a => `
      <div class="audit-item">
        <div class="audit-item-head">
          <span class="audit-action-tag action-${escapeHtml((a.action || '').split('.')[0])}">${escapeHtml(a.action)}</span>
          <span class="audit-actor">${actorLabels[a.actor] || a.actor || '-'}</span>
          <span class="audit-time">${formatDate(a.createdAt)}</span>
        </div>
        <div class="audit-summary">${escapeHtml(a.summary || '')}</div>
        ${a.detail ? `<details class="audit-detail"><summary>详情</summary><pre>${escapeHtml(JSON.stringify(a.detail, null, 2))}</pre></details>` : ''}
      </div>
    `).join('');
  } catch (err) {
    console.error('加载审计失败:', err);
  }
}

// ========== 监控模块（v2 P4） ==========

function setupMonitor() {
  document.getElementById('monitorRefreshBtn').addEventListener('click', loadMonitor);
}

async function loadMonitor() {
  const el = document.getElementById('monitorOverview');
  el.innerHTML = '<div class="inline-msg" style="padding:48px;"><span class="loading"></span> 加载中...</div>';
  try {
    const m = await api('/monitor/overview');
    const bytes = m.dbBytes != null ? formatBytes(m.dbBytes) : '-';
    const cronStatus = m.ttlCron.running
      ? `<span style="color:#10b981;">● 运行中（每 ${m.ttlCron.intervalMinutes} 分钟）</span>`
      : (m.ttlCron.envDisabled ? '<span style="color:#f59e0b;">● 已禁用（WORKBENCH_TTL_CRON=off）</span>' : '<span style="color:#ef4444;">● 已停止</span>');

    el.innerHTML = `
      <div class="task-stats" style="margin-bottom:14px;padding:0 0 14px;">
        <div class="stat-card"><span class="stat-value">${m.tasks.total}</span><span class="stat-label">任务总数</span></div>
        <div class="stat-card"><span class="stat-value stat-parked">${m.tasks.parked}</span><span class="stat-label">已挂起</span></div>
        <div class="stat-card"><span class="stat-value">${m.sessions.active}</span><span class="stat-label">活跃会话映射</span></div>
        <div class="stat-card"><span class="stat-value">${Object.values(m.workspace.counts).reduce((a, b) => a + b, 0)}</span><span class="stat-label">工作区产物</span></div>
        <div class="stat-card"><span class="stat-value">${m.workspace.promotedCount}</span><span class="stat-label">已提升知识库</span></div>
        <div class="stat-card"><span class="stat-value">${m.pipeline7d.successRate != null ? (m.pipeline7d.successRate * 100).toFixed(0) + '%' : '-'}</span><span class="stat-label">Pipeline 7天成功率</span></div>
      </div>

      <div class="monitor-grid">
        <div class="monitor-card">
          <h3>产物生命周期分布</h3>
          <div class="monitor-kv"><span>ephemeral（24h 自动清）</span><b>${m.workspace.counts.ephemeral}</b></div>
          <div class="monitor-kv"><span>working（任务终态后 7 天）</span><b>${m.workspace.counts.working}</b></div>
          <div class="monitor-kv"><span>deliverable（永不自动清）</span><b>${m.workspace.counts.deliverable}</b></div>
          <div class="monitor-kv"><span>archival（1 年）</span><b>${m.workspace.counts.archival}</b></div>
          <div class="monitor-kv"><span>占用字节</span><b>${formatBytes(m.workspace.totalBytes)}</b></div>
        </div>
        <div class="monitor-card">
          <h3>会话映射（R3）</h3>
          <div class="monitor-kv"><span>活跃</span><b>${m.sessions.active}</b></div>
          <div class="monitor-kv"><span>已过期待清</span><b>${m.sessions.expired}</b></div>
          <div class="monitor-kv"><span>会话总数（对话域）</span><b>${m.conversations}</b></div>
        </div>
        <div class="monitor-card">
          <h3>TTL 清理 Cron</h3>
          <div class="monitor-kv"><span>状态</span><b>${cronStatus}</b></div>
          <div class="monitor-actions">
            <button class="btn-sm btn-primary" onclick="ttlCronControl('start')">启动</button>
            <button class="btn-sm btn-secondary" onclick="ttlCronControl('stop')">停止</button>
            <button class="btn-sm btn-secondary" onclick="runTtlCleanupNow()">立即清理一轮</button>
          </div>
        </div>
        <div class="monitor-card">
          <h3>系统</h3>
          <div class="monitor-kv"><span>运行时长</span><b>${formatUptime(m.uptimeSec)}</b></div>
          <div class="monitor-kv"><span>Node 版本</span><b>${m.nodeVersion}</b></div>
          <div class="monitor-kv"><span>数据库大小</span><b>${bytes}</b></div>
        </div>
      </div>

      <div class="monitor-card" style="margin-top:14px;">
        <h3>近 7 天审计动作分布</h3>
        ${m.audit7d?.length ? m.audit7d.map(a => `
          <div class="monitor-kv"><span>${escapeHtml(a.action)}</span><b>${a.count}</b></div>
        `).join('') : '<div style="color:#999;">暂无记录</div>'}
      </div>
    `;
  } catch (err) {
    el.innerHTML = `<div class="inline-err">监控加载失败: ${escapeHtml(err.message)}</div>`;
  }
}

async function ttlCronControl(op) {
  try {
    const result = await api(`/workspace/ttl-cron/${op}`, { method: 'POST' });
    alert(result.running ? `TTL cron 已${op === 'start' ? '启动' : '停止'}` : '操作未生效（可能被 WORKBENCH_TTL_CRON=off 禁用）');
    loadMonitor();
  } catch (err) {
    alert('操作失败: ' + err.message);
  }
}

async function runTtlCleanupNow() {
  if (!confirm('立即执行一轮 TTL 清理？（过期产物 + 过期会话映射）')) return;
  try {
    const result = await api('/workspace/ttl-cleanup/run', { method: 'POST' });
    alert(`清理完成：产物 ${result.artifacts?.removed ?? 0} 个，会话映射 ${result.sessions?.removed ?? 0} 条`);
    loadMonitor();
  } catch (err) {
    alert('清理失败: ' + err.message);
  }
}

// ========== 配置模块 ==========

function setupConfig() {
  document.getElementById('configBtn').addEventListener('click', () => {
    loadConfigForm();
    document.getElementById('configOverlay').classList.add('show');
  });
  document.getElementById('configCloseBtn').addEventListener('click', () => {
    document.getElementById('configOverlay').classList.remove('show');
  });
  document.getElementById('configSaveBtn').addEventListener('click', saveConfig);
  document.getElementById('testLLMBtn').addEventListener('click', testLLM);
}

async function loadConfigForm() {
  try {
    const cfg = await api('/system/config');
    state.config = cfg;
    document.getElementById('cfgApiBase').value = cfg.llm?.apiBase || '';
    document.getElementById('cfgApiKey').value = '';
    document.getElementById('cfgApiKey').placeholder = cfg.llm?.hasApiKey ? '已配置（输入新值覆盖）' : 'sk-...';
    document.getElementById('cfgModel').value = cfg.llm?.model || '';
    document.getElementById('cfgTemp').value = cfg.llm?.temperature ?? 0.7;
  } catch (err) {
    console.error('加载配置失败:', err);
  }
}

async function saveConfig() {
  const updates = {
    llm: {
      apiBase: document.getElementById('cfgApiBase').value,
      apiKey: document.getElementById('cfgApiKey').value || undefined,
      model: document.getElementById('cfgModel').value,
      temperature: parseFloat(document.getElementById('cfgTemp').value) || 0.7,
    },
  };
  try {
    await api('/system/config', { method: 'PUT', body: updates });
    alert('配置已保存');
    loadGatewayStatus();
  } catch (err) {
    alert('保存失败: ' + err.message);
  }
}

async function testLLM() {
  try {
    const result = await api('/chat/llm/test', { method: 'POST' });
    if (result.success) {
      alert(`连接成功！\n模型: ${result.model}\n响应: ${result.response}`);
    } else {
      alert(`连接失败: ${result.error}`);
    }
  } catch (err) {
    alert('测试失败: ' + err.message);
  }
}

async function loadGatewayStatus() {
  try {
    const status = await api('/chat/gateway/status');
    const dot = document.getElementById('llmStatus');
    const text = document.getElementById('llmStatusText');
    const conn = document.getElementById('sbConn');
    if (status.llm?.hasApiKey) {
      dot.className = 'status-dot connected';
      text.textContent = `LLM 已连接 · ${status.llm.model || ''}`;
      if (conn) conn.textContent = '已连接';
    } else {
      dot.className = 'status-dot disconnected';
      text.textContent = 'LLM 未配置（模拟模式）';
      if (conn) conn.textContent = '模拟模式';
    }
  } catch {
    const dot = document.getElementById('llmStatus');
    if (dot) { dot.className = 'status-dot disconnected'; document.getElementById('llmStatusText').textContent = '服务异常'; }
  }
}

// ========== StatusBar（时钟 + 场景） ==========

function setupStatusBar() {
  const el = document.getElementById('sbTime');
  const tick = () => {
    const now = new Date();
    el.textContent = now.toLocaleTimeString('zh-CN', { hour12: false });
  };
  tick();
  setInterval(tick, 1000);
}

// ========== 工具函数 ==========

function showModal(html) {
  document.getElementById('modalContent').innerHTML = html;
  document.getElementById('modalOverlay').classList.add('show');
}

function closeModal() {
  document.getElementById('modalOverlay').classList.remove('show');
}

function escapeHtml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr + 'Z');
  if (isNaN(d.getTime())) return dateStr;
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatBytes(n) {
  if (n == null) return '-';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function formatUptime(sec) {
  if (!sec && sec !== 0) return '-';
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d} 天 ${h} 小时`;
  if (h > 0) return `${h} 小时 ${m} 分`;
  return `${m} 分钟`;
}

// 全局暴露（用于 onclick）
window.selectConversation = selectConversation;
window.updateTaskStatus = updateTaskStatus;
window.showTaskModal = showTaskModal;
window.deleteTask = deleteTask;
window.saveTask = saveTask;
window.parkTaskUi = parkTaskUi;
window.resumeTaskUi = resumeTaskUi;
window.abandonTaskUi = abandonTaskUi;
window.showSwitchModal = showSwitchModal;
window.doSwitchTask = doSwitchTask;
window.showSnapshotsModal = showSnapshotsModal;
window.ttlCronControl = ttlCronControl;
window.runTtlCleanupNow = runTtlCleanupNow;
window.showExpertModal = showExpertModal;
window.deleteExpert = deleteExpert;
window.saveExpert = saveExpert;
window.showDocModal = showDocModal;
window.deleteDoc = deleteDoc;
window.saveDoc = saveDoc;
window.showArtifactModal = showArtifactModal;
window.archiveArtifact = archiveArtifact;
window.promoteArtifact = promoteArtifact;
window.doPromoteArtifact = doPromoteArtifact;
window.showPipelineModal = showPipelineModal;
window.savePipeline = savePipeline;
window.runPipelineUi = runPipelineUi;
window.showPipelineRuns = showPipelineRuns;
window.deactivatePipeline = deactivatePipeline;
window.closeModal = closeModal;

// 启动
init();
