const Database = require('better-sqlite3');
const sqliteVec = require('sqlite-vec');

console.log('=== Better-sqlite3 + sqlite-vec 测试 ===\n');

// 1. 创建测试数据库
const db = new Database('/root/.openclaw/memory-tdai/test-better-sqlite.db');
console.log('✅ better-sqlite3 连接成功');

// 2. 加载 sqlite-vec 扩展
try {
  const extPath = sqliteVec.getLoadablePath();
  console.log('扩展路径:', extPath);
  db.loadExtension(extPath);
  console.log('✅ sqlite-vec 扩展加载成功');
} catch (e) {
  console.log('❌ sqlite-vec 加载失败:', e.message);
  process.exit(1);
}

// 3. 验证 vec0
try {
  const version = db.prepare('SELECT vec0_version() as v').get();
  console.log('✅ vec0 版本:', version.v);
} catch (e) {
  console.log('❌ vec0_version 失败:', e.message);
}

// 4. 创建 vec0 表
try {
  db.exec('DROP TABLE IF EXISTS test_vec');
  db.exec(`
    CREATE VIRTUAL TABLE test_vec USING vec0(
      id TEXT PRIMARY KEY,
      embedding float[512] distance_metric=cosine
    )
  `);
  console.log('✅ 创建 vec0 表成功');
} catch (e) {
  console.log('❌ 创建 vec0 表失败:', e.message);
}

// 5. 插入测试数据
try {
  const emb = Buffer.alloc(512 * 4); // 512 floats
  emb.fill(0x3D, 0, 100); // 填充一些非零值
  
  const stmt = db.prepare('INSERT INTO test_vec (id, embedding) VALUES (?, ?)');
  stmt.run('test1', emb);
  console.log('✅ 插入测试数据成功');
} catch (e) {
  console.log('❌ 插入失败:', e.message);
}

// 6. 测试查询
try {
  const queryEmb = Buffer.alloc(512 * 4);
  queryEmb.fill(0x3D, 0, 100);
  
  const rows = db.prepare('SELECT id, distance FROM test_vec WHERE embedding MATCH ? AND k = 5').all(queryEmb);
  console.log('✅ MATCH 查询成功:', rows.length, '条');
} catch (e) {
  console.log('❌ MATCH 查询失败:', e.message);
}

// 清理
db.close();
console.log('\n=== 测试完成 ===');
