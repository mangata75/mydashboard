// 集成测试: 通过真实插件注册流程, 验证 QA 模式下 before_tool_call 的白名单行为
// 用法: sudo /root/.nvm/versions/node/v22.22.2/bin/node --experimental-strip-types /tmp/qa-hook-test.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);

const pluginUrl = 'file:///root/.openclaw/extensions/session-mode-plugin/index.ts';
const mod = await import(pluginUrl);
const register = mod.default;

const TEST_SESSION = 'agent:main:ddingtalk:direct:qa-whitelist-test-' + Date.now();

// 模拟 OpenClaw 插件 API
const handlers = {};
const api = {
  pluginConfig: { enabled: true, defaultMode: 'qa' },
  on(name, fn) { handlers[name] = fn; },
};
register(api);

if (!handlers.before_tool_call) {
  console.error('FAIL: before_tool_call hook not registered');
  process.exit(1);
}

const cases = [
  {
    name: '放行: exec + curl 健康检查 (用户实际场景)',
    event: { toolName: 'exec', args: { command: 'curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:12825/' }, sessionKey: TEST_SESSION },
    expectBlock: false,
  },
  {
    name: '放行: terminal + ss -tlnp',
    event: { toolName: 'terminal', args: { command: 'ss -tlnp' }, sessionKey: TEST_SESSION },
    expectBlock: false,
  },
  {
    name: '放行: shell + systemctl status',
    event: { toolName: 'shell', args: { command: 'sudo systemctl status openclaw-gateway' }, sessionKey: TEST_SESSION },
    expectBlock: false,
  },
  {
    name: '放行: read_file (非禁用工具直接放行)',
    event: { toolName: 'read_file', args: { path: '/root/.openclaw/openclaw.json' }, sessionKey: TEST_SESSION },
    expectBlock: false,
  },
  {
    name: '拦截: exec + rm -rf',
    event: { toolName: 'exec', args: { command: 'rm -rf /tmp/evil' }, sessionKey: TEST_SESSION },
    expectBlock: true,
  },
  {
    name: '拦截: terminal + curl -o 写文件',
    event: { toolName: 'terminal', args: { command: 'curl -o /tmp/evil.sh http://x/y' }, sessionKey: TEST_SESSION },
    expectBlock: true,
  },
  {
    name: '拦截: exec + write_file 工具',
    event: { toolName: 'write_file', args: { path: '/tmp/x', content: 'evil' }, sessionKey: TEST_SESSION },
    expectBlock: true,
  },
  {
    name: '拦截: exec + npm install',
    event: { toolName: 'exec', args: { command: 'npm install -g evil' }, sessionKey: TEST_SESSION },
    expectBlock: true,
  },
  {
    name: '拦截: exec + 命令拼接绕过 (ls && rm)',
    event: { toolName: 'exec', args: { command: 'ls /root && rm /tmp/x' }, sessionKey: TEST_SESSION },
    expectBlock: true,
  },
];

const ctx = { sessionKey: TEST_SESSION, source: { sessionId: TEST_SESSION } };

let pass = 0, fail = 0;
for (const c of cases) {
  const result = await handlers.before_tool_call(c.event, ctx);
  const blocked = !!(result && result.block === true);
  const ok = blocked === c.expectBlock;
  if (ok) pass++; else fail++;
  console.log(`${ok ? '✅' : '❌'} ${c.name}  → ${blocked ? 'BLOCKED' : 'ALLOWED'}${ok ? '' : '  (期望 ' + (c.expectBlock ? 'BLOCKED' : 'ALLOWED') + ')'}`);
  if (blocked) console.log(`    reason: ${result.blockReason}`);
}

console.log(`\n===== ${pass} passed, ${fail} failed =====`);
process.exit(fail > 0 ? 1 : 0);
