/**
 * 修复 vec0 距离指标 — 不停服方案
 * 
 * 1. 从备份读取向量数据
 * 2. 创建临时新库（带 cosine 指标）
 * 3. 快速文件替换
 */
const Database = require('better-sqlite3');
const sqliteVec = require('sqlite-vec');
const fs = require('fs');
const path = require('path');

const DB_PATH = '/root/.openclaw/memory-tdai/vectors.db';
const BACKUP_PATH = '/root/.openclaw/memory-tdai/vectors.db.bak.1780893323450';
const TMP_PATH = '/root/.openclaw/memory-tdai/vectors_tmp.db';
const DIM = 2048;
const BATCH = 300;

function readVecData(db, vecTable) {
  const rowids = db.prepare(`SELECT id, chunk_id, chunk_offset FROM "${vecTable}_rowids" ORDER BY rowid`).all();
  const chunks = new Map();
  const chunkRows = db.prepare(`SELECT rowid, vectors FROM "${vecTable}_vector_chunks00"`).all();
  for (const c of chunkRows) chunks.set(c.rowid, c.vectors);

  const vectors = [];
  for (const r of rowids) {
    const chunk = chunks.get(r.chunk_id);
    if (!chunk) continue;
    const offset = r.chunk_offset * DIM * 4;
    const vec = chunk.subarray(offset, offset + DIM * 4);
    if (vec.length === DIM * 4) vectors.push({ id: r.id, data: vec });
  }
  return vectors;
}

