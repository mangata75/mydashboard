const Database = require('better-sqlite3');
const sqliteVec = require('sqlite-vec');
const { execSync } = require('child_process');

console.log('=== 重建 QA 向量 ===\n');

const db = new Database('/root/.openclaw/memory-tdai/vectors.db');

// 加载扩展
const extPath = sqliteVec.getLoadablePath();
db.loadExtension(extPath);

// 重建 QA 向量
console.log('1. 重建 QA 向量...');
const qaRecords = db.prepare("SELECT qa_id, question, answer, created_at FROM qa_pairs").all();
console.log(`   QA 记录数: ${qaRecords.length}`);

const insertStmt = db.prepare("INSERT INTO qa_vec (qa_id, embedding, created_at) VALUES (?, ?, ?)");

for (let i = 0; i < qaRecords.length; i++) {
  const record = qaRecords[i];
  
  // 构建 QA 组合文本
  const text = `Q: ${record.question}\nA: ${record.answer}`.slice(0, 800);
  
  // 调用 Python ONNX 服务
  const result = execSync('python3 /root/.openclaw/memory-tdai/onnx_embedding.py', {
    input: JSON.stringify({ texts: [text] }),
    encoding: 'utf8'
  });
  const response = JSON.parse(result);
  const emb = response.embeddings[0];
  const embBuffer = Buffer.from(new Float32Array(emb).buffer);
  
  insertStmt.run(record.qa_id, embBuffer, record.created_at);
  
  if ((i + 1) % 20 === 0) {
    console.log(`   进度: ${i + 1}/${qaRecords.length}`);
  }
}

console.log(`\n✅ QA 向量重建完成: ${qaRecords.length} 条`);

// 验证
const cursor = db.prepare("SELECT COUNT(*) as cnt FROM qa_vec").get();
console.log(`   验证: ${cursor.cnt} 条`);

// 测试检索
console.log('\n2. 测试 QA 向量检索...');
const testEmb = execSync('python3 /root/.openclaw/memory-tdai/onnx_embedding.py', {
  input: JSON.stringify({ texts: ["测试"] }),
  encoding: 'utf8'
});
const testResponse = JSON.parse(testEmb);
const queryBuffer = Buffer.from(new Float32Array(testResponse.embeddings[0]).buffer);

const qaResults = db.prepare("SELECT qa_id, distance FROM qa_vec WHERE embedding MATCH ? AND k = 3").all(queryBuffer);
console.log(`   QA 检索: ${qaResults.length} 条`);

if (qaResults.length > 0) {
  console.log(`   Top 1: ${qaResults[0].qa_id.slice(0, 40)}... (distance: ${qaResults[0].distance.toFixed(4)})`);
}

// 测试 L1 检索
console.log('\n3. 测试 L1 向量检索...');
const l1Results = db.prepare("SELECT record_id, distance FROM l1_vec WHERE embedding MATCH ? AND k = 3").all(queryBuffer);
console.log(`   L1 检索: ${l1Results.length} 条`);

if (l1Results.length > 0) {
  console.log(`   Top 1: ${l1Results[0].record_id.slice(0, 40)}... (distance: ${l1Results[0].distance.toFixed(4)})`);
}

console.log('\n=== 完成 ===');
db.close();