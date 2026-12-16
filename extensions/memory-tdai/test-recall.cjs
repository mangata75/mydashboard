/**
 * 向量召回测试 - 使用 doubao-embedding-vision
 */
const Database = require('better-sqlite3');
const sqliteVec = require('sqlite-vec');

const fs = require('fs');
const os = require('os');
const path = require('path');

// 从 openclaw.json 统一读取 provider apiKey（不硬编码，换 key 全局生效）
function loadArkApiKey() {
  const cfgPath = path.join(os.homedir(), '.openclaw/openclaw.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  const key = cfg.models?.providers?.arkcode?.apiKey;
  if (!key) throw new Error(`未在 ${cfgPath} 找到 models.providers.arkcode.apiKey`);
  return key;
}
const API_KEY = loadArkApiKey();
const API_URL = 'https://ark.cn-beijing.volces.com/api/coding/v3/embeddings';
const MODEL = 'doubao-embedding-vision';
const DIM = 2048;

const query = process.argv[2] || '向量模型重建';
console.log(`查询: "${query}"\n`);

async function getEmbedding(text) {
  const response = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, input: [text], encoding_format: 'float' }),
  });
  if (!response.ok) throw new Error(`API ${response.status}: ${(await response.text()).substring(0,200)}`);
  const data = await response.json();
  return new Float32Array(data.data[0].embedding);
}

async function main() {
  const emb = await getEmbedding(query);
  const embBuf = Buffer.from(emb.buffer);
  console.log(`向量维度: ${emb.length}\n`);

  const db = new Database('/root/.openclaw/memory-tdai/vectors.db');
  db.loadExtension(sqliteVec.getLoadablePath());

  // 查询 L1 向量
  console.log('=== L1 召回结果 ===');
  try {
    const l1Results = db.prepare(`
      SELECT v.record_id, r.content, r.scene_name, r.priority, r.created_time, v.distance
      FROM l1_vec v
      LEFT JOIN l1_records r ON v.record_id = r.record_id
      WHERE v.embedding MATCH ? AND k = 5
    `).all(embBuf);
    if (l1Results.length === 0) {
      console.log('  无结果');
    } else {
      l1Results.forEach((r, i) => {
        console.log(`  #${i+1} [dist=${r.distance?.toFixed(4)}] ${r.content?.substring(0, 120)}`);
        console.log(`     scene=${r.scene_name} priority=${r.priority} time=${r.created_time}`);
      });
    }
  } catch(e) {
    console.log(`  ERROR: ${e.message}`);
  }

  // 查询 QA 向量
  console.log('\n=== QA 召回结果 ===');
  try {
    const qaResults = db.prepare(`
      SELECT v.qa_id, q.question, q.answer, q.created_at, v.distance
      FROM qa_vec v
      LEFT JOIN qa_pairs q ON v.qa_id = q.qa_id
      WHERE v.embedding MATCH ? AND k = 5
    `).all(embBuf);
    if (qaResults.length === 0) {
      console.log('  无结果');
    } else {
      qaResults.forEach((r, i) => {
        console.log(`  #${i+1} [dist=${r.distance?.toFixed(4)}] Q: ${r.question?.substring(0, 80)}`);
        console.log(`     A: ${r.answer?.substring(0, 80)}`);
      });
    }
  } catch(e) {
    console.log(`  ERROR: ${e.message}`);
  }

  db.close();
}

main().catch(err => { console.error('FATAL:', err); process.exit(1); });
