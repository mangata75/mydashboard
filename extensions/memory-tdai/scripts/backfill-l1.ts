#!/usr/bin/env npx ts-node
/**
 * Backfill L1 memories from L0 conversation records
 * 
 * Usage: npx ts-node scripts/backfill-l1.ts <date>
 * Example: npx ts-node scripts/backfill-l1.ts 2026-05-14
 */

import fs from 'node:fs/promises';
import path from 'node:path';

const MEMORY_TDAI_DIR = '/root/.openclaw/memory-tdai';

interface L0Record {
  sessionKey: string;
  sessionId: string;
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

interface ConversationMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

async function main() {
  const date = process.argv[2];
  if (!date) {
    console.error('Usage: npx ts-node scripts/backfill-l1.ts <date>');
    console.error('Example: npx ts-node scripts/backfill-l1.ts 2026-05-14');
    process.exit(1);
  }
  
  console.log(`=== Backfilling L1 memories for ${date} ===\n`);
  
  // Read L0 file
  const l0Path = path.join(MEMORY_TDAI_DIR, 'conversations', `${date}.jsonl`);
  const content = await fs.readFile(l0Path, 'utf-8');
  const lines = content.split('\n').filter(l => l.trim());
  
  // Parse L0 records
  const messages: ConversationMessage[] = [];
  for (const line of lines) {
    try {
      const record = JSON.parse(line) as L0Record;
      messages.push({
        id: record.id,
        role: record.role,
        content: record.content,
        timestamp: record.timestamp,
      });
    } catch {}
  }
  
  console.log(`Found ${messages.length} L0 messages`);
  
  // Group into pairs (user -> assistant)
  const pairs: Array<{ user: ConversationMessage; assistant: ConversationMessage }> = [];
  let pendingUser: ConversationMessage | null = null;
  
  for (const msg of messages) {
    if (msg.role === 'user') {
      pendingUser = msg;
    } else if (msg.role === 'assistant' && pendingUser) {
      pairs.push({ user: pendingUser, assistant: msg });
      pendingUser = null;
    }
  }
  
  console.log(`Formed ${pairs.length} Q-A pairs`);
  
  // Generate summary for each pair
  const summaries: Array<{ content: string; timestamp: number }> = [];
  
  for (const pair of pairs) {
    // Simple summary: combine user question and assistant answer
    const summary = `用户询问: ${pair.user.content.slice(0, 200)}... → AI回复: ${pair.assistant.content.slice(0, 200)}...`;
    summaries.push({
      content: summary,
      timestamp: pair.assistant.timestamp,
    });
  }
  
  // Write simple L1 records (placeholder - actual L1 extraction requires LLM)
  const l1Path = path.join(MEMORY_TDAI_DIR, 'records', `${date}.jsonl`);
  
  // Check existing
  let existingCount = 0;
  try {
    const existing = await fs.readFile(l1Path, 'utf-8');
    existingCount = existing.split('\n').filter(l => l.trim()).length;
  } catch {}
  
  console.log(`Existing L1 records: ${existingCount}`);
  
  // For now, just log the count - actual L1 extraction needs LLM
  console.log(`\n⚠️  Note: Full L1 extraction requires LLM call.`);
  console.log(`   L0 records are ready for extraction: ${messages.length} messages`);
  console.log(`   L0 file: ${l0Path}`);
  console.log(`   L1 file: ${l1Path}`);
  
  // Write placeholder records if needed
  if (existingCount < summaries.length) {
    console.log(`\nWriting ${summaries.length - existingCount} placeholder summaries...`);
    
    const newSummaries = summaries.slice(existingCount);
    const records = newSummaries.map((s, i) => ({
      id: `l1_backfill_${date}_${existingCount + i}`,
      type: 'episodic',
      content: s.content,
      priority: 50,
      createdAt: new Date(s.timestamp).toISOString(),
      updatedAt: new Date().toISOString(),
      source: 'backfill',
    }));
    
    const linesOut = records.map(r => JSON.stringify(r));
    await fs.appendFile(l1Path, linesOut.join('\n') + '\n', 'utf-8');
    
    console.log(`✅ Wrote ${records.length} placeholder L1 records`);
  }
}

main().catch(console.error);