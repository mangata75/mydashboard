/**
 * 知识库索引器 (Indexer)
 *
 * 负责：
 * 1. 文本分块 (chunking) - 将长文档切分为可检索的小块
 * 2. 关键词提取 - 从文本中提取有意义的关键词
 * 3. TF-IDF 向量化 - 计算每个关键词在每块的权重
 * 4. 倒排索引构建 - keyword → [(chunk_id, tfidf_score)]
 *
 * 对应 WorkBuddy 知识库的底层索引机制
 */

import { getDB } from '../db/connection.js';
import { config } from '../config/index.js';
import { randomUUID } from 'crypto';

// ========== 停用词表 ==========

const STOP_WORDS = new Set([
  // 中文停用词
  '的', '了', '是', '在', '我', '你', '他', '她', '它', '们', '和', '与', '或', '也', '都',
  '就', '还', '会', '能', '可以', '这', '那', '有', '没', '不', '要', '把', '到', '对',
  '从', '向', '为', '以', '于', '等', '之', '其', '上', '下', '中', '内', '外', '前', '后',
  '一个', '一些', '一种', '一样', '什么', '怎么', '为什么', '哪里', '哪个', '谁',
  '帮', '帮我', '请', '一下', '的话', '如果', '因为', '所以', '但是', '然后', '或者',
  // 英文停用词
  'the', 'a', 'an', 'is', 'are', 'was', 'were', 'i', 'you', 'he', 'she', 'it', 'we',
  'they', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by',
  'from', 'as', 'this', 'that', 'these', 'those', 'what', 'which', 'who', 'when',
  'where', 'why', 'how', 'do', 'does', 'did', 'will', 'would', 'could', 'should',
  'may', 'might', 'must', 'can', 'shall', 'has', 'have', 'had', 'been', 'being',
]);

// ========== 文本分块 ==========

/**
 * 将长文本分块
 *
 * 策略：
 * 1. 优先按段落分割（\n\n）
 * 2. 如果段落过长，按句子进一步分割
 * 3. 每块尽量接近 chunkSize，且与相邻块有 chunkOverlap 的重叠
 *
 * @param {string} text - 原始文本
 * @returns {Array<{index: number, content: string}>} 分块列表
 */
export function chunkText(text) {
  const { chunkSize, chunkOverlap } = config.knowledge;
  if (!text || text.trim().length === 0) return [];

  const chunks = [];

  // 1. 按段落分割
  const paragraphs = text.split(/\n\s*\n/).filter(p => p.trim().length > 0);

  let currentChunk = '';
  let chunkIndex = 0;

  for (const para of paragraphs) {
    if ((currentChunk + para).length <= chunkSize) {
      // 可以加入当前块
      currentChunk = currentChunk ? currentChunk + '\n\n' + para : para;
    } else {
      // 当前块已满，保存
      if (currentChunk) {
        chunks.push({ index: chunkIndex++, content: currentChunk });
        // 保留重叠部分
        const overlap = currentChunk.slice(-chunkOverlap);
        currentChunk = overlap + '\n\n' + para;
      } else {
        // 单个段落就超过 chunkSize，按句子分割
        const sentences = para.split(/[。！？.!?;；\n]+/).filter(s => s.trim().length > 0);
        for (const sentence of sentences) {
          if ((currentChunk + sentence).length <= chunkSize) {
            currentChunk = currentChunk ? currentChunk + sentence + '。' : sentence + '。';
          } else {
            if (currentChunk) {
              chunks.push({ index: chunkIndex++, content: currentChunk });
              const overlap = currentChunk.slice(-chunkOverlap);
              currentChunk = overlap + sentence + '。';
            } else {
              // 单句超长，硬切
              for (let i = 0; i < sentence.length; i += chunkSize) {
                chunks.push({ index: chunkIndex++, content: sentence.slice(i, i + chunkSize) });
              }
              currentChunk = '';
            }
          }
        }
      }
    }
  }

  // 保存最后一块
  if (currentChunk) {
    chunks.push({ index: chunkIndex++, content: currentChunk });
  }

  return chunks;
}

// ========== 关键词提取 ==========

/**
 * 从文本中提取关键词
 *
 * 策略：
 * 1. 中英文分词（空格+标点分割）
 * 2. 中文 n-gram（2-gram 和 3-gram）
 * 3. 过滤停用词
 * 4. 统计词频
 *
 * @param {string} text - 输入文本
 * @returns {Object<keyword, tf>} 关键词到词频的映射
 */
