/**
 * 监听主程序配置，主程序换 model 时把 dsh 一起换掉。
 *
 * 触发：/root/.openclaw/openclaw.json 被写入（rename/写入都捕获）
 * 动作：跑 sync-model.py（派生出 dsh 的 credentials + profile patch）
 * 生效：dsh 自带 hot reload —— profile patch 由 dsh-hmr 监听、
 *       凭据由 credentials-local 的 watcher 热载，因此不需要重启 dsh。
 * 去抖：1.5s（网关保存配置可能连写多次）
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

const FILE = '/root/.openclaw/openclaw.json';
const SCRIPT = '/root/apps/dsh-web/sync-model.py';
const DEBOUNCE_MS = 1500;

let timer = null;
let busy = false;
let pending = false;

function run() {
  if (busy) {
    pending = true;
    return;
  }
  busy = true;
  execFile('python3', [SCRIPT], { timeout: 30000 }, (err, stdout, stderr) => {
    busy = false;
    const out = (stdout || '').trim();
    const stamp = new Date().toISOString();
    if (out) console.log(stamp, out);
    else if (err) console.error(stamp, 'sync failed:', err.message);
    if (stderr && stderr.trim()) console.error(stamp, 'stderr:', stderr.trim());
    if (pending) {
      pending = false;
      run();
    }
  });
}

fs.watch(path.dirname(FILE), (event, name) => {
  if (name !== 'openclaw.json') return;
  clearTimeout(timer);
  timer = setTimeout(run, DEBOUNCE_MS);
});

console.log(new Date().toISOString(), 'watch-model: watching', FILE);
run();
