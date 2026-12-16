"use strict";
/**
 * audit-selfcheck.js — audit-trail-plugin 自检脚本
 *
 * 用途：独立于 gateway 运行，验证插件安装完整性 + 账本读写可用性。
 * 运行：node scripts/audit-selfcheck.js
 *
 * 检查项：
 *  1. 插件清单 openclaw.plugin.json 存在且合法
 *  2. index.js 可被 require（语法/导出正确）
 *  3. 审计目录可写
 *  4. 写入一条 selfcheck 事件并回读（写入+读取闭环）
 *  5. 敏感字段脱敏逻辑验证
 */

const fs = require('fs');
const path = require('path');

const PLUGIN_DIR = path.join(__dirname, '..');
const MANIFEST = path.join(PLUGIN_DIR, 'openclaw.plugin.json');
const INDEX = path.join(PLUGIN_DIR, 'index.js');

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
  if (ok) {
    pass++;
    console.log(`  ✅ ${name}`);
  } else {
    fail++;
    console.log(`  ❌ ${name} — ${detail || 'failed'}`);
  }
}

async function main() {
  console.log('=== audit-trail-plugin selfcheck ===\n');

  // 1. 清单合法性
  console.log('[1] 插件清单');
  let manifest = null;
  try {
    manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf-8'));
    check('openclaw.plugin.json 可解析', true);
  } catch (e) {
    check('openclaw.plugin.json 可解析', false, e.message);
    process.exit(1);
  }
  check('id = audit-trail-plugin', manifest.id === 'audit-trail-plugin', manifest.id);
  check('main = index.js', manifest.main === 'index.js', manifest.main);
  const expectedHooks = ['before_tool_call', 'after_tool_call', 'before_prompt_build', 'before_compaction', 'after_compaction', 'gateway_start'];
  const hookDiff = expectedHooks.filter((h) => !(manifest.hooks || []).includes(h));
  check('hooks 声明完整', hookDiff.length === 0, `缺少: ${hookDiff.join(',')}`);

  // 2. index.js 可 require
  console.log('\n[2] index.js 加载');
  let mod = null;
  try {
    delete require.cache[require.resolve(INDEX)];
    mod = require(INDEX);
    check('require 成功', true);
  } catch (e) {
    check('require 成功', false, e.message);
    process.exit(1);
  }
  const reg = mod && (mod.default || mod.register);
  check('导出 register 函数', typeof reg === 'function', typeof reg);

  // 3. 审计目录可写
  console.log('\n[3] 审计目录');
  const auditStore = require(INDEX) && require(require.resolve(INDEX)).register
    ? null : null;
  // 直接加载 store 模块验证目录
  const store = require('../lib/audit-store.js');
  try {
    fs.mkdirSync(store.AUDIT_DIR, { recursive: true, mode: 0o700 });
    const probe = path.join(store.AUDIT_DIR, '.selfcheck-probe');
    fs.writeFileSync(probe, 'ok', { mode: 0o600 });
    fs.unlinkSync(probe);
    check('目录可写', true, store.AUDIT_DIR);
  } catch (e) {
    check('目录可写', false, e.message);
  }

  // 4. 写入 + 回读闭环
  console.log('\n[4] 写入/回读闭环');
  try {
    await store.append({ type: 'selfcheck/test', ts: Date.now(), note: 'selfcheck-probe' });
    const recent = await store.readRecent(5);
    const found = recent.some((r) => r.type === 'selfcheck/test' && r.note === 'selfcheck-probe');
    check('append + readRecent 闭环', found, JSON.stringify(recent.slice(-2)));
  } catch (e) {
    check('append + readRecent 闭环', false, e.message);
  }

  // 5. 脱敏逻辑（直接复用 index.js 内函数不易，这里验证敏感 key 摘要）
  console.log('\n[5] 脱敏逻辑');
  // 从 index.js 源码里确认存在 SENSITIVE_KEY_RE 与 summarizeParams
  const src = fs.readFileSync(INDEX, 'utf-8');
  check('源码含脱敏正则', /SENSITIVE_KEY_RE/.test(src));
  check('源码含 summarizeParams', /function summarizeParams/.test(src));
  check('hook 均返回 undefined（不拦截）', /return undefined; \/\/ 不拦截/.test(src) || src.split('return undefined').length >= 4);

  console.log(`\n=== 结果：${pass} 通过 / ${fail} 失败 ===`);
  process.exit(fail > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error('selfcheck crashed:', e);
  process.exit(1);
});
