const { DatabaseSync } = require('node:sqlite');
const sqliteVec = require('sqlite-vec');

console.log('=== sqlite-vec 加载测试 ===\n');

// 方法1: 先创建数据库，然后启用扩展加载
const db = new DatabaseSync('/root/.openclaw/memory-tdai/vectors.db');

try {
  console.log('1. 尝试启用扩展加载...');
  db.enableLoadExtension(true);
  console.log('✅ enableLoadExtension 成功');
} catch (e) {
  console.log('❌ enableLoadExtension 失败:', e.message);
  console.log('   这是预期行为，DatabaseSync 不支持动态启用扩展');
  process.exit(0);
}

console.log('\n2. 尝试加载 sqlite-vec...');
try {
  sqliteVec.load(db);
  console.log('✅ sqlite-vec 加载成功');
} catch (e) {
  console.log('❌ sqlite-vec 加载失败:', e.message);
}

db.close();
