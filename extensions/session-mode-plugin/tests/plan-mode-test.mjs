// plan-mode-test.mjs — Plan 模式状态机集成测试 (v1)
// 直接 import 服务器真实插件 (index.ts), 走真实 hook 注册流程, 验证:
//   1. /mode plan|qa|status 命令处理
//   2. plan 状态机全生命周期: planning → await_conf → executing → completed
//   3. 取消路径 (→ rejected + 回退 qa) 与修改路径 (→ 重新 planning)
//   4. 模式提示词注入 (before_prompt_build) 与内部会话放行
//   5. 工具拦截的模式差异 (QA 拦截 vs plan 放行)
//   6. 多会话状态隔离
// 用法: node plan-mode-test.mjs
// 隔离: 动态 import 前设置 OPENCLAW_HOME=/tmp/..., 不碰线上数据
import * as fs from 'fs';
import * as path from 'path';

const HOME = '/tmp/plan-mode-test-' + Date.now();
process.env.OPENCLAW_HOME = HOME;

const pluginUrl = 'file:///root/.openclaw/extensions/session-mode-plugin/index.ts';
const mod = await import(pluginUrl);
const register = mod.default;

// --- 模拟 OpenClaw 插件 API, 捕获 handlers ---
const handlers = {};
const api = {
  pluginConfig: { enabled: true, defaultMode: 'qa', memoryScope: 'hybrid', qaAllowReadonly: true, planRequireConfirmation: true },
  on(name, fn) { handlers[name] = fn; },
};
register(api);

const required = ['before_dispatch', 'before_prompt_build', 'before_tool_call', 'agent_end'];
const missing = required.filter(h => !handlers[h]);
if (missing.length) {
  console.error('FAIL: hooks not registered: ' + missing.join(', '));
  process.exit(1);
}

// --- 测试工具 ---
let pass = 0, fail = 0;
function ok(cond, name, extra = '') {
  if (cond) { pass++; console.log(`✅ ${name}`); }
  else { fail++; console.log(`❌ ${name} ${extra}`); }
}
function makeEvent(sessionKey, content, toolName, args) {
  return { sessionKey, content, userMessage: content, toolName, args };
}
function makeCtx(sessionKey, sessionId) {
  return { sessionKey, source: { sessionId: sessionId || sessionKey } };
}
// 读取会话状态文件
function readState(sessionKey) {
  const p = path.join(HOME, 'sessions', sessionKey, 'mode_state.json');
  return JSON.parse(fs.readFileSync(p, 'utf-8'));
}
// 断言拦截响应
function isIntercepted(res) { return !!(res && res.intercepted === true && res.response); }
function isBlocked(res) { return !!(res && res.block === true); }

// ============================================================
// 1. /mode 命令处理
// ============================================================
console.log('\n===== 1. /mode 命令处理 =====');
const S = 'agent:main:direct:plan-test-' + Date.now();
const ctxS = makeCtx(S);

// 1.1 初始状态: qa + planning (新建会话默认)
let r = await handlers.before_dispatch(makeEvent(S, '你好'), ctxS);
ok(!isIntercepted(r), '1.1 普通消息不拦截', JSON.stringify(r).slice(0, 80));

// 1.2 /mode plan 切换
r = await handlers.before_dispatch(makeEvent(S, '/mode plan'), ctxS);
ok(isIntercepted(r) && r.response.includes('计划模式'), '1.2 /mode plan 拦截并提示切换', r && r.response);
let st = readState(S);
ok(st.mode === 'plan' && st.planState === 'planning', '1.3 状态: mode=plan, planState=planning', JSON.stringify(st));

// 1.4 /mode status
r = await handlers.before_dispatch(makeEvent(S, '/mode status'), ctxS);
ok(isIntercepted(r) && r.response.includes('当前模式: plan') && r.response.includes('计划状态'), '1.4 /mode status 返回模式与计划状态', r && r.response);

// 1.5 /mode qa 切回
r = await handlers.before_dispatch(makeEvent(S, '/mode qa'), ctxS);
ok(isIntercepted(r) && r.response.includes('问答模式'), '1.5 /mode qa 拦截并提示切换');
st = readState(S);
ok(st.mode === 'qa' && st.planState === 'completed', '1.6 状态: mode=qa, planState=completed', JSON.stringify(st));

