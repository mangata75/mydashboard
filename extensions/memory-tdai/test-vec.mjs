import { Database } from 'node:sqlite';
import * as sqliteVec from 'sqlite-vec';

async function main() {
  const db = new Database('/root/.openclaw/memory-tdai/vectors.db');

  console.log('=== sqlite-vec 扩展加载测试 ===\n');

  // 1. 加载扩展
  try {
    db.enableLoadExtension(true);
    sqliteVec.load(db);
    console.log('✅ sqlite-vec 扩展加载成功');
  } catch (e) {
    console.log('❌ sqlite-vec 扩展加载失败:', e.message);
    process.exit(1);
  }

  // 2. 检查 vec0 版本
  try {
    const version = db.prepare('SELECT vec0_version() as v').get();
    console.log('✅ sqlite-vec 版本:', version.v);
  } catch (e) {
    console.log('❌ vec0_version 查询失败:', e.message);
  }

  // 3. 检查现有表类型
  console.log('\n=== 当前向量表状态 ===');
  const tables = db.prepare("SELECT name, sql FROM sqlite_master WHERE name LIKE '%vec%' AND type IN ('table', 'virtual_table')").all();

  for (const t of tables) {
    const isVirtual = t.sql && t.sql.includes('VIRTUAL');
    console.log(`${t.name}: ${isVirtual ? '✅ vec0虚拟表' : '❌ 普通表'}`);
  }

  // 4. 测试创建 vec0 表
  console.log('\n=== 测试创建新的 vec0 表 ===');
  try {
    // 先删除测试表
    db.exec('DROP TABLE IF EXISTS test_vec');
    
    // 创建测试表
    db.exec(`
      CREATE VIRTUAL TABLE test_vec USING vec0(
        id TEXT PRIMARY KEY,
        embedding float[512] distance_metric=cosine
      )
    `);
    console.log('✅ 创建 test_vec (vec0) 成功');
    
    // 插入测试数据
    const emb = new Float32Array(512).fill(0.1);
    db.prepare('INSERT INTO test_vec (id, embedding) VALUES (?, ?)').run('test1', Buffer.from(emb.buffer));
    console.log('✅ 插入测试数据成功');
    
    // 测试查询
    const results = db.prepare('SELECT id, distance FROM test_vec WHERE embedding MATCH ? AND k = 3').all(Buffer.from(emb.buffer));
    console.log('✅ MATCH 查询成功:', results.length, '条');
    
    // 清理
    db.exec('DROP TABLE test_vec');
    console.log('✅ 清理测试表成功');
  } catch (e) {
    console.log('❌ vec0 测试失败:', e.message);
  }

  db.close();
  console.log('\n=== 测试完成 ===');
}

main();
