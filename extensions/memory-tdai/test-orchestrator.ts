/**
 * 任务编排器测试脚本
 */
import { executeTaskOrchestration, DEFAULT_ORCHESTRATOR_CONFIG } from './src/hooks/task-orchestrator-hook.js';
import fs from 'node:fs';

// 加载 .env 文件
const envContent = fs.readFileSync('.env', 'utf-8');
envContent.split('\n').forEach(line => {
  const match = line.match(/^([^=]+)=(.*)$/);
  if (match) {
    const key = match[1].trim();
    const value = match[2].trim();
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
});

// 模拟一个复杂任务
const mockEvent = {
  prompt: '分析这个代码库的架构，然后生成一份报告，最后把报告保存到文件中'
};

const config = {
  ...DEFAULT_ORCHESTRATOR_CONFIG,
  enabled: true,
  llm: { model: process.env.LLM_MODEL || 'tc-code-latest', temperature: 0.3 }
};

console.log('=== 测试任务编排器 ===\n');
console.log('OPENAI_API_KEY:', process.env.OPENAI_API_KEY?.slice(0, 20) + '...');
console.log('LLM_BASE_URL:', process.env.LLM_BASE_URL);
console.log('LLM_MODEL:', process.env.LLM_MODEL);
console.log('');

executeTaskOrchestration(mockEvent, config, {
  debug: (msg) => console.log('DEBUG:', msg),
  info: (msg) => console.log('INFO:', msg),
  warn: (msg) => console.log('WARN:', msg),
  error: (msg) => console.log('ERROR:', msg)
}).then(result => {
  console.log('\n=== 结果 ===');
  console.log(JSON.stringify(result, null, 2));
}).catch(e => {
  console.error('\n=== 执行失败 ===');
  console.error(e);
});