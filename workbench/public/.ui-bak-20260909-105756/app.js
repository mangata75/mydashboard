/**
 * 工作台AI助手 - 前端主应用
 *
 * 管理：对话、任务、专家、知识库 四大面板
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
  config: null,
  auditItems: [],
  auditOffset: 0,
};

// ========== 初始化 ==========

async function init() {
  setupNavigation();
  setupChat();
  setupTasks();
  setupExperts();
  setupKnowledge();
  setupAudit();
  setupMonitor();
  setupConfig();

  await loadConversations();
  await loadGatewayStatus();
}

// ========== 导航 ==========

function setupNavigation() {
  document.querySelectorAll('.nav-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      const panel = tab.dataset.panel;
      switchPanel(panel);
    });
  });
}

function switchPanel(name) {
  state.activePanel = name;
  document.querySelectorAll('.nav-tab').forEach(t => t.classList.toggle('active', t.dataset.panel === name));
  document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === `panel-${name}`));

  // 加载对应面板的数据
  if (name === 'tasks') loadTasks();
  if (name === 'experts') loadExperts();
  if (name === 'knowledge') loadDocuments();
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
  sendBtn.textContent = '...';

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
      badge.style.display = 'block';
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
    sendBtn.textContent = '发送';
  }
}

function appendMessage(role, content, meta = null) {
  const container = document.getElementById('chatMessages');
  // 清除空状态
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
    list.innerHTML = '<div style="padding:20px;text-align:center;color:#999;">暂无对话</div>';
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

    // 加载统计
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
    list.innerHTML = '<div style="padding:40px;text-align:center;color:#999;">暂无任务</div>';
    return;
  }

  list.innerHTML = state.tasks.map(task => {
    return `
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
        ${task.parkReason ? `<span style="color:#f59e0b;">挂起原因: ${escapeHtml(task.parkReason)}</span>` : ''}
        ${task.sessionKey ? `<span title="${escapeHtml(task.sessionKey)}">会话: ...${escapeHtml(task.sessionKey.slice(-12))}</span>` : ''}
        ${task.isBlocked ? '<span style="color:#ef4444;">被阻塞</span>' : ''}
        <span>${formatDate(task.createdAt)}</span>
      </div>
      <div class="task-card-actions">
        ${task.status === 'pending' ? `<button class="btn-sm btn-primary" onclick="updateTaskStatus('${task.id}','in_progress')">开始</button>` : ''}
        ${task.status === 'in_progress' ? `<button class="btn-sm btn-primary" onclick="updateTaskStatus('${task.id}','completed')">完成</button>` : ''}
        ${task.status === 'in_progress' || task.status === 'pending' ? `<button class="btn-sm btn-park" onclick="parkTaskUi('${task.id}')">挂起</button>` : ''}
        ${task.status === 'parked' ? `<button class="btn-sm btn-primary" onclick="resumeTaskUi('${task.id}')">恢复</button>` : ''}
        ${task.status === 'parked' ? `<button class="btn-sm btn-secondary" onclick="showSwitchModal(null,'${task.id}')">切换到此任务</button>` : ''}
        ${['in_progress', 'pending', 'parked'].includes(task.status) ? `<button class="btn-sm btn-danger" onclick="abandonTaskUi('${task.id}')">放弃</button>` : ''}
        ${(task.status === 'parked' || task.status === 'abandoned') ? `<button class="btn-sm btn-secondary" onclick="showSnapshotsModal('${task.id}')">快照</button>` : ''}
        <button class="btn-sm btn-secondary" onclick="showTaskModal('${task.id}')">编辑</button>
        <button class="btn-sm btn-secondary" onclick="deleteTask('${task.id}')">删除</button>
      </div>
    </div>`;
  }).join('');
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
          <div style="background:#f5f5f5;border-radius:8px;padding:12px;white-space:pre-wrap;font-size:13px;">${escapeHtml(ctx.digest)}</div>
          ${ctx.openQuestions?.length ? `<label>未决问题（${ctx.openQuestions.length}）</label>
          <ul style="padding-left:20px;">${ctx.openQuestions.map(q => `<li>${escapeHtml(String(q))}</li>`).join('')}</ul>` : ''}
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
 * - showSwitchModal(fromTaskId)：从指定任务切走（from 预填锁定）
 * - showSwitchModal(null, toTaskId)：切换到指定任务（to 预选，from 默认当前进行中任务）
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
    // disabled select 不随表单提交，这里存到 dataset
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
      <div style="border:1px solid #e5e5e5;border-radius:8px;padding:12px;margin-bottom:10px;">
        <div style="display:flex;justify-content:space-between;margin-bottom:6px;">
          <span style="font-weight:600;">${s.kind === 'park' ? '挂起快照' : s.kind === 'auto' ? '自动快照' : '手动快照'}</span>
          <span style="color:#999;font-size:12px;">${formatDate(s.createdAt)}</span>
        </div>
        ${s.digest ? `<div style="font-size:13px;color:#555;white-space:pre-wrap;">${escapeHtml(s.digest)}</div>` : ''}
        ${s.openQuestions?.length ? `<div style="margin-top:6px;font-size:12px;color:#f59e0b;">未决问题: ${s.openQuestions.map(q => escapeHtml(String(q))).join('；')}</div>` : ''}
        ${s.artifactIds?.length ? `<div style="margin-top:6px;font-size:12px;color:#06b6d4;">关联产物 ${s.artifactIds.length} 个</div>` : ''}
      </div>
    `).join('');

    showModal(`
      <h2>任务快照 — ${escapeHtml(task?.subject || taskId.slice(0, 8))}</h2>
      <div class="modal-form" style="max-height:60vh;overflow-y:auto;">
        ${rows || '<div style="padding:20px;text-align:center;color:#999;">暂无快照</div>'}
      </div>
      <div class="modal-actions">
        <button class="btn-primary" onclick="closeModal()">关闭</button>
      </div>
    `);
  } catch (err) {
    alert('加载快照失败: ' + err.message);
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
      list.innerHTML = '<div style="padding:40px;text-align:center;color:#999;">暂无审计记录</div>';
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
  el.innerHTML = '<div style="padding:40px;text-align:center;"><div class="loading"></div> 加载中...</div>';
  try {
    const m = await api('/monitor/overview');
    const bytes = m.dbBytes != null ? formatBytes(m.dbBytes) : '-';
    const cronStatus = m.ttlCron.running
      ? `<span style="color:#10b981;">● 运行中（每 ${m.ttlCron.intervalMinutes} 分钟）</span>`
      : (m.ttlCron.envDisabled ? '<span style="color:#f59e0b;">● 已禁用（WORKBENCH_TTL_CRON=off）</span>' : '<span style="color:#ef4444;">● 已停止</span>');

    el.innerHTML = `
      <div class="task-stats" style="margin-bottom:16px;">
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
          <div style="margin-top:10px;display:flex;gap:8px;">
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

      <div class="monitor-card" style="margin-top:16px;">
        <h3>近 7 天审计动作分布</h3>
        ${m.audit7d?.length ? m.audit7d.map(a => `
          <div class="monitor-kv"><span>${escapeHtml(a.action)}</span><b>${a.count}</b></div>
        `).join('') : '<div style="color:#999;">暂无记录</div>'}
      </div>
    `;
  } catch (err) {
    el.innerHTML = `<div style="padding:20px;color:#ef4444;">监控加载失败: ${escapeHtml(err.message)}</div>`;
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

// ========== 专家模块 ==========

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
  if (state.experts.length === 0) {
    list.innerHTML = '<div style="padding:40px;text-align:center;color:#999;">暂无专家，点击"创建预置专家"快速开始</div>';
    return;
  }

  list.innerHTML = state.experts.map(expert => `
    <div class="expert-card">
      <div class="expert-card-header">
        <div>
          <div class="expert-card-name">${escapeHtml(expert.name)}</div>
          <div class="expert-card-desc">${escapeHtml(expert.description || '')}</div>
        </div>
        <span class="expert-card-domain">${escapeHtml(expert.domain)}</span>
      </div>
      ${expert.keywords?.length ? `
      <div class="expert-card-keywords">
        ${expert.keywords.map(k => `<span class="keyword-tag">${escapeHtml(k)}</span>`).join('')}
      </div>` : ''}
      <div class="task-card-actions">
        <button class="btn-sm btn-secondary" onclick="showExpertModal('${expert.id}')">编辑</button>
        <button class="btn-sm btn-secondary" onclick="deleteExpert('${expert.id}')">删除</button>
      </div>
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
    list.innerHTML = '<div style="padding:40px;text-align:center;color:#999;">暂无文档</div>';
    return;
  }
  list.innerHTML = state.documents.map(doc => `
    <div class="kb-doc-card">
      <div style="display:flex;justify-content:space-between;align-items:start;">
        <div>
          <div class="kb-doc-title">${escapeHtml(doc.title)}</div>
          <div class="kb-doc-meta">分类: ${escapeHtml(doc.category)} | ${doc.wordCount} 字 | ${doc.chunkCount} 块 | ${formatDate(doc.updatedAt)}</div>
        </div>
        <div>
          <button class="btn-sm btn-secondary" onclick="showDocModal('${doc.id}')">编辑</button>
          <button class="btn-sm btn-secondary" onclick="deleteDoc('${doc.id}')">删除</button>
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
  resultsEl.innerHTML = '<div style="padding:20px;text-align:center;"><div class="loading"></div> 搜索中...</div>';

  try {
    const result = await api('/knowledge/search', { method: 'POST', body: { query } });
    if (result.results.length === 0) {
      resultsEl.innerHTML = '<div style="padding:20px;text-align:center;color:#999;">未找到相关内容</div>';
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
    resultsEl.innerHTML = `<div style="padding:20px;color:#ef4444;">搜索失败: ${err.message}</div>`;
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
    if (status.llm?.hasApiKey) {
      dot.className = 'status-dot connected';
      dot.title = 'LLM 已连接';
    } else {
      dot.className = 'status-dot disconnected';
      dot.title = 'LLM 未配置（模拟模式）';
    }
  } catch {}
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
window.closeModal = closeModal;

// 启动
init();
