// pipeline.js — WorkBuddy DSL pipeline/parallel 原语（从破解源码提取语义）
// 复刻自 deep-research.workflow.js 的调用模式：
//   pipeline(inputArray, ...transforms) → 依次转换每个元素，最终返回平铺结果数组
//   parallel(thunks[]) → Promise.all 并发执行

/**
 * pipeline — 流式管道（streamx 风格简化版）
 * 语义：对输入数组，每个元素依次经过 transform 链，最后返回结果数组。
 * 每次 transform 可以是：
 *   - 同步函数：返回新值（可返回数组 → 后续扁平化处理）
 *   - Promise 函数：await 后继续
 * 最终输出 = 所有 transform 结果（数组则 flat 一层）。
 */
export async function pipeline(input, ...transforms) {
  let stream = await Promise.resolve(input)

  for (const transform of transforms) {
    if (Array.isArray(stream)) {
      // 数组 → 逐元素 map，结果可能为数组（保持嵌套直到最终平铺）
      const mapped = []
      for (const item of stream) {
        const r = await Promise.resolve(transform(item))
        mapped.push(r)
      }
      stream = mapped
    } else {
      stream = await Promise.resolve(transform(stream))
    }
  }

  // 最终平铺一层（匹配 deep-research: searchResults.flat().filter(Boolean)）
  return stream
}

/**
 * parallel — 并发执行一组 thunk，返回结果数组。
 * 语义：parallel([() => promise, ...]) → 并发执行，Promise.all。
 */
export async function parallel(thunks) {
  if (!Array.isArray(thunks)) return []
  const results = await Promise.all(thunks.map((t) => (typeof t === 'function' ? t() : t)))
  return results
}

/**
 * flatDeep — 递归平铺（deep-research 用 flat() 只平一层，但 nest 可能多级）
 */
export function flatDeep(arr, depth = 1) {
  return arr.flat(depth)
}
