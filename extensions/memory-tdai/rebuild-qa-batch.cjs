const Database = require('better-sqlite3');
const sqliteVec = require('sqlite-vec');
const { execSync } = require('child_process');

console.log('=== 批量重建剩余 QA 向量 ===\n');

const db = new Database('/root/.openclaw/memory-tdai/vectors.db');
db.loadExtension(sqliteVec.getLoadablePath());

// 获取缺失的 QA 记录
const existingQaIds = new Set(db.prepare('SELECT qa_id FROM qa_vec').all().map(r => r.qa_id));
const allQa = db.prepare('SELECT qa_id, question, answer, created_at FROM qa_pairs').all();
const missingQa = allQa.filter(q => !existingQaIds.has(q.qa_id));

console.log('已有 QA 向量:', existingQaIds.size);
console.log('缺失 QA 向量:', missingQa.length);

if (missingQa.length === 0) {
  console.log('\n✅ 所有 QA 向量已完成');
  db.close();
  process.exit(0);
}

// 批量处理 (每次 5 条，避免超时)
const batchSize = 5;
const insertStmt = db.prepare('INSERT INTO qa_vec (qa_id, embedding, created_at) VALUES (?, ?, ?)');
let successCount = 0;
let failCount = 0;

for (let i = 0; i < missingQa.length; i += batchSize) {
  const batch = missingQa.slice(i, i + batchSize);
  const texts = batch.map(q => `Q: ${q.question}\nA: ${q.answer}`.substring(0, 800));
  
  try {
    // 批量生成 embedding
    const result = execSync('python3 /root/.openclaw/memory-tdai/onnx_embedding.py', {
      input: JSON.stringify({ texts }),
      encoding: 'utf8',
      timeout: 60000  // 60秒超时
    });
    const response = JSON.parse(result);
    const embeddings = response.embeddings;
    
    // 批量插入
    const insertMany = db.transaction((records, embs) => {
      for (let j = 0; j < records.length; j++) {
        const embBuffer = Buffer.from(new Float32Array(embs[j]).buffer);
        insertStmt.run(records[j].qa_id, embBuffer, records[j].created_at);
      }
    });
    
    insertMany(batch, embeddings);
    successCount += batch.length;
    console.log(`批次 ${Math.floor(i/batchSize) + 1}/${Math.ceil(missingQa.length/batchSize)}: +${batch.length} 条 (${successCount}/${missingQa.length})`);
  } catch (e) {
    console.log(`批次 ${Math.floor(i/batchSize) + 1} 失败:`, e.message);
    failCount += batch.length;
  }
}

console.log(`\n✅ 成功: ${successCount} 条`);
if (failCount > 0) console.log(`❌ 失败: ${failCount} 条`);

// 最终验证
const finalCount = db.prepare('SELECT COUNT(*) as cnt FROM qa_vec').get();
console.log('\n最终 QA 向量数:', finalCount.cnt, '/ 200');

// 测试检索
const emb = Buffer.alloc(512 * 4);
const qaRes = db.prepare('SELECT COUNT(*) as cnt FROM qa_vec WHERE embedding MATCH ? AND k = 3').all(emb);
console.log('QA 向量检索: 正常 (返回', qaRes[0].cnt, '条)');

db.close();
console.log('\n=== 完成 ===');
