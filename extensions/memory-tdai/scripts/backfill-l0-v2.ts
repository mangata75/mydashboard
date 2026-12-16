#!/usr/bin/env npx ts-node
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const MEMORY_TDAI_DIR = '/root/.openclaw/memory-tdai';
const AGENTS_DIR = '/root/.openclaw/agents/main/sessions';

interface L0Record {
  sessionKey: string;
  sessionId: string;
  recordedAt: string;
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

function generateId(): string {
  return `msg_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
}

function extractText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .filter((p): p is { type: string; text: string } => p?.type === 'text' && typeof p.text === 'string')
      .map(p => p.text)
      .join('\n');
  }
  return '';
}

function sanitizeText(text: string): string {
  return text
    .replace(/<memory_context>[\s\S]*?<\/memory_context>/gi, '')
    .replace(/<conversation_history>[\s\S]*?<\/conversation_history>/gi, '')
    .replace(/<prependContext>[\s\S]*?<\/prependContext>/gi, '')
    .replace(/<tdai:memory>[\s\S]*?<\/tdai:memory>/gi, '')
    .replace(/data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+/gi, '[image]')
    .trim();
}

function shouldCapture(text: string): boolean {
  if (!text || text.length < 3) return false;
  if (text.startsWith('/')) return false;
  if (text.length > 50000) return false;
  return true;
}

async function main() {
  const date = process.argv[2];
  if (!date) {
    console.error('Usage: npx ts-node scripts/backfill-l0-v2.ts <date>');
    process.exit(1);
  }
  
  console.log(`=== Backfilling L0 records for ${date} ===\n`);
  
  // Read 钉钉 session
  const sessionFile = path.join(AGENTS_DIR, '9bd3a861-6b11-4f50-a34f-1e8f053e71d7.jsonl');
  const content = await fs.readFile(sessionFile, 'utf-8');
  const lines = content.split('\n').filter(l => l.trim());
  
  const records: L0Record[] = [];
  const sessionId = '9bd3a861-6b11-4f50-a34f-1e8f053e71d7';
  const sessionKey = 'agent:main:9bd3a861-6b11-4f50-a34f-1e8f053e71d7';
  
  for (const line of lines) {
    try {
      const obj = JSON.parse(line);
      if (obj.type !== 'message') continue;
      if (!obj.message?.role) continue;
      if (obj.message.role !== 'user' && obj.message.role !== 'assistant') continue;
      
      // Check date
      if (obj.timestamp && !obj.timestamp.startsWith(date)) continue;
      
      const text = extractText(obj.message.content);
      const sanitized = sanitizeText(text);
      
      if (!shouldCapture(sanitized)) continue;
      
      records.push({
        sessionKey,
        sessionId,
        recordedAt: new Date().toISOString(),
        id: generateId(),
        role: obj.message.role,
        content: sanitized,
        timestamp: new Date(obj.timestamp).getTime(),
      });
    } catch {}
  }
  
  console.log(`Found ${records.length} messages from 钉钉 session\n`);
  
  // Write
  const outDir = path.join(MEMORY_TDAI_DIR, 'conversations');
  await fs.mkdir(outDir, { recursive: true });
  const outPath = path.join(outDir, `${date}.jsonl`);
  
  // Check existing
  let existingCount = 0;
  try {
    const existing = await fs.readFile(outPath, 'utf-8');
    existingCount = existing.split('\n').filter(l => l.trim()).length;
  } catch {}
  
  console.log(`Existing records: ${existingCount}`);
  
  // Append new records
  const linesOut = records.map(r => JSON.stringify(r));
  await fs.appendFile(outPath, linesOut.join('\n') + '\n', 'utf-8');
  
  console.log(`✅ Wrote ${records.length} new records to ${outPath}`);
  console.log(`   Total records now: ${existingCount + records.length}`);
}

main().catch(console.error);