function main() {
  console.log('========================================');
  console.log('  修复 vec0 距离指标（不停服）');
  console.log('========================================\n');

  // Step 1: 从备份读取向量
  console.log('=== Step 1: 读取备份向量 ===');
  const bak = new Database(BACKUP_PATH);
  bak.loadExtension(sqliteVec.getLoadablePath());

  const l1Vecs = readVecData(bak, 'l1_vec');
  const qaVecs = readVecData(bak, 'qa_vec');
  console.log(`  l1_vec: ${l1Vecs.length} 个向量`);
  console.log(`  qa_vec: ${qaVecs.length} 个向量`);
  bak.close();

  if (l1Vecs.length === 0 && qaVecs.length === 0) {
    console.log('❌ 备份中无向量数据');
    return;
  }

  // Step 2: 创建临时新库
  console.log('\n=== Step 2: 创建临时库 ===');
  if (fs.existsSync(TMP_PATH)) fs.unlinkSync(TMP_PATH);

  const db = new Database(TMP_PATH);
  db.loadExtension(sqliteVec.getLoadablePath());
  db.exec('PRAGMA busy_timeout = 10000');
  db.exec('PRAGMA journal_mode = WAL');

  // 从当前库复制元数据表
  const cur = new Database(DB_PATH);
  cur.loadExtension(sqliteVec.getLoadablePath());

  // 复制 l1_records
  const l1Records = cur.prepare('SELECT * FROM l1_records').all();
  const qaPairs = cur.prepare('SELECT * FROM qa_pairs').all();
  const l0Conv = cur.prepare('SELECT * FROM l0_conversations').all();
  const orphan = cur.prepare('SELECT * FROM orphan_messages').all();
  const meta = cur.prepare('SELECT * FROM embedding_meta').all();
  const topics = cur.prepare('SELECT * FROM topics').all();
  cur.close();

  // 创建元数据表
  db.exec(`
    CREATE TABLE l1_records (record_id TEXT PRIMARY KEY, content TEXT NOT NULL, type TEXT DEFAULT '', priority INTEGER DEFAULT 50, scene_name TEXT DEFAULT '', session_key TEXT DEFAULT '', session_id TEXT DEFAULT '', timestamp_str TEXT DEFAULT '', timestamp_start TEXT DEFAULT '', timestamp_end TEXT DEFAULT '', created_time TEXT DEFAULT '', updated_time TEXT DEFAULT '', metadata_json TEXT DEFAULT '{}', topic_id INTEGER, version INTEGER DEFAULT 1, superseded_reason TEXT, status TEXT DEFAULT 'stable', evidence_ids TEXT);
    CREATE TABLE qa_pairs (qa_id TEXT PRIMARY KEY, session_key TEXT, session_id TEXT, question TEXT, answer TEXT, combined_text TEXT, q_record_id TEXT, a_record_id TEXT, q_timestamp INTEGER, a_timestamp INTEGER, created_at TEXT);
    CREATE TABLE l0_conversations (record_id TEXT PRIMARY KEY, session_key TEXT, session_id TEXT, role TEXT, message_text TEXT, recorded_at TEXT, timestamp INTEGER);
    CREATE TABLE orphan_messages (id TEXT PRIMARY KEY, session_key TEXT, session_id TEXT, role TEXT, content TEXT, reason TEXT, timestamp INTEGER, created_at TEXT, source TEXT);
    CREATE TABLE embedding_meta (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE topics (topic_id INTEGER PRIMARY KEY AUTOINCREMENT, topic_name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'discussing', current_version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0);
  `);

  // 导入元数据
  db.exec('BEGIN');
  for (const r of l1Records) {
    db.prepare('INSERT INTO l1_records (record_id, content, type, priority, scene_name, session_key, session_id, timestamp_str, timestamp_start, timestamp_end, created_time, updated_time, metadata_json, topic_id, version, superseded_reason, status, evidence_ids) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(r.record_id, r.content, r.type, r.priority, r.scene_name, r.session_key, r.session_id, r.timestamp_str, r.timestamp_start, r.timestamp_end, r.created_time, r.updated_time, r.metadata_json, r.topic_id, r.version, r.superseded_reason, r.status, r.evidence_ids);
  }
  for (const r of qaPairs) {
    db.prepare('INSERT INTO qa_pairs (qa_id, session_key, session_id, question, answer, combined_text, q_record_id, a_record_id, q_timestamp, a_timestamp, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run(r.qa_id, r.session_key, r.session_id, r.question, r.answer, r.combined_text, r.q_record_id, r.a_record_id, r.q_timestamp, r.a_timestamp, r.created_at);
  }
  for (const r of l0Conv) {
    db.prepare('INSERT INTO l0_conversations (record_id, session_key, session_id, role, message_text, recorded_at, timestamp) VALUES (?,?,?,?,?,?,?)')
      .run(r.record_id, r.session_key, r.session_id, r.role, r.message_text, r.recorded_at, r.timestamp);
  }
  for (const r of orphan) {
    db.prepare('INSERT INTO orphan_messages (id, session_key, session_id, role, content, reason, timestamp, created_at, source) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(r.id, r.session_key, r.session_id, r.role, r.content, r.reason, r.timestamp, r.created_at, r.source);
  }
  for (const r of meta) {
    db.prepare('INSERT OR REPLACE INTO embedding_meta (key, value) VALUES (?,?)').run(r.key, r.value);
  }
  for (const r of topics) {
    db.prepare('INSERT INTO topics (topic_id, topic_name, status, current_version, created_at, updated_at, archived) VALUES (?,?,?,?,?,?,?)')
      .run(r.topic_id, r.topic_name, r.status, r.current_version, r.created_at, r.updated_at, r.archived);
  }
  db.exec('COMMIT');
  console.log('  元数据表已复制');

  // Step 3: 创建 vec0 表（带 cosine）
  console.log('\n=== Step 3: 创建 vec0 表 (distance_metric=cosine) ===');
  db.exec(`CREATE VIRTUAL TABLE l1_vec USING vec0(record_id TEXT PRIMARY KEY, embedding FLOAT[${DIM}] distance_metric=cosine, created_time TEXT)`);
  db.exec(`CREATE VIRTUAL TABLE qa_vec USING vec0(qa_id TEXT PRIMARY KEY, embedding FLOAT[${DIM}] distance_metric=cosine, created_at TEXT)`);

  // 获取时间戳
  const l1Times = new Map();
  for (const r of l1Records) l1Times.set(r.record_id, r.created_time || new Date().toISOString());
  const qaTimes = new Map();
  for (const r of qaPairs) qaTimes.set(r.qa_id, r.created_at || new Date().toISOString());

  // Step 4: 写入 l1_vec
  console.log('\n=== Step 4: 写入 l1_vec ===');
  const insL1Vec = db.prepare('INSERT INTO l1_vec (record_id, embedding, created_time) VALUES (?, ?, ?)');
  let ok = 0;
  for (let i = 0; i < l1Vecs.length; i += BATCH) {
    const batch = l1Vecs.slice(i, i + BATCH);
    const txn = db.transaction(() => {
      for (const v of batch) {
        insL1Vec.run(v.id, v.data, l1Times.get(v.id) || new Date().toISOString());
        ok++;
      }
    });
    txn();
    console.log(`  进度: ${Math.min(i+BATCH, l1Vecs.length)}/${l1Vecs.length}`);
  }
  console.log(`  ✅ l1_vec: ${ok} 条`);

  // Step 5: 写入 qa_vec
  console.log('\n=== Step 5: 写入 qa_vec ===');
  const insQaVec = db.prepare('INSERT INTO qa_vec (qa_id, embedding, created_at) VALUES (?, ?, ?)');
  ok = 0;
  for (let i = 0; i < qaVecs.length; i += BATCH) {
    const batch = qaVecs.slice(i, i + BATCH);
    const txn = db.transaction(() => {
      for (const v of batch) {
        insQaVec.run(v.id, v.data, qaTimes.get(v.id) || new Date().toISOString());
        ok++;
      }
    });
    txn();
    console.log(`  进度: ${Math.min(i+BATCH, qaVecs.length)}/${qaVecs.length}`);
  }
  console.log(`  ✅ qa_vec: ${ok} 条`);

  // 更新 meta
  db.prepare("INSERT OR REPLACE INTO embedding_meta (key, value) VALUES (?,?)").run('distance_metric', 'cosine');
  db.prepare("INSERT OR REPLACE INTO embedding_meta (key, value) VALUES (?,?)").run('updated_at', new Date().toISOString());

  db.close();

  // Step 6: 验证临时库
  console.log('\n=== Step 6: 验证临时库 ===');
  const verify = new Database(TMP_PATH);
  verify.loadExtension(sqliteVec.getLoadablePath());
  const vL1 = verify.prepare('SELECT COUNT(*) as c FROM l1_vec').get().c;
  const vQa = verify.prepare('SELECT COUNT(*) as c FROM qa_vec').get().c;
  console.log(`  l1_vec: ${vL1} 条`);
  console.log(`  qa_vec: ${vQa} 条`);

  if (vL1 > 0) {
    const tv = verify.prepare('SELECT hex(embedding) as hex FROM l1_vec LIMIT 1').get();
    const tBuf = Buffer.from(tv.hex, 'hex');
    const emb = new Float32Array(tBuf.buffer, tBuf.byteOffset, DIM);
    const tr = verify.prepare('SELECT distance FROM l1_vec WHERE embedding MATCH ? AND k = 1 ORDER BY distance').get(Buffer.from(emb.buffer));
    console.log(`  自匹配距离: ${tr?.distance?.toFixed(6)} (应为 0)`);
  }

  // 验证 cosine 距离：用 hermes 向量测试
  const hermesBuf = fs.readFileSync('/tmp/hermes_emb.bin');
  const hermesEmb = new Float32Array(hermesBuf.buffer, hermesBuf.byteOffset, hermesBuf.byteLength / 4);
  const hResult = verify.prepare('SELECT distance FROM qa_vec WHERE embedding MATCH ? AND k = 1 ORDER BY distance').get(Buffer.from(hermesEmb.buffer));
  if (hResult) {
    console.log(`  hermes 搜索最近距离: ${hResult.distance?.toFixed(4)} (预期 ~0.7, 之前是 1.12)`);
  }
  verify.close();

  // Step 7: 快速文件替换
  console.log('\n=== Step 7: 文件替换 ===');
  const bakPath = DB_PATH + `.bak.${Date.now()}`;
  fs.renameSync(DB_PATH, bakPath);
  fs.renameSync(TMP_PATH, DB_PATH);
  console.log(`  ✅ 旧库 → ${path.basename(bakPath)}`);
  console.log(`  ✅ 新库 → vectors.db`);

  console.log(`\n🎉 完成!`);
}

main();