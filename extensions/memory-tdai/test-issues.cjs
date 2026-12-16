const Database = require('better-sqlite3');
const vec = require('sqlite-vec');
const db = new Database('/root/.openclaw/memory-tdai/vectors.db');
db.loadExtension(vec.getLoadablePath());

console.log('=== 检查 L0 content=undefined 问题 ===');

// 检查 L0 内容中包含 undefined 的记录
const undefinedRecords = db.prepare(`
  SELECT session_key, role, content, timestamp 
  FROM l0_conversations 
  WHERE content = 'undefined' OR content LIKE '%undefined%'
  LIMIT 10
`).all();

console.log('content=undefined 的记录数:', undefinedRecords.length);
if (undefinedRecords.length > 0) {
  console.log('\n示例:');
  for (const r of undefinedRecords.slice(0, 3)) {
    console.log('  session:', r.session_key?.substring(0, 30));
    console.log('  role:', r.role);
    console.log('  content:', r.content?.substring(0, 50));
    console.log('  ---');
  }
}

// 统计各 session 的消息数量
console.log('\n=== 各 session 消息统计 ===');
const sessionStats = db.prepare(`
  SELECT session_key, 
         COUNT(*) as total,
         SUM(CASE WHEN content = 'undefined' THEN 1 ELSE 0 END) as undefined_count
  FROM l0_conversations 
  GROUP BY session_key
  ORDER BY total DESC
  LIMIT 10
`).all();

for (const s of sessionStats) {
  console.log(s.session_key?.substring(0, 40), ':', s.total, '条, undefined=', s.undefined_count);
}

// 特别检查 cron 的消息
console.log('\n=== Cron 会话消息 ===');
const cronMsgs = db.prepare(`
  SELECT role, content, timestamp 
  FROM l0_conversations 
  WHERE session_key LIKE '%cron%'
  ORDER BY timestamp DESC
  LIMIT 5
`).all();

for (const m of cronMsgs) {
  console.log('[' + m.role + ']', m.content?.substring(0, 60));
}

db.close();
