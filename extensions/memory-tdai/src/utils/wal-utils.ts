/**
 * WAL Utils - Write-Ahead Logging utilities for proactive-agent
 * 
 * 提供任务状态检测和更新功能
 * 被 auto-capture.ts 调用
 */

import * as fs from 'fs';
import * as path from 'path';

const WORKSPACE_PATH = process.env.OPENCLAW_WORKSPACE || '/root/.openclaw/workspace';
const SESSION_STATE_FILE = path.join(WORKSPACE_PATH, 'SESSION-STATE.md');
const WORKING_BUFFER_FILE = path.join(WORKSPACE_PATH, 'memory', 'working-buffer.md');

// WAL 触发关键词
const CORRECTION_PATTERNS = [
  /不对|不是|错了|其实|实际上|应该用|要用|改用/,
  /It's X, not Y|Actually|No, I meant|Use X instead/
];

const DECISION_PATTERNS = [
  /决定|确定|确认|选择|采用|方案是|用.*吧/,
  /Let's do|Go with|Use|We'll use|I'll use/
];

const PREFERENCE_PATTERNS = [
  /我喜欢|我不喜欢|偏好|希望|想要/,
  /I like|I don't like|prefer|want/
];

/**
 * 检测消息是否包含需要 WAL 记录的内容
 */
export function shouldWriteToWAL(content: string): {
  shouldWrite: boolean;
  type: 'correction' | 'decision' | 'preference' | 'name' | 'value' | null;
  detail: string;
} {
  if (!content || typeof content !== 'string') {
    return { shouldWrite: false, type: null, detail: '' };
  }
  
  // 检测修正
  for (const pattern of CORRECTION_PATTERNS) {
    if (pattern.test(content)) {
      return { shouldWrite: true, type: 'correction', detail: content.substring(0, 200) };
    }
  }
  
  // 检测决策
  for (const pattern of DECISION_PATTERNS) {
    if (pattern.test(content)) {
      return { shouldWrite: true, type: 'decision', detail: content.substring(0, 200) };
    }
  }
  
  // 检测偏好
  for (const pattern of PREFERENCE_PATTERNS) {
    if (pattern.test(content)) {
      return { shouldWrite: true, type: 'preference', detail: content.substring(0, 200) };
    }
  }
  
  // 检测专有名词（简单启发式：中文大写开头、英文驼峰）
  const properNounMatch = content.match(/([A-Z][a-z]+(?:\s[A-Z][a-z]+)+)/);
  if (properNounMatch) {
    return { shouldWrite: true, type: 'name', detail: properNounMatch[1] };
  }
  
  // 检测数值（日期、ID、URL）
  const valuePatterns = [
    /\d{4}-\d{2}-\d{2}/,  // 日期
    /\d{10,}/,            // 长数字（ID）
    /https?:\/\//,        // URL
    /\b[A-Z]{2,}\d+\b/,   // 代码
  ];
  
  for (const pattern of valuePatterns) {
    if (pattern.test(content)) {
      return { shouldWrite: true, type: 'value', detail: content.substring(0, 200) };
    }
  }
  
  return { shouldWrite: false, type: null, detail: '' };
}

/**
 * 更新 SESSION-STATE.md
 */
