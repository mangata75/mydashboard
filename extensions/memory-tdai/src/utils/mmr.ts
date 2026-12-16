/**
 * MMR (Maximal Marginal Relevance) selection — 在 RRF 排序之后对候选池做多样性去重。
 *
 * 公式: MMR = argmax_{d ∈ R} [ λ·rel(d) − (1−λ)·max_{s ∈ S} sim(d, s) ]
 * - rel(d): 归一化相关性（rrfScore / maxRrf，0-1）
 * - sim(d, s): 与已选集合中候选的向量余弦相似度
 * - λ: 相关性 vs 多样性权衡（0.7 = 70% 相关性 + 30% 多样性惩罚）
 *
 * 纯函数、无副作用、无 I/O — 便于单测与离线回放。
 * 设计红线：不在此处发起任何 embedding/LLM 调用，向量由调用方从检索结果复用。
 */

export interface MmrCandidate {
  id: string;
  /** 归一化相关性分数（0-1），调用方负责归一化（rrfScore / maxRrf） */
  rel: number;
  /** 该候选的向量（Float32Array）；缺失则跳过多样性惩罚（安全退化） */
  vector?: Float32Array;
}

export interface MmrOptions {
  /** 0-1，越大越重相关性；1 退化为纯相关性排序（等价于原 RRF 截断） */
  lambda: number;
  /** 输出条数 */
  topN: number;
}

/** 向量余弦相似度（a、b 均为 float32 密集向量）。非法输入（空/维度不一致/零向量）返回 0。 */
export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  if (!a || !b || a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

/**
 * MMR 贪心选择：逐轮挑选「高相关 + 与已选集合低相似」的候选，直到 topN 或候选耗尽。
 * - 候选不足 topN 时返回全部，但保证首个是最相关（按 rel 降序；已降序输入顺序不变）
 * - λ ≥ 1：纯相关性，等价于按 rel 降序取前 topN
 * - 返回的数组顺序 = MMR 选择顺序（第一个是全局最相关）
 */
export function selectMMR(candidates: MmrCandidate[], options: MmrOptions): MmrCandidate[] {
  const { lambda, topN } = options;
  if (!candidates || candidates.length === 0 || topN <= 0) return [];
  // 候选不足 topN：不裁剪，但保证首个最相关（MMR 契约）。
  // sort 稳定：输入已按 rel 降序（调用方标准）时顺序不变。
  if (candidates.length <= topN) {
    return [...candidates].sort((a, b) => b.rel - a.rel);
  }
  // 纯相关性：按 rel 降序截取（与保序截取在降序输入下等价，无序输入也保证首个最相关）
  if (lambda >= 1) {
    return [...candidates].sort((a, b) => b.rel - a.rel).slice(0, topN);
  }

  const selected: MmrCandidate[] = [];
  const remaining = [...candidates];

  while (selected.length < topN && remaining.length > 0) {
    let bestIdx = 0;
    let bestScore = -Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const c = remaining[i];
      let maxSim = 0;
      if (c.vector && selected.length > 0) {
        for (const s of selected) {
          if (!s.vector) continue;
          const sim = cosineSimilarity(c.vector, s.vector);
          if (sim > maxSim) maxSim = sim;
        }
      }
      const score = lambda * c.rel - (1 - lambda) * maxSim;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    selected.push(remaining.splice(bestIdx, 1)[0]);
  }
  return selected;
}
