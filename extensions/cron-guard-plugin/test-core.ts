/**
 * cron-guard 核心逻辑验证脚本
 * 用 2026-09-04 真实事故数据 (新闻任务 09:00) + 正常对照 (06:00 健康检查)
 */
import * as fs from 'fs';
import { scanFinalOutput, extractBriefingFromThinking } from './index.ts';

function loadMessages(path: string): unknown[] {
  const lines = fs.readFileSync(path, 'utf-8').split('\n').filter(Boolean);
  return lines.map((l) => JSON.parse(l));
}

// ── 用例 1: 今天 09:00 新闻任务（事故：thinking-only）──
console.log('========== 用例1: 09:00 新闻任务(事故) ==========');
const accident = loadMessages('/root/.openclaw/agents/main/sessions/6ccf4ef3-d1e8-411c-b50c-6dac127084fb.jsonl');
const r1 = scanFinalOutput(accident);
console.log('scanFinalOutput:', JSON.stringify({ ok: r1.ok, reason: r1.reason, thinkingLen: r1.thinking?.length ?? 0, text: r1.text }));
if (r1.thinking) {
  const briefing = extractBriefingFromThinking(r1.thinking);
  console.log('extractBriefingFromThinking:', briefing ? `✅ 提取成功 (${briefing.length} 字符)` : '❌ 提取失败');
  if (briefing) {
    console.log('  提取内容预览:', briefing.substring(0, 80) + '...');
    // 校验是否包含三大板块
    const checks = ['互联网科技', '经济/商业', 'AI/大模型', '一句话总结'];
    for (const c of checks) console.log(`  包含[${c}]:`, briefing.includes(c) ? '✅' : '❌');
  }
}

// ── 用例 2: 今天 06:00 健康检查（正常输出对照）──
console.log('\n========== 用例2: 06:00 健康检查(正常) ==========');
const normal = loadMessages('/root/.openclaw/agents/main/sessions/518a0947-6e10-4f4c-bab4-1b55fdd3e93d.jsonl');
const r2 = scanFinalOutput(normal);
console.log('scanFinalOutput:', JSON.stringify({ ok: r2.ok, reason: r2.reason }));
console.log(r2.ok ? '✅ 正常输出未被误报' : '❌ 误报！');

// ── 用例 3: 空消息列表（边界）──
console.log('\n========== 用例3: 空消息列表(边界) ==========');
const r3 = scanFinalOutput([]);
console.log('scanFinalOutput:', JSON.stringify({ ok: r3.ok, reason: r3.reason }));
console.log(r3.ok ? '✅ 空列表放行(无 assistant 不告警)' : '❌ 边界误报');

// ── 用例 4: 中间态文本(过短) ──
console.log('\n========== 用例4: 中间态短文本(TOO_SHORT) ==========');
const shortMsgs = [
  { message: { role: 'user', content: [{ type: 'text', text: 'task' }] } },
  { message: { role: 'assistant', content: [{ type: 'thinking', thinking: '思考...' }, { type: 'text', text: '已获取部分素材，继续补充。' }] } },
];
const r4 = scanFinalOutput(shortMsgs);
console.log('scanFinalOutput:', JSON.stringify({ ok: r4.ok, reason: r4.reason }));
console.log(r4.ok === false && r4.reason === 'TOO_SHORT' ? '✅ 正确识别中间态' : '❌ 判定不符');
