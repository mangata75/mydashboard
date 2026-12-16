// audit-trail 纯函数单元测试（node:test，零依赖）
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { summarizeParams, summarizeResult, analyzeInjectedBlocks, truncateToolContent } = require('../index.js');

test('truncateToolContent: 短文本不截断', () => {
  assert.equal(truncateToolContent('hello', 100), 'hello');
});
test('truncateToolContent: 超长文本截断并标记', () => {
  const r = truncateToolContent('x'.repeat(200), 50);
  assert.ok(r.startsWith('x'.repeat(50)), '保留头部 50 字符');
  assert.ok(r.includes('[truncated by audit-trail P1-2: 150 chars]'), '截断标记含剩余数');
  assert.ok(r.length > 50 && r.length < 120, `长度受限合理: ${r.length}`);
});
test('truncateToolContent: null 安全', () => {
  assert.equal(truncateToolContent(null, 100), null);
});

test('summarizeResult: 字符串摘要只含长度', () => {
  assert.equal(summarizeResult('hello world'), '<string len=11>');
});
test('summarizeResult: 对象摘要只含键数', () => {
  assert.equal(summarizeResult({ a: 1, b: 2 }), '<object keys=2>');
});
test('summarizeResult: null 安全', () => {
  assert.equal(summarizeResult(null), 'null');
});

test('summarizeParams: 敏感键脱敏', () => {
  const s = summarizeParams({ apiKey: 'secret123', query: 'hi' });
  assert.ok(s.includes('apiKey=[REDACTED]'), s);
  assert.ok(!s.includes('secret123'));
});
test('summarizeParams: 长值截断', () => {
  const s = summarizeParams({ big: 'y'.repeat(500) });
  assert.ok(s.length <= 600 + 20, `长度受限: ${s.length}`);
});

test('analyzeInjectedBlocks: 提取注入块', () => {
  const blocks = analyzeInjectedBlocks('<persona>你好</persona> 正文 <recent-conversation>abc</recent-conversation>');
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].tag, 'persona');
  assert.equal(blocks[0].chars, 2);
});
test('analyzeInjectedBlocks: 无标签返回空', () => {
  assert.deepEqual(analyzeInjectedBlocks('plain text'), []);
});