// 1.7 短命令别名 /mode p
r = await handlers.before_dispatch(makeEvent(S, '/mode p'), ctxS);
st = readState(S);
ok(isIntercepted(r) && st.mode === 'plan', '1.7 /mode p 别名生效', r && r.response);

// ============================================================
// 2. Plan 状态机 happy path
// ============================================================
console.log('\n===== 2. Plan 状态机 happy path =====');
const H = 'agent:main:direct:plan-happy-' + Date.now();
const ctxH = makeCtx(H);
await handlers.before_dispatch(makeEvent(H, '/mode plan'), ctxH);   // mode=plan, planning

// 2.1 agent 回复计划后 (agent_end): planning → await_conf
await handlers.agent_end(makeEvent(H), ctxH);
st = readState(H);
ok(st.planState === 'await_conf', '2.1 agent_end: planning → await_conf', JSON.stringify(st));

// 2.2 用户确认: await_conf → executing, 不拦截 (继续执行)
r = await handlers.before_dispatch(makeEvent(H, '确认，开始吧'), ctxH);
ok(!isIntercepted(r) && r !== undefined, '2.2 确认消息不拦截 (放行给 agent)', JSON.stringify(r).slice(0, 80));
st = readState(H);
ok(st.planState === 'executing', '2.3 确认后: await_conf → executing', JSON.stringify(st));

// 2.4 agent 执行完毕 (agent_end): executing → completed
await handlers.agent_end(makeEvent(H), ctxH);
st = readState(H);
ok(st.planState === 'completed' && st.mode === 'plan', '2.4 agent_end: executing → completed (保持 plan)', JSON.stringify(st));

// ============================================================
// 3. 取消路径
// ============================================================
console.log('\n===== 3. 取消路径 =====');
const C = 'agent:main:direct:plan-cancel-' + Date.now();
const ctxC = makeCtx(C);
await handlers.before_dispatch(makeEvent(C, '/mode plan'), ctxC);
await handlers.agent_end(makeEvent(C), ctxC);                        // await_conf
r = await handlers.before_dispatch(makeEvent(C, '取消吧'), ctxC);
ok(isIntercepted(r) && r.response.includes('已取消') && r.response.includes('问答模式'), '3.1 取消: 拦截并提示已取消回退', r && r.response);
st = readState(C);
ok(st.planState === 'rejected' && st.mode === 'qa', '3.2 取消后: planState=rejected, mode=qa', JSON.stringify(st));

// 3.3 回退 QA 后写工具应拦截
r = await handlers.before_tool_call(makeEvent(C, null, 'write_file', { path: '/tmp/x' }), ctxC);
ok(isBlocked(r), '3.3 回退 QA 后 write_file 拦截', r && r.blockReason);

// ============================================================
// 4. 修改路径
// ============================================================
console.log('\n===== 4. 修改路径 =====');
const M = 'agent:main:direct:plan-modify-' + Date.now();
const ctxM = makeCtx(M);
await handlers.before_dispatch(makeEvent(M, '/mode plan'), ctxM);
await handlers.agent_end(makeEvent(M), ctxM);                        // await_conf
r = await handlers.before_dispatch(makeEvent(M, '改成先备份再执行'), ctxM);
ok(!isIntercepted(r), '4.1 修改反馈不拦截 (交给 agent 重新计划)', JSON.stringify(r).slice(0, 80));
st = readState(M);
ok(st.planState === 'planning', '4.2 修改后: 回到 planning 重新计划', JSON.stringify(st));
await handlers.agent_end(makeEvent(M), ctxM);
st = readState(M);
ok(st.planState === 'await_conf', '4.3 修改后 agent_end: planning → await_conf 再次等待确认', JSON.stringify(st));

// ============================================================
// 5. 模式提示词注入 (before_prompt_build)
// ============================================================
console.log('\n===== 5. 模式提示词注入 =====');
const P = 'agent:main:direct:plan-prompt-' + Date.now();
const ctxP = makeCtx(P);

// 5.1 QA 模式注入
r = await handlers.before_prompt_build({ sessionKey: P, systemPrompt: 'BASE' }, ctxP);
ok(typeof r.systemPrompt === 'string' && r.systemPrompt.startsWith('## 当前模式: 问答模式'), '5.1 QA 模式注入问答提示词', (r.systemPrompt || '').slice(0, 40));

