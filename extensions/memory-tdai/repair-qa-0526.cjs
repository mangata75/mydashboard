#!/usr/bin/env node
/**
 * 修复 5/26 Gateway 讨论的 QA 提取缺失问题
 * 从 L0 conversations 读取数据，配对 user↔assistant，写入 qa_pairs + qa_vec
 */
const Database = require('better-sqlite3');
const sqliteVec = require('sqlite-vec');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const DB_PATH = '/root/.openclaw/memory-tdai/vectors.db';
const L0_DIR = '/root/.openclaw/memory-tdai/conversations';
const ONNX_SCRIPT = '/root/.openclaw/memory-tdai/onnx_embedding.py';

// 需要修复的日期
const TARGET_DATES = ['2026-05-26'];

console.log('=== 修复 5/26 QA 提取 ===\n');

const db = new Database(DB_PATH);
db.loadExtension(sqliteVec.getLoadablePath());

// 读取 L0 conversations 并配对
function pairQAFromL0(filePath, sessionKeyFilter) {
  if (!fs.existsSync(filePath)) {
    console.log(`  文件不存在: ${filePath}`);
    return [];
  }

  const lines = fs.readFileSync(filePath, 'utf-8').trim().split('\n').filter(Boolean);
  // 按 sessionKey 分组
  const sessions = {};
  for (const line of lines) {
    const msg = JSON.parse(line);
    const sk = msg.sessionKey;
    if (!sessions[sk]) sessions[sk] = [];
    sessions[sk].push(msg);
  }

  const pairs = [];
  for (const [sk, msgs] of Object.entries(sessions)) {
    // 按 timestamp 排序
    msgs.sort((a, b) => a.timestamp - b.timestamp);

    let pendingUser = null;
    for (const msg of msgs) {
      if (msg.role === 'user') {
        // 如果已经有挂起的 user 消息，说明上一个没有配对（连续 user 消息）
        pendingUser = msg;
      } else if (msg.role === 'assistant' && pendingUser) {
        const qText = pendingUser.content || '';
        const aText = msg.content || '';

        // 过滤掉系统消息、心跳、工具调用等
        if (qText.includes('HEARTBEAT.md') || qText === 'HEARTBEAT_OK' ||
            aText === 'HEARTBEAT_OK' || aText.startsWith('HEARTBEAT_OK')) {
          pendingUser = null;
          continue;
        }

        // 过滤掉只包含系统消息的
        if (qText.startsWith('System:') || qText.startsWith('Read HEARTBEAT.md')) {
          pendingUser = null;
          continue;
        }

        // 只保留有意义的对话（至少 10 个字符）
        if (qText.length < 10 && aText.length < 10) {
          pendingUser = null;
          continue;
        }

        const qaId = `qa_${sk}_${pendingUser.timestamp}_${msg.timestamp}`;
        pairs.push({
          qaId,
          sessionKey: sk,
          sessionId: pendingUser.sessionId || '',
          question: qText,
          answer: aText,
          combinedText: `Q: ${qText}\nA: ${aText}`.substring(0, 800),
          qRecordId: pendingUser.id || `l0_${sk}_${pendingUser.timestamp}_0`,
          aRecordId: msg.id || `l0_${sk}_${msg.timestamp}_1`,
          qTimestamp: pendingUser.timestamp,
          aTimestamp: msg.timestamp,
          createdAt: new Date().toISOString(),
        });
        pendingUser = null;
      }
    }
  }
  return pairs;
}

// 检查是否已存在
function filterExisting(db, pairs) {
  const existing = new Set(
    db.prepare('SELECT qa_id FROM qa_pairs').all().map(r => r.qa_id)
  );
  return pairs.filter(p => !existing.has(p.qaId));
}

