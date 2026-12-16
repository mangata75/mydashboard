"use strict";
/**
 * plugins-audit.js — 插件注册可逆契约校验脚本（P2-1，只读，不修改任何插件）
 *
 * 目的：
 *  1. 盘点所有插件"实际注册了什么"（从代码提取 api.on hooks）
 *  2. 与清单（openclaw.plugin.json）的 hooks/registers 声明对比，报告差异
 *  3. 为"插件可逆契约"提供基线：未来卸载插件时，知道要清理什么
 *
 * 运行：node plugins-audit.js [extensionsDir]
 * 输出：结构化报告（只读，不改任何文件）
 */

const fs = require('fs');
const path = require('path');

const EXT_DIR = process.argv[2] || '/root/.openclaw/extensions';

function readJson(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf-8')); }
  catch { return null; }
}

/** 从源码提取 api.on('hook') 注册的 hook 名 */
function extractHooksFromCode(filePath) {
  try {
    const src = fs.readFileSync(filePath, 'utf-8');
    const hooks = new Set();
    // api.on('name', ...) 或 api.on("name", ...)
    const re = /api\.on\(\s*['"]([a-z_]+)['"]/g;
    let m;
    while ((m = re.exec(src)) !== null) hooks.add(m[1]);
    return [...hooks].sort();
  } catch { return []; }
}

/** 递归找插件的入口文件（entry/main 或 dist/index.js / index.js / index.ts） */
function findEntry(dir, manifest) {
  const candidates = [];
  if (manifest) {
    if (manifest.entry) candidates.push(path.join(dir, manifest.entry));
    if (manifest.main) candidates.push(path.join(dir, manifest.main));
  }
  candidates.push(path.join(dir, 'dist', 'index.js'));
  candidates.push(path.join(dir, 'dist', 'index.ts'));
  candidates.push(path.join(dir, 'index.js'));
  candidates.push(path.join(dir, 'index.ts'));
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  // 兜底：递归找 index.*
  try {
    const walk = (d, depth) => {
      if (depth > 3) return null;
      for (const f of fs.readdirSync(d)) {
        const fp = path.join(d, f);
        const st = fs.statSync(fp);
        if (st.isDirectory()) { const r = walk(fp, depth + 1); if (r) return r; }
        else if (/^index\.(js|ts|cjs|mjs)$/.test(f)) return fp;
      }
      return null;
    };
    return walk(dir, 0);
  } catch { return null; }
}

function main() {
  const dirs = fs.readdirSync(EXT_DIR, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => d.name)
    .sort();

  console.log('=== 插件注册可逆契约盘点（只读）===');
  console.log(`扩展目录: ${EXT_DIR} ｜ 插件数: ${dirs.length}\n`);

  const rows = [];
  for (const name of dirs) {
    const dir = path.join(EXT_DIR, name);
    const manifest = readJson(path.join(dir, 'openclaw.plugin.json'));
    if (!manifest) {
      rows.push({ name, id: '?', manifestHooks: 0, codeHooks: 0, registers: false, cleanup: false, entry: null });
      continue;
    }
    const entry = findEntry(dir, manifest);
    const codeHooks = entry ? extractHooksFromCode(entry) : [];
    const manifestHooks = (manifest.hooks || []).sort();
    const registers = manifest.registers || {};
    const cleanup = manifest.cleanup || {};
    rows.push({
      name,
      id: manifest.id || name,
      manifestHooks,
      codeHooks,
      registers: Object.keys(registers).length > 0,
      cleanup: Object.keys(cleanup).length > 0,
      entry: entry ? path.relative(dir, entry) : null
    });
  }

  // 输出表
  for (const r of rows) {
    const codeOnly = r.codeHooks.filter(h => !r.manifestHooks.includes(h));
    const manifestOnly = r.manifestHooks.filter(h => !r.codeHooks.includes(h));
    const flag = [];
    if (codeOnly.length > 0) flag.push(`⚠ 代码注册但清单未声明: ${codeOnly.join(',')}`);
    if (manifestOnly.length > 0) flag.push(`⚠ 清单声明但代码未见: ${manifestOnly.join(',')}`);
    if (!r.registers) flag.push('无 registers 声明');
    if (!r.cleanup) flag.push('无 cleanup 声明');
    console.log(`\n■ ${r.id} (${r.name})`);
    console.log(`  入口: ${r.entry || '未找到'}`);
    if (r.codeHooks.length > 0) console.log(`  代码注册 hooks: ${r.codeHooks.join(', ')}`);
    console.log(`  契约: registers=${r.registers ? '✅' : '—'} cleanup=${r.cleanup ? '✅' : '—'}`);
    flag.forEach(f => console.log(`  ${f}`));
  }

  // 汇总
  const total = rows.length;
  const withRegisters = rows.filter(r => r.registers).length;
  const withCleanup = rows.filter(r => r.cleanup).length;
  const mismatches = rows.filter(r => r.codeHooks.some(h => !r.manifestHooks.includes(h)) || r.manifestHooks.some(h => !r.codeHooks.includes(h)));
  console.log(`\n=== 汇总 ===`);
  console.log(`插件总数: ${total}`);
  console.log(`有 registers 声明: ${withRegisters}/${total}`);
  console.log(`有 cleanup 声明: ${withCleanup}/${total}`);
  console.log(`清单与代码不一致: ${mismatches.length}/${total} ${mismatches.map(m => m.id).join(', ')}`);
  console.log(`\n（只读盘点，未修改任何插件）`);
}

main();
