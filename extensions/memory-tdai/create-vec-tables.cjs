const Database = require('better-sqlite3');
const sqliteVec = require('sqlite-vec');

console.log('=== 验证 better-sqlite3 + vec0 重建 ===\n');

const db = new Database('/root/.openclaw/memory-tdai/vectors.db');

// 加载扩展
const extPath = sqliteVec.getLoadablePath();
db.loadExtension(extPath);
console.log('✅ sqlite-vec 扩展加载');

// 创建 L1 vec0 表
db.exec(`
  CREATE VIRTUAL TABLE IF NOT EXISTS l1_vec USING vec0(
    record_id TEXT PRIMARY KEY,
    embedding float[512] distance_metric=cosine,
    updated_time TEXT NOT NULL
  )
`);
console.log('✅ l1_vec (vec0) 创建');

// 创建 QA vec0 表
db.exec(`
  CREATE VIRTUAL TABLE IF NOT EXISTS qa_vec USING vec0(
    qa_id TEXT PRIMARY KEY,
    embedding float[512] distance_metric=cosine,
    created_at TEXT DEFAULT ''
  )
`);
console.log('✅ qa_vec (vec0) 创建');

// 创建 L0 vec0 表
db.exec(`
  CREATE VIRTUAL TABLE IF NOT EXISTS l0_vec USING vec0(
    record_id TEXT PRIMARY KEY,
    embedding float[512] distance_metric=cosine,
    recorded_at TEXT NOT NULL
  )
`);
console.log('✅ l0_vec (vec0) 创建');

// 验证表类型
const tables = db.prepare("SELECT name, sql FROM sqlite_master WHERE name LIKE '%vec'").all();
console.log('\n=== 表类型验证 ===');
for (const t of tables) {
  const isVirtual = t.sql && t.sql.includes('VIRTUAL');
  console.log(`${t.name}: ${isVirtual ? '✅ vec0' : '❌ 普通表'}`);
}

db.close();
console.log('\n✅ 所有 vec0 表创建完成');
