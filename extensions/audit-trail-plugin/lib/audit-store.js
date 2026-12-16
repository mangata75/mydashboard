"use strict";
/**
 * audit-store.js — 审计账本写入模块（穷人版事件源）
 *
 * 设计原则：
 *  1. append-only：只追加，永不修改/删除历史行
 *  2. 每日轮转：YYYY-MM-DD.jsonl，一个文件一天
 *  3. 顺序写入队列：避免并发 hook 导致 JSON 行交错损坏
 *  4. 失败不阻塞：任何写失败只记 console，绝不影响主 Agent 流程
 *  5. 权限收敛：目录 0700，文件 0600
 *
 * 触发场景：由 index.js 的各 hook 调用 append()。
 * 触发节点：before_tool_call / after_tool_call / before_prompt_build
 *            / before_compaction / after_compaction / gateway_start
 */

const fs = require('fs');
const path = require('path');

const DEFAULT_WORKSPACE = '/root/.openclaw/workspace';
const AUDIT_DIR = process.env.AUDIT_TRAIL_DIR
  || path.join(process.env.OPENCLAW_WORKSPACE || DEFAULT_WORKSPACE, 'memory', 'audit');

/** 当前日期（本地时区 YYYY-MM-DD） */
function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 当前 ISO 时间戳 */
function nowIso() {
  return new Date().toISOString();
}

function fileFor(day) {
  return path.join(AUDIT_DIR, `${day}.jsonl`);
}

/** 顺序写入队列：保证 JSONL 行原子追加、不交错 */
let writeQueue = Promise.resolve();

function enqueue(record) {
  writeQueue = writeQueue
    .then(() => doAppend(record))
    .catch((e) => console.error('[audit-trail] enqueue failed:', e.message));
  return writeQueue;
}

async function doAppend(record) {
  try {
    fs.mkdirSync(AUDIT_DIR, { recursive: true, mode: 0o700 });
    const line = JSON.stringify(record) + '\n';
    // 每次以追加模式打开写入，权限收敛到 0600
    await fs.promises.appendFile(fileFor(today()), line, { mode: 0o600, encoding: 'utf-8' });
  } catch (e) {
    console.error('[audit-trail] doAppend failed:', e.message);
    throw e; // 交给 enqueue 的 catch，保证队列不断
  }
}

/**
 * 追加一条审计事件。
 * @param {object} record - { type, ts, ...fields }，ts 由调用方给（epoch ms）
 */
function append(record) {
  const entry = Object.assign({}, record);
  if (typeof entry.ts !== 'number') entry.ts = Date.now();
  return enqueue(entry);
}

/**
 * 读取最近 N 条事件（供自检 / recovery 双源校验使用）。
 * @param {number} limit - 读取条数（默认 50）
 */
async function readRecent(limit = 50) {
  const day = today();
  const file = fileFor(day);
  try {
    const raw = await fs.promises.readFile(file, 'utf-8');
    const lines = raw.split('\n').filter((l) => l.trim());
    const out = [];
    for (const line of lines.slice(-limit)) {
      try {
        out.push(JSON.parse(line));
      } catch {
        // 容忍单行损坏：跳过并记一条警告，但不中断读取
        out.push({ type: 'parse-error', line: line.slice(0, 120) });
      }
    }
    return out;
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    console.error('[audit-trail] readRecent failed:', e.message);
    return [];
  }
}

/**
 * 读取指定日期文件（跨日查询用）。
 * @param {string} day - YYYY-MM-DD
 */
async function readDay(day) {
  const file = fileFor(day);
  try {
    const raw = await fs.promises.readFile(file, 'utf-8');
    return raw.split('\n').filter((l) => l.trim()).map((line) => {
      try { return JSON.parse(line); } catch { return { type: 'parse-error' }; }
    });
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
}

/**
 * 生成可读的每日摘要（追加到 SUMMARY.md），让审计账本同时服务"机器可读"与"人可读"。
 */
async function writeDailySummary() {
  const day = today();
  const events = await readDay(day);
  const summaryPath = path.join(AUDIT_DIR, 'SUMMARY.md');
  const counts = {};
  for (const ev of events) {
    counts[ev.type] = (counts[ev.type] || 0) + 1;
  }
  const lines = [
    `# Audit Summary — ${day}`,
    '',
    `- 总事件数：${events.length}`,
    '- 按类型：' + Object.entries(counts).map(([k, v]) => `${k}×${v}`).join('、'),
    '',
    '> 由 audit-trail-plugin 在 gateway_start 时自动生成。原始数据见当日 .jsonl。',
    ''
  ];
  try {
    fs.mkdirSync(AUDIT_DIR, { recursive: true, mode: 0o700 });
    await fs.promises.writeFile(summaryPath, lines.join('\n'), { mode: 0o600, encoding: 'utf-8' });
  } catch (e) {
    console.error('[audit-trail] writeDailySummary failed:', e.message);
  }
}

module.exports = {
  AUDIT_DIR,
  append,
  readRecent,
  readDay,
  writeDailySummary,
  today
};
