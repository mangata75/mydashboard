#!/usr/bin/env npx ts-node
/**
 * Backfill L0 conversation records from session files
 * 
 * Usage: npx ts-node scripts/backfill-l0.ts <date>
 * Example: npx ts-node scripts/backfill-l0.ts 2026-05-14
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const MEMORY_TDAI_DIR = '/root/.openclaw/memory-tdai';
const AGENTS_DIR = '/root/.openclaw/agents/main/sessions';

interface Message {
  type: string;
  message?: {
    role?: string;
    content?: string | Array<{ type: string; text?: string }>;
  };
  timestamp?: string;
}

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
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .filter((p): p is { type: string; text: string } => p?.type === 'text' && typeof p.text === 'string')
      .map(p => p.text)
      .join('\n');
  }
  return '';
}

function sanitizeText(text: string): string {
  // Strip injected tags
  let result = text
    .replace(/<memory_context>[\s\S]*?<\/memory_context>/gi, '')
    .replace(/<conversation_history>[\s\S]*?<\/conversation_history>/gi, '')
    .replace(/<prependContext>[\s\S]*?<\/prependContext>/gi, '')
    .replace(/<tdai:memory>[\s\S]*?<\/tdai:memory>/gi, '')
    .replace(/data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+/gi, '[image]')
    .trim();
  
  return result;
}

function shouldCapture(text: string): boolean {
  if (!text || text.length < 3) return false;
  if (text.startsWith('/')) return false;
  if (text.length > 50000) return false;
  return true;
}

async function processSessionFile(filePath: string, date: string): Promise<L0Record[]> {
  const records: L0Record[] = [];
  const sessionId = path.basename(filePath, '.jsonl');
  const sessionKey = `agent:main:${sessionId}`;
  
  console.log(`Processing: ${filePath}`);
  
  let content: string;
  try {
    content = await fs.readFile(filePath, 'utf-8');
  } catch (err) {
    console.error(`Failed to read ${filePath}: ${err}`);
    return records;
  }
  
  const lines = content.split('\n').filter(l => l.trim());
  let recordCount = 0;
  
  for (const line of lines) {
    try {
      const msg = JSON.parse(line) as Message;
      
      if (msg.type !== 'message') continue;
      if (!msg.message?.role) continue;
      if (msg.message.role !== 'user' && msg.message.role !== 'assistant') continue;
      
      const text = extractText(msg.message.content);
      const sanitized = sanitizeText(text);
      
      if (!shouldCapture(sanitized)) continue;
      
      // Filter by date
      if (msg.timestamp) {
        const msgDate = new Date(msg.timestamp);
        const msgDateStr = msgDate.toISOString().split('T')[0];
        if (msgDateStr !== date) continue;
      }
      
      const record: L0Record = {
        sessionKey,
        sessionId,
        recordedAt: new Date().toISOString(),
        id: generateId(),
        role: msg.message.role as 'user' | 'assistant',
        content: sanitized,
        timestamp: msg.timestamp ? new Date(msg.timestamp).getTime() : Date.now(),
      };
      
      records.push(record);
      recordCount++;
    } catch (err) {
      // Skip malformed lines
    }
  }
  
  console.log(`  Found ${recordCount} messages for date ${date}`);
  return records;
}

async function main() {
  const date = process.argv[2];
  if (!date) {
    console.error('Usage: npx ts-node scripts/backfill-l0.ts <date>');
    console.error('Example: npx ts-node scripts/backfill-l0.ts 2026-05-14');
    process.exit(1);
  }
  
  console.log(`=== Backfilling L0 records for ${date} ===\n`);
  
  // Find all session files
  const sessionFiles = await fs.readdir(AGENTS_DIR);
  const jsonlFiles = sessionFiles.filter(f => f.endsWith('.jsonl'));
  
  console.log(`Found ${jsonlFiles.length} session files\n`);
  
  // Process each file
  const allRecords: L0Record[] = [];
  for (const file of jsonlFiles) {
    const filePath = path.join(AGENTS_DIR, file);
    const records = await processSessionFile(filePath, date);
    allRecords.push(...records);
  }
  
  console.log(`\nTotal records to write: ${allRecords.length}`);
  
  if (allRecords.length === 0) {
    console.log('No records to write. Exiting.');
    return;
  }
  
  // Write to L0 file
  const outDir = path.join(MEMORY_TDAI_DIR, 'conversations');
  await fs.mkdir(outDir, { recursive: true });
  
  const outPath = path.join(outDir, `${date}.jsonl`);
  
  // Check if file exists and get existing IDs
  let existingIds = new Set<string>();
  try {
    const existing = await fs.readFile(outPath, 'utf-8');
    const existingLines = existing.split('\n').filter(l => l.trim());
    for (const line of existingLines) {
      try {
        const record = JSON.parse(line) as L0Record;
        existingIds.add(`${record.sessionKey}_${record.timestamp}_${record.role}`);
      } catch {}
    }
  } catch {
    // File doesn't exist
  }
  
  // Filter out duplicates
  const newRecords = allRecords.filter(r => {
    const key = `${r.sessionKey}_${r.timestamp}_${r.role}`;
    return !existingIds.has(key);
  });
  
  console.log(`New records (after dedup): ${newRecords.length}`);
  
  if (newRecords.length === 0) {
    console.log('No new records to write. Exiting.');
    return;
  }
  
  // Append to file
  const lines = newRecords.map(r => JSON.stringify(r));
  await fs.appendFile(outPath, lines.join('\n') + '\n', 'utf-8');
  
  console.log(`\n✅ Wrote ${newRecords.length} records to ${outPath}`);
}

main().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
