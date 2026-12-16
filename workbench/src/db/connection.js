/**
 * 数据库连接管理
 * 使用 better-sqlite3 (同步 SQLite 驱动)
 */

import Database from 'better-sqlite3';
import { config } from '../config/index.js';
import { initSchema } from './schema.js';

let dbInstance = null;

/**
 * 获取数据库实例（单例）
 */
export function getDB() {
  if (!dbInstance) {
    dbInstance = new Database(config.db.path, {
      verbose: process.env.NODE_ENV === 'development' ? console.log : null,
    });
    dbInstance.pragma('journal_mode = WAL');
    dbInstance.pragma('foreign_keys = ON');

    // 初始化表结构
    initSchema(dbInstance);
  }
  return dbInstance;
}

/**
 * 关闭数据库连接
 */
export function closeDB() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