export function extractKeywords(text) {
  if (!text) return {};

  const lowerText = text.toLowerCase();
  const keywordFreq = new Map();

  // 1. 空格/标点分词
  const words = lowerText.split(/[\s,，。、!?！？;；:：""''""'()（）【】\[\]{}|/\\<>@#$%^&*+=~`]+/);

  for (const word of words) {
    const w = word.trim();
    if (w.length > 1 && !STOP_WORDS.has(w) && !/^\d+$/.test(w)) {
      keywordFreq.set(w, (keywordFreq.get(w) || 0) + 1);
    }
  }

  // 2. 中文 n-gram
  const chineseText = lowerText.replace(/[^\u4e00-\u9fa5]/g, '');
  for (let n = 2; n <= 4; n++) {
    for (let i = 0; i <= chineseText.length - n; i++) {
      const gram = chineseText.substring(i, i + n);
      if (gram.length === n && !STOP_WORDS.has(gram)) {
        // 只保留包含实际信息的 n-gram
        keywordFreq.set(gram, (keywordFreq.get(gram) || 0) + 1);
      }
    }
  }

  // 3. 转为对象并归一化
  const totalFreq = Array.from(keywordFreq.values()).reduce((a, b) => a + b, 0) || 1;
  const result = {};
  for (const [keyword, freq] of keywordFreq) {
    result[keyword] = freq / totalFreq;  // TF = freq / total
  }

  return result;
}

// ========== TF-IDF 计算 ==========

/**
 * 计算所有块的 IDF (Inverse Document Frequency)
 *
 * IDF(keyword) = log(N / DF(keyword))
 * N = 总块数
 * DF(keyword) = 包含该关键词的块数
 *
 * @param {Array<{chunkId, keywordVector}>} allChunks - 所有块及其关键词向量
 * @returns {Object<keyword, idf>} IDF 字典
 */
export function computeIDF(allChunks) {
  const N = allChunks.length;
  if (N === 0) return {};

  // 统计每个关键词出现在多少块中
  const dfMap = new Map();
  for (const chunk of allChunks) {
    const keywords = Object.keys(chunk.keywordVector);
    for (const kw of keywords) {
      dfMap.set(kw, (dfMap.get(kw) || 0) + 1);
    }
  }

  // 计算 IDF
  const idfMap = {};
  for (const [keyword, df] of dfMap) {
    idfMap[keyword] = Math.log((N + 1) / (df + 1)) + 1;  // 平滑处理
  }

  return idfMap;
}

/**
 * 计算 TF-IDF 向量
 * TF-IDF(keyword, chunk) = TF(keyword, chunk) * IDF(keyword)
 *
 * @param {Object<keyword, tf>} tfVector - TF 向量
 * @param {Object<keyword, idf>} idfMap - IDF 字典
 * @returns {Object<keyword, tfidf>} TF-IDF 向量
 */
export function computeTFIDF(tfVector, idfMap) {
  const result = {};
  for (const [keyword, tf] of Object.entries(tfVector)) {
    const idf = idfMap[keyword] || 0;
    result[keyword] = tf * idf;
  }
  return result;
}

// ========== 索引构建 ==========

/**
 * 为文档构建索引
 *
 * 流程：
 * 1. 将文档内容分块
 * 2. 为每块提取关键词（TF）
 * 3. 计算全局 IDF
 * 4. 计算每块的 TF-IDF
 * 5. 将块存入数据库
 * 6. 将倒排索引项存入数据库
 *
 * @param {string} documentId - 文档ID
 * @param {string} content - 文档内容
 * @returns {number} 创建的块数
 */
export function indexDocument(documentId, content) {
  const db = getDB();

  // 1. 分块
  const chunks = chunkText(content);
  if (chunks.length === 0) return 0;

  // 2. 提取每块的关键词（TF）
  const chunkData = chunks.map(chunk => ({
    content: chunk.content,
    tfVector: extractKeywords(chunk.content),
  }));

  // 3. 收集所有块用于 IDF 计算
  const allChunksForIDF = chunkData.map((cd, i) => ({
    chunkId: `temp_${i}`,
    keywordVector: cd.tfVector,
  }));

  // 4. 计算 IDF
  const idfMap = computeIDF(allChunksForIDF);

  // 5. 计算每块 TF-IDF 并存入数据库
  const insertChunk = db.prepare(`
    INSERT INTO knowledge_chunks (id, document_id, chunk_index, content, keyword_vector)
    VALUES (?, ?, ?, ?, ?)
  `);

  const insertIndex = db.prepare(`
    INSERT OR REPLACE INTO knowledge_inverted_index (keyword, chunk_id, tfidf_score)
    VALUES (?, ?, ?)
  `);

  // 删除旧的索引（如果存在）
  db.prepare('DELETE FROM knowledge_chunks WHERE document_id = ?').run(documentId);

  const indexTxn = db.transaction(() => {
    for (let i = 0; i < chunkData.length; i++) {
      const cd = chunkData[i];
      const chunkId = randomUUID();
      const tfidfVector = computeTFIDF(cd.tfVector, idfMap);

      // 存储块
      insertChunk.run(chunkId, documentId, i, cd.content, JSON.stringify(tfidfVector));

      // 存储倒排索引项
      for (const [keyword, tfidfScore] of Object.entries(tfidfVector)) {
        if (tfidfScore > 0) {
          insertIndex.run(keyword, chunkId, tfidfScore);
        }
      }
    }
  });

  indexTxn();

  return chunkData.length;
}

/**
 * 重建所有文档的索引
 * 当停用词表或分块策略变更时使用
 */
export function rebuildAllIndexes() {
  const db = getDB();
  const docs = db.prepare('SELECT id, content FROM knowledge_documents WHERE is_active = 1').all();

  // 清空索引表
  db.prepare('DELETE FROM knowledge_chunks').run();
  db.prepare('DELETE FROM knowledge_inverted_index').run();

  let totalChunks = 0;
  for (const doc of docs) {
    totalChunks += indexDocument(doc.id, doc.content);
  }

  return { documentCount: docs.length, totalChunks };
}