// 主流程
let totalNew = 0;
for (const dateStr of TARGET_DATES) {
  const l0File = path.join(L0_DIR, `${dateStr}.jsonl`);
  console.log(`\n📂 ${dateStr} L0 文件: ${l0File}`);

  const pairs = pairQAFromL0(l0File);
  console.log(`   提取 QA 对: ${pairs.length} 条`);

  const newPairs = filterExisting(db, pairs);
  console.log(`   新增 QA 对: ${newPairs.length} 条`);

  if (newPairs.length === 0) {
    console.log('   无新增，跳过');
    continue;
  }

  // 插入 qa_pairs
  console.log('\n   写入 qa_pairs...');
  const insertPair = db.prepare(`
    INSERT INTO qa_pairs (qa_id, session_key, session_id, question, answer, combined_text, q_record_id, a_record_id, q_timestamp, a_timestamp, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertMany = db.transaction((rows) => {
    for (const p of rows) {
      insertPair.run(p.qaId, p.sessionKey, p.sessionId, p.question, p.answer,
        p.combinedText, p.qRecordId, p.aRecordId, p.qTimestamp, p.aTimestamp, p.createdAt);
    }
  });
  insertMany(newPairs);
  console.log(`   ✅ qa_pairs: +${newPairs.length}`);

  // 生成 Embedding 并写入 qa_vec
  console.log('\n   生成 Embedding...');
  const insertVec = db.prepare('INSERT OR IGNORE INTO qa_vec (qa_id, embedding, created_at) VALUES (?, ?, ?)');
  let vecSuccess = 0;
  let vecFail = 0;

  const BATCH_SIZE = 5;
  for (let i = 0; i < newPairs.length; i += BATCH_SIZE) {
    const batch = newPairs.slice(i, i + BATCH_SIZE);
    const texts = batch.map(p => p.combinedText.substring(0, 800));

    try {
      const result = execSync('python3 ' + ONNX_SCRIPT, {
        input: JSON.stringify({ texts }),
        encoding: 'utf-8',
        timeout: 60000,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      const response = JSON.parse(result.trim());

      if (response.error) {
        console.log(`   ❌ Embedding 失败: ${response.error.substring(0, 100)}`);
        vecFail += batch.length;
        continue;
      }

      const embs = response.embeddings;
      const insertBatch = db.transaction((rows, embeddings) => {
        for (let j = 0; j < rows.length; j++) {
          const embBuffer = Buffer.from(new Float32Array(embeddings[j]).buffer);
          insertVec.run(rows[j].qaId, embBuffer, rows[j].createdAt);
        }
      });
      insertBatch(batch, embs);
      vecSuccess += batch.length;

      const pct = Math.min(i + BATCH_SIZE, newPairs.length);
      console.log(`   进度: ${pct}/${newPairs.length} (+${batch.length})`);
    } catch (e) {
      console.log(`   ❌ 批次失败: ${e.message.substring(0, 80)}`);
      vecFail += batch.length;
    }
  }

  console.log(`\n   ✅ qa_vec: +${vecSuccess} 条`);
  if (vecFail > 0) console.log(`   ❌ qa_vec 失败: ${vecFail} 条`);
  totalNew += vecSuccess;
}

// 验证
console.log(`\n=== 修复完成 ===`);
const finalQaCount = db.prepare('SELECT COUNT(*) as cnt FROM qa_pairs').get().cnt;
const finalVecCount = db.prepare('SELECT COUNT(*) as cnt FROM qa_vec').get().cnt;
console.log(`qa_pairs: ${finalQaCount} 条`);
console.log(`qa_vec: ${finalVecCount} 条`);
console.log(`新增: ${totalNew} 条`);

// 验证 5/26 相关 QA 是否能检索到
console.log('\n=== 验证: 检索 "Gateway skill 筛选" ===');
const testResult = execSync('python3 ' + ONNX_SCRIPT, {
  input: JSON.stringify({ texts: ["Gateway 层的语义技能筛选机制"] }),
  encoding: 'utf-8',
  timeout: 30000,
});
const testResponse = JSON.parse(testResult.trim());
const queryBuffer = Buffer.from(new Float32Array(testResponse.embeddings[0]).buffer);

const qaResults = db.prepare(
  "SELECT qa_id, distance FROM qa_vec WHERE embedding MATCH ? AND k = 5"
).all(queryBuffer);

console.log(`   QA 向量检索结果: ${qaResults.length} 条`);
for (const r of qaResults) {
  const pair = db.prepare('SELECT question, answer FROM qa_pairs WHERE qa_id = ?').get(r.qa_id);
  if (pair) {
    console.log(`   [dist=${r.distance.toFixed(4)}] Q: ${pair.question.substring(0, 60)}...`);
    console.log(`                       A: ${pair.answer.substring(0, 60)}...`);
  }
}

db.close();
console.log('\n=== 完成 ===');
