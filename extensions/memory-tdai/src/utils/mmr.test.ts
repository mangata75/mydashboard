import { describe, it, expect } from "vitest";
import { cosineSimilarity, selectMMR, type MmrCandidate } from "./mmr.js";

function v(...vals: number[]): Float32Array {
  return new Float32Array(vals);
}

describe("cosineSimilarity", () => {
  it("returns 1 for identical vectors", () => {
    expect(cosineSimilarity(v(1, 2, 3), v(1, 2, 3))).toBeCloseTo(1, 10);
  });

  it("returns 0 for orthogonal vectors", () => {
    expect(cosineSimilarity(v(1, 0), v(0, 1))).toBeCloseTo(0, 10);
  });

  it("returns -1 for opposite vectors", () => {
    expect(cosineSimilarity(v(1, 0), v(-2, 0))).toBeCloseTo(-1, 10);
  });

  it("handles zero vectors gracefully", () => {
    expect(cosineSimilarity(v(0, 0), v(1, 1))).toBe(0);
    expect(cosineSimilarity(v(1, 1), v(0, 0))).toBe(0);
    expect(cosineSimilarity(v(0, 0), v(0, 0))).toBe(0);
  });

  it("handles dimension mismatch", () => {
    expect(cosineSimilarity(v(1), v(1, 2))).toBe(0);
  });

  it("handles null inputs", () => {
    expect(cosineSimilarity(null as unknown as Float32Array, v(1))).toBe(0);
    expect(cosineSimilarity(v(1), null as unknown as Float32Array)).toBe(0);
  });
});

describe("selectMMR", () => {
  const dupA = v(1, 0, 0);
  const dupB = v(0.98, 0.1, 0); // 与 dupA 高度相似（cos ≈ 0.995）
  const distinct = v(0, 0, 1); // 与 dupA/B 正交

  it("keeps input order when candidates <= topN", () => {
    const c: MmrCandidate[] = [
      { id: "a", rel: 0.9, vector: dupA },
      { id: "b", rel: 0.5, vector: distinct },
    ];
    const out = selectMMR(c, { lambda: 0.7, topN: 5 });
    expect(out.map((x) => x.id)).toEqual(["a", "b"]);
  });

  it("returns empty for empty input", () => {
    expect(selectMMR([], { lambda: 0.7, topN: 5 })).toEqual([]);
    expect(selectMMR([], { lambda: 0.7, topN: 0 })).toEqual([]);
  });

  it("lambda >= 1 behaves like plain top-N cut", () => {
    const c: MmrCandidate[] = [
      { id: "a", rel: 0.9, vector: dupA },
      { id: "b", rel: 0.8, vector: dupB },
      { id: "c", rel: 0.7, vector: distinct },
    ];
    const out = selectMMR(c, { lambda: 1, topN: 2 });
    expect(out.map((x) => x.id)).toEqual(["a", "b"]);
  });

  it("drops the duplicate when a diverse candidate exists (lambda=0.7)", () => {
    // rel: b 略高于 c，但 b 与 a 几乎重复 → MMR 应选 c
    const c: MmrCandidate[] = [
      { id: "a", rel: 1.0, vector: dupA },
      { id: "b", rel: 0.6, vector: dupB },
      { id: "c", rel: 0.5, vector: distinct },
    ];
    const out = selectMMR(c, { lambda: 0.7, topN: 2 });
    const ids = out.map((x) => x.id);
    expect(ids[0]).toBe("a");
    expect(ids).toContain("c");
    expect(ids).not.toContain("b");
  });

  it("prefers relevance heavily when lambda is high", () => {
    const c: MmrCandidate[] = [
      { id: "a", rel: 1.0, vector: dupA },
      { id: "b", rel: 0.99, vector: dupB },
      { id: "c", rel: 0.1, vector: distinct },
    ];
    const out = selectMMR(c, { lambda: 0.95, topN: 2 });
    expect(out.map((x) => x.id)).toEqual(["a", "b"]);
  });

  it("degrades safely when vectors are missing (maxSim=0)", () => {
    const c: MmrCandidate[] = [
      { id: "a", rel: 1.0 },
      { id: "b", rel: 0.9 },
      { id: "c", rel: 0.8 },
    ];
    const out = selectMMR(c, { lambda: 0.7, topN: 2 });
    expect(out.map((x) => x.id)).toEqual(["a", "b"]); // 纯相关性排序
  });

  it("selection order: first item is the most relevant one", () => {
    const c: MmrCandidate[] = [
      { id: "a", rel: 0.5, vector: dupA },
      { id: "b", rel: 1.0, vector: distinct },
    ];
    const out = selectMMR(c, { lambda: 0.7, topN: 2 });
    expect(out[0].id).toBe("b");
  });
});