export async function updateSessionState(updates: {
  status?: 'IDLE' | 'ACTIVE' | 'BLOCKED';
  task?: string;
  progress?: string;
  decision?: string;
  correction?: string;
  detail?: string;
}, logger?: { debug?: (msg: string) => void; info?: (msg: string) => void }): Promise<void> {
  try {
    let content = await fs.promises.readFile(SESSION_STATE_FILE, 'utf-8').catch(() => '');
    const now = new Date().toISOString();
    
    // 更新状态
    if (updates.status) {
      content = content.replace(/\*\*Status:\*\*\s*\w+/, `**Status:** ${updates.status}`);
      if (updates.status === 'ACTIVE') {
        content = content.replace(
          /\*\*Started:\*\*\s*$/,
          `**Started:** ${now.split('T')[0]}`
        );
      }
    }
    
    // 更新任务
    if (updates.task) {
      if (content.includes('_No active task_')) {
        content = content.replace(/_No active task_/, updates.task);
      } else {
        content = content.replace(
          /### Task Description\n[\s\S]*?(?=\n###)/,
          `### Task Description\n${updates.task}\n`
        );
      }
    }
    
    // 添加决策
    if (updates.decision) {
      const decisionEntry = `| ${now.split('T')[0]} | ${updates.decision} | ${updates.detail || ''} |\n`;
      
      // 找到表格位置并添加
      const tableMatch = content.match(/\| Timestamp \| Correction \| Context \|/);
      if (tableMatch) {
        // 在表格后添加行
        const lines = content.split('\n');
        let tableEndIndex = -1;
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].startsWith('|') && i > 0 && !lines[i+1]?.startsWith('|')) {
            tableEndIndex = i;
            break;
          }
        }
        if (tableEndIndex >= 0) {
          lines.splice(tableEndIndex + 1, 0, decisionEntry.trim());
          content = lines.join('\n');
        }
      }
    }
    
    // 添加修正
    if (updates.correction) {
      const correctionEntry = `| ${now.split('T')[0]} | ${updates.correction} | ${updates.detail || ''} |\n`;
      
      const lines = content.split('\n');
      let tableEndIndex = -1;
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].startsWith('|') && i > 0 && !lines[i+1]?.startsWith('|')) {
          tableEndIndex = i;
          break;
        }
      }
      if (tableEndIndex >= 0) {
        lines.splice(tableEndIndex + 1, 0, correctionEntry.trim());
        content = lines.join('\n');
      }
    }
    
    // 添加关键细节（value 类型）
    if (updates.detail && !updates.decision && !updates.correction) {
      // 写入 Critical Details 部分
      const detailEntry = `- ${now.split('T')[0]}: ${updates.detail.substring(0, 100)}`;
      if (content.includes('_None yet_')) {
        content = content.replace('_None yet_', detailEntry);
      } else {
        content = content.replace(
          /### Critical Details\n/,
          `### Critical Details\n${detailEntry}\n`
        );
      }
    }
    
    // 更新最后同步时间
    content = content.replace(
      /_Last sync:.*_/,
      `_Last sync: ${now}_`
    );
    
    await fs.promises.writeFile(SESSION_STATE_FILE, content, 'utf-8');
    logger?.debug?.(`[WAL] SESSION-STATE.md updated: ${updates.status || updates.task || updates.decision || 'detail'}`);
  } catch (err) {
    logger?.info?.(`[WAL] Failed to update SESSION-STATE.md: ${err}`);
  }
}

/**
 * 追加到 working buffer
 */
export async function appendToWorkingBuffer(
  role: 'human' | 'assistant',
  content: string,
  contextPercent: number,
  logger?: { debug?: (msg: string) => void; info?: (msg: string) => void }
): Promise<void> {
  // 只有在 context > 60% 时才写入
  if (contextPercent < 60) {
    return;
  }
  
  try {
    let bufferContent = await fs.promises.readFile(WORKING_BUFFER_FILE, 'utf-8').catch(() => '');
    const now = new Date().toISOString();
    const timestamp = now.replace('T', ' ').substring(0, 19);
    
    // 激活 buffer
    if (bufferContent.includes('**Status:** INACTIVE')) {
      bufferContent = bufferContent.replace(
        /(\*\*Status:\*\*\s*)INACTIVE/,
        '$1ACTIVE'
      );
      bufferContent = bufferContent.replace(
        /(\*\*Started:\*\*\s*)$/,
        `$1${timestamp}`
      );
      logger?.info?.(`[WAL] Working buffer ACTIVATED at ${contextPercent}% context`);
    }
    
    // 追加条目
    const roleIcon = role === 'human' ? '👤' : '🤖';
    const summary = content.substring(0, 150) + (content.length > 150 ? '...' : '');
    const entry = `- [${timestamp}] ${roleIcon} ${summary}`;
    
    // 在 "---\n_Buffer initialized" 前插入
    const insertPoint = bufferContent.lastIndexOf('\n---\n_Buffer initialized');
    if (insertPoint > 0) {
      bufferContent = bufferContent.slice(0, insertPoint) + '\n' + entry + '\n' + bufferContent.slice(insertPoint);
    } else {
      bufferContent = bufferContent + '\n' + entry;
    }
    
    await fs.promises.writeFile(WORKING_BUFFER_FILE, bufferContent, 'utf-8');
    logger?.debug?.(`[WAL] Working buffer appended (${role})`);
  } catch (err) {
    logger?.info?.(`[WAL] Failed to append to working buffer: ${err}`);
  }
}
