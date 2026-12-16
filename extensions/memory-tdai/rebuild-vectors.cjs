const Database = require('better-sqlite3');
const sqliteVec = require('sqlite-vec');
const { execSync } = require('child_process');

console.log('=== 重建所有向量 ===\n');

const db = new Database('/root/.openclaw/memory-tdai/vectors.db');

// 加载扩展
const extPath = sqliteVec.getLoadablePath();
db.loadExtension(extPath);

// 重建 L1 向量
console.log('1. 重建 L1 向量...');
const l1Records = db.prepare("SELECT record_id, content, created_time FROM l1_records").all();
console.log(`   L1 记录数: ${l1Records.length}`);

const insertStmt = db.prepare("INSERT INTO l1_vec (record_id, embedding, updated_time) VALUES (?, ?, ?)");

for (let i = 0; i < l1Records.length; i++) {
  const record = l1Records[i];
  
  // 调用 Python ONNX 服务
  const result = execSync('python3 /root/.openclaw/memory-tdai/onnx_embedding.py', {
    input: JSON.stringify({ texts: [record.content] }),
    encoding: 'utf8'
  });
  const response = JSON.parse(result);
  const emb = response.embeddings[0];
  const embBuffer = Buffer.from(new Float32Array(emb).buffer);
  
  insertStmt.run(record.record_id, embBuffer, record.created_time);
  
  if ((i + 1) % 10 === 0) {
    console.log(`   进度: ${i + 1}/${l1Records.length}`);
  }
}

console.log(`\n✅ L1 向量重建完成: ${l1Records.length} 条`);

// 验证
cursor = db.prepare("SELECT COUNT(*) as cnt FROM l1_vec").get();
console.log(`   验证: ${cursor.cnt} 条`);

// 测试检索
console.log('\n2. 测试向量检索...');
const testEmb = execSync('python3 /root/.openclaw/memory-tdai/onnx_embedding.py', {
  input: JSON.stringify({ texts: ["测试"] }),
  encoding: 'utf8'
});
const testResponse = JSON.parse(testEmb);
const queryBuffer = Buffer.from(new Float32Array(testResponse.embeddings[0]).buffer);

const l1Results = db.prepare("SELECT record_id, distance FROM l1_vec WHERE embedding MATCH ? AND k = 3").all(queryBuffer);
console.log(`   L1 检索: ${l1Results.length} 条`);

console.log('\n=== 完成 ===');
db.close();