// 5.2 plan 模式注入
await handlers.before_dispatch(makeEvent(P, '/mode plan'), ctxP);
r = await handlers.before_prompt_build({ sessionKey: P, systemPrompt: 'BASE' }, ctxP);
ok(typeof r.systemPrompt === 'string' && r.systemPrompt.startsWith('## 当前模式: 计划模式'), '5.2 plan 模式注入计划提示词', (r.systemPrompt || '').slice(0, 40));

// 5.3 内部会话 (cron) 不注入
const INT = 'agent:main:cron:daily-task';
const ctxInt = makeCtx(INT);
r = await handlers.before_prompt_build({ sessionKey: INT, systemPrompt: 'BASE' }, ctxInt);
ok(r.systemPrompt === 'BASE', '5.3 内部会话 (cron) 不注入模式提示词', r.systemPrompt);

// 5.4 内部会话 (memory-) 不注入
r = await handlers.before_prompt_build({ sessionKey: 'memory-l1-extraction-session-x', systemPrompt: 'BASE' }, { source: { sessionId: 'memory-l1-extraction-session-x' } });
ok(r.systemPrompt === 'BASE', '5.4 内部会话 (memory-l1) 不注入模式提示词', r.systemPrompt);

// ============================================================
// 6. 工具拦截: QA vs plan
// ============================================================
console.log('\n===== 6. 工具拦截模式差异 =====');
const T = 'agent:main:direct:plan-tool-' + Date.now();
const ctxT = makeCtx(T);
// 默认 qa

// 6.1 QA 拦截写工具
r = await handlers.before_tool_call(makeEvent(T, null, 'write_file', { path: '/tmp/x', content: 'x' }), ctxT);
ok(isBlocked(r) && r.blockReason.includes('问答模式'), '6.1 QA: write_file 拦截', r && r.blockReason);

// 6.2 QA 放行只读命令 (exec + curl 健康检查)
r = await handlers.before_tool_call(makeEvent(T, null, 'exec', { command: 'curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:12825/' }), ctxT);
ok(!isBlocked(r), '6.2 QA: exec + curl 健康检查放行');

// 6.3 QA 拦截写命令 (exec + rm)
r = await handlers.before_tool_call(makeEvent(T, null, 'exec', { command: 'rm -rf /tmp/evil' }), ctxT);
ok(isBlocked(r), '6.3 QA: exec + rm -rf 拦截');

// 6.4 plan 模式不拦截 (放行写工具执行计划)
await handlers.before_dispatch(makeEvent(T, '/mode plan'), ctxT);
await handlers.agent_end(makeEvent(T), ctxT);                        // await_conf
await handlers.before_dispatch(makeEvent(T, '确认'), ctxT);          // executing
r = await handlers.before_tool_call(makeEvent(T, null, 'write_file', { path: '/tmp/x', content: 'plan step' }), ctxT);
ok(!isBlocked(r), '6.4 plan/executing: write_file 放行 (计划执行中)');

// 6.5 内部会话在 QA 下也放行
const INT2 = 'agent:main:subagent:child-1';
const ctxInt2 = makeCtx(INT2, 'memory-scene-extract-abc');
r = await handlers.before_tool_call(makeEvent(INT2, null, 'write_file', { path: '/tmp/x' }), { sessionKey: INT2, source: { sessionId: 'memory-scene-extract-abc' } });
ok(!isBlocked(r), '6.5 内部会话 (subagent) 在 QA 下放行写工具');

// ============================================================
// 7. 多会话状态隔离
// ============================================================
console.log('\n===== 7. 多会话状态隔离 =====');
const A = 'agent:main:direct:iso-a-' + Date.now();
const B = 'agent:main:direct:iso-b-' + Date.now();
const ctxA = makeCtx(A), ctxB = makeCtx(B);
await handlers.before_dispatch(makeEvent(A, '/mode plan'), ctxA);    // A 切 plan
// B 仍 qa: 写工具拦截
r = await handlers.before_tool_call(makeEvent(B, null, 'write_file', { path: '/tmp/x' }), ctxB);
ok(isBlocked(r), '7.1 B 会话独立保持 qa: write_file 拦截');
st = readState(A);
ok(st.mode === 'plan', '7.2 A 会话独立保持 plan', JSON.stringify(st));

// ============================================================
// 清理
// ============================================================
try { fs.rmSync(HOME, { recursive: true, force: true }); } catch {}

console.log(`\n===== ${pass} passed, ${fail} failed =====`);
process.exit(fail > 0 ? 1 : 0);
