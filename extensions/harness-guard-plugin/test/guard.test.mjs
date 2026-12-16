// harness-guard 阶段顺序守卫 单元测试（node:test，零依赖）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { harnessGuard } from '../dist/src/guard.js';

function makeWorkspace(stateContent) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hguard-'));
  if (stateContent) {
    fs.mkdirSync(path.join(dir, '.harness'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.harness', 'HARNESS-STATE.md'), stateContent);
  }
  return dir;
}
function cleanup(dir) { fs.rmSync(dir, { recursive: true, force: true }); }

test('非 harness 命令 → 放行', () => {
  const dir = makeWorkspace(null);
  assert.equal(harnessGuard('帮我写个代码', { workspaceDir: dir }), undefined);
  cleanup(dir);
});

test('第一阶段 plan → 放行（即使未初始化）', () => {
  const dir = makeWorkspace(null);
  assert.equal(harnessGuard('/harness-plan 做个项目', { workspaceDir: dir }), undefined);
  cleanup(dir);
});

test('未初始化 → 非首阶段被拦截', () => {
  const dir = makeWorkspace(null);
  const r = harnessGuard('/harness-execute 执行', { workspaceDir: dir });
  assert.ok(r && r.handled === true, '应拦截');
  assert.ok(r.text.includes('未初始化'), `提示未初始化: ${r.text}`);
  cleanup(dir);
});

test('跳过阶段（plan 未完成→execute）→ 拦截', () => {
  const dir = makeWorkspace('- **current_phase**: plan\n- **phase_status**: pending');
  const r = harnessGuard('/harness-execute 执行', { workspaceDir: dir });
  assert.ok(r && r.handled === true, '应拦截');
  assert.ok(r.text.includes('请先完成 plan'), `提示先完成plan: ${r.text}`);
  cleanup(dir);
});

test('未知阶段 → 拦截', () => {
  const dir = makeWorkspace('- **current_phase**: plan\n- **phase_status**: completed');
  const r = harnessGuard('/harness-hack 搞破坏', { workspaceDir: dir });
  assert.ok(r && r.handled === true, '应拦截');
  assert.ok(r.text.includes('未知阶段'), `提示未知阶段: ${r.text}`);
  cleanup(dir);
});

test('合法顺序推进（plan完成→execute）→ 放行', () => {
  const dir = makeWorkspace('- **current_phase**: plan\n- **phase_status**: completed');
  assert.equal(harnessGuard('/harness-execute 执行', { workspaceDir: dir }), undefined);
  cleanup(dir);
});

test('不能跳两阶（plan完成→ship）→ 拦截', () => {
  const dir = makeWorkspace('- **current_phase**: plan\n- **phase_status**: completed');
  const r = harnessGuard('/harness-ship 发布', { workspaceDir: dir });
  assert.ok(r && r.handled === true, '应拦截');
  assert.ok(r.text.includes("请先完成") || r.text.includes("不能跳过"), `守卫拦截: ${r.text}`);
  cleanup(dir);
});
