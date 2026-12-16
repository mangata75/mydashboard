/**
 * Unit tests for auto-recall hook (performAutoRecall).
 *
 * Covers (current architecture: performAutoRecall injects L3 persona + L2 profile
 * + fixed recent-QA only; L1 retrieval moved to Optimizer plugin):
 * - AR-01: persona injection into appendSystemContext
 * - AR-02: scoreThreshold filtering (no match → undefined)
 * - AR-03: empty results → returns empty, no error
 * - Edge cases: short/empty text, graceful persona/scene/search failures
 * - L2 heat time-curve decay: applyHeatDecay math + extractL2FromSceneBlocks top-K
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { performAutoRecall } from "./auto-recall.js";
import type { RecallResult } from "./auto-recall.js";
import type { MemoryTdaiConfig } from "../config.js";
import type { VectorStore, VectorSearchResult } from "../store/vector-store.js";
import type { EmbeddingService } from "../store/embedding.js";
import { parseConfig } from "../config.js";

// ============================
// Mock modules: fs, scene-index, scene-navigation, l1-reader
// ============================

vi.mock("node:fs/promises", () => ({
  default: {
    readFile: vi.fn().mockRejectedValue(new Error("no file")),
    readdir: vi.fn().mockRejectedValue(new Error("no dir")),
  },
}));

vi.mock("../scene/scene-index.js", () => ({
  readSceneIndex: vi.fn().mockResolvedValue([]),
}));

vi.mock("../scene/scene-navigation.js", () => ({
  generateSceneNavigation: vi.fn().mockReturnValue(""),
  stripSceneNavigation: vi.fn().mockImplementation((s: string) => s),
}));

vi.mock("../record/l1-reader.js", () => ({
  queryMemoryRecords: vi.fn().mockReturnValue([]),
}));

// ============================
// Helpers
// ============================

function makeConfig(overrides?: Partial<MemoryTdaiConfig["recall"]>): MemoryTdaiConfig {
  const base = parseConfig({});
  return {
    ...base,
    recall: {
      ...base.recall,
      ...overrides,
    },
  };
}

function createMockLogger() {
  return {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
}

function createMockVectorStore(results: VectorSearchResult[] = []): VectorStore {
  return {
    search: vi.fn().mockReturnValue(results),
    searchL0: vi.fn().mockReturnValue([]),
    upsert: vi.fn().mockReturnValue(true),
    upsertL0: vi.fn().mockReturnValue(true),
    delete: vi.fn().mockReturnValue(true),
    deleteBatch: vi.fn().mockReturnValue(true),
    deleteL0: vi.fn().mockReturnValue(true),
    count: vi.fn().mockReturnValue(0),
    countL0: vi.fn().mockReturnValue(0),
    init: vi.fn().mockReturnValue({ needsReindex: false }),
    close: vi.fn(),
    isDegraded: vi.fn().mockReturnValue(false),
    getAllL1Texts: vi.fn().mockReturnValue([]),
    getAllL0Texts: vi.fn().mockReturnValue([]),
    reindexAll: vi.fn().mockResolvedValue({ l1Count: 0, l0Count: 0 }),
    queryL1Records: vi.fn().mockReturnValue([]),
    queryL0ForL1: vi.fn().mockReturnValue([]),
    queryL0GroupedBySessionId: vi.fn().mockReturnValue([]),
    deleteL1ExpiredByUpdatedTime: vi.fn().mockReturnValue(0),
    isFtsAvailable: vi.fn().mockReturnValue(false),
    ftsSearchL1: vi.fn().mockReturnValue([]),
    ftsSearchL0: vi.fn().mockReturnValue([]),
  } as unknown as VectorStore;
}

function createMockEmbeddingService(): EmbeddingService {
  return {
    embed: vi.fn().mockResolvedValue(new Float32Array([0.1, 0.2, 0.3])),
    embedBatch: vi.fn().mockResolvedValue([new Float32Array([0.1, 0.2, 0.3])]),
    getDimensions: vi.fn().mockReturnValue(768),
    getProviderInfo: vi.fn().mockReturnValue({ provider: "mock", model: "mock-model" }),
    isReady: vi.fn().mockReturnValue(true),
    startWarmup: vi.fn(),
  };
}

// ============================
// Tests
// ============================

describe("performAutoRecall", () => {
  beforeEach(async () => {
    vi.clearAllMocks();

    // Re-apply default mock implementations after clearAllMocks.
    // clearAllMocks only resets call history / return values, NOT the
    // implementation set via mockResolvedValue / mockReturnValue / mockImplementation.
    // Tests that override these (e.g. AR-01 "order context") leak state into later tests.
    const fs = await import("node:fs/promises");
    (fs.default.readFile as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("no file"));
    (fs.default.readdir as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("no dir"));

    const { readSceneIndex } = await import("../scene/scene-index.js");
    (readSceneIndex as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    const { generateSceneNavigation, stripSceneNavigation } = await import("../scene/scene-navigation.js");
    (generateSceneNavigation as ReturnType<typeof vi.fn>).mockReturnValue("");
    (stripSceneNavigation as ReturnType<typeof vi.fn>).mockImplementation((s: string) => s);

    const { queryMemoryRecords } = await import("../record/l1-reader.js");
    (queryMemoryRecords as ReturnType<typeof vi.fn>).mockReturnValue([]);
  });

  // ─────────────────────────────────────
  // AR-01: Injects memory into appendSystemContext
  // ─────────────────────────────────────

  describe("AR-01: injects memory into appendSystemContext", () => {
    it("should include persona in appendSystemContext when persona file exists", async () => {
      const fs = await import("node:fs/promises");
      (fs.default.readFile as ReturnType<typeof vi.fn>).mockResolvedValue("用户是一名资深工程师，擅长后端开发。");

      const { stripSceneNavigation } = await import("../scene/scene-navigation.js");
      (stripSceneNavigation as ReturnType<typeof vi.fn>).mockImplementation((s: string) => s);

      const cfg = makeConfig({ strategy: "keyword" });
      const result = await performAutoRecall({
        userText: "告诉我关于用户的信息",
        actorId: "a1",
        sessionKey: "s1",
        cfg,
        pluginDataDir: "/tmp/test-data",
        logger: createMockLogger(),
      });

      expect(result).toBeDefined();
      expect(result!.appendSystemContext).toContain("<user-persona>");
      expect(result!.appendSystemContext).toContain("用户是一名资深工程师");
    });

  });

  // ─────────────────────────────────────
  // AR-02: maxResults + scoreThreshold
  // ─────────────────────────────────────

  describe("AR-02: maxResults + scoreThreshold filtering and limiting", () => {
    it("should filter out results below scoreThreshold", async () => {
      const { queryMemoryRecords } = await import("../record/l1-reader.js");
      (queryMemoryRecords as ReturnType<typeof vi.fn>).mockReturnValue([
        {
          id: "mem-no-match",
          content: "完全不相关的内容ZZZZZ",
          type: "persona",
          priority: 50,
          scene_name: "",
          source_message_ids: [],
          metadata: {},
          timestamps: [],
          createdAt: "",
          updatedAt: "",
          sessionKey: "",
          sessionId: "",
        },
      ]);

      const cfg = makeConfig({ strategy: "keyword", scoreThreshold: 0.5 });
      const result = await performAutoRecall({
        userText: "编程TypeScript",
        actorId: "a1",
        sessionKey: "s1",
        cfg,
        pluginDataDir: "/tmp/test-data",
        logger: createMockLogger(),
      });

      // No match above threshold → undefined
      expect(result).toBeUndefined();
    });
  });

  // ─────────────────────────────────────
  // AR-03: VectorStore empty → returns empty
  // ─────────────────────────────────────

  describe("AR-03: VectorStore empty → returns empty, no error", () => {
    it("should return undefined when vectorStore returns no results", async () => {
      const mockVectorStore = createMockVectorStore([]);
      const mockEmbedding = createMockEmbeddingService();

      const cfg = makeConfig({ strategy: "embedding" });
      const result = await performAutoRecall({
        userText: "搜索一些内容试试看",
        actorId: "a1",
        sessionKey: "s1",
        cfg,
        pluginDataDir: "/tmp/test-data",
        logger: createMockLogger(),
        vectorStore: mockVectorStore,
        embeddingService: mockEmbedding,
      });

      expect(result).toBeUndefined();
    });

    it("should return undefined when no memories, persona, or scenes exist", async () => {
      const cfg = makeConfig({ strategy: "keyword" });
      const result = await performAutoRecall({
        userText: "这是一个测试查询内容",
        actorId: "a1",
        sessionKey: "s1",
        cfg,
        pluginDataDir: "/tmp/test-data",
        logger: createMockLogger(),
      });

      expect(result).toBeUndefined();
    });
  });

  // ─────────────────────────────────────
  // Edge cases
  // ─────────────────────────────────────

  describe("edge cases", () => {
    it("should still inject persona/scene when user text is short (skips memory search only)", async () => {
      const fs = await import("node:fs/promises");
      (fs.default.readFile as ReturnType<typeof vi.fn>).mockResolvedValue("用户是一名工程师。");

      const { stripSceneNavigation } = await import("../scene/scene-navigation.js");
      (stripSceneNavigation as ReturnType<typeof vi.fn>).mockImplementation((s: string) => s);

      const cfg = makeConfig();
      const result = await performAutoRecall({
        userText: "hi",
        actorId: "a1",
        sessionKey: "s1",
        cfg,
        pluginDataDir: "/tmp/test-data",
        logger: createMockLogger(),
      });

      // Short text skips memory search, but persona is still injected
      expect(result).toBeDefined();
      expect(result!.appendSystemContext).toContain("<user-persona>");
      expect(result!.appendSystemContext).toContain("用户是一名工程师");
    });

    it("should still inject persona/scene when user text is empty (skips memory search only)", async () => {
      const fs = await import("node:fs/promises");
      (fs.default.readFile as ReturnType<typeof vi.fn>).mockResolvedValue("用户喜欢简洁的回答。");

      const { stripSceneNavigation } = await import("../scene/scene-navigation.js");
      (stripSceneNavigation as ReturnType<typeof vi.fn>).mockImplementation((s: string) => s);

      const cfg = makeConfig();
      const result = await performAutoRecall({
        userText: "",
        actorId: "a1",
        sessionKey: "s1",
        cfg,
        pluginDataDir: "/tmp/test-data",
        logger: createMockLogger(),
      });

      // Empty text skips memory search, but persona is still injected
      expect(result).toBeDefined();
      expect(result!.appendSystemContext).toContain("<user-persona>");
      expect(result!.appendSystemContext).toContain("用户喜欢简洁的回答");
      // No relevant-memories section
      expect(result!.appendSystemContext).not.toContain("<relevant-memories>");
    });

    it("should return undefined when user text is empty AND no persona/scene exist", async () => {
      const cfg = makeConfig();
      const result = await performAutoRecall({
        userText: "",
        actorId: "a1",
        sessionKey: "s1",
        cfg,
        pluginDataDir: "/tmp/test-data",
        logger: createMockLogger(),
      });

      // No memories, no persona, no scenes → undefined
      expect(result).toBeUndefined();
    });

    it("should handle persona file read failure gracefully", async () => {
      const fs = await import("node:fs/promises");
      (fs.default.readFile as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("ENOENT"));

      const cfg = makeConfig({ strategy: "keyword" });
      // Should not throw
      const result = await performAutoRecall({
        userText: "这是一个正常的查询文本",
        actorId: "a1",
        sessionKey: "s1",
        cfg,
        pluginDataDir: "/tmp/test-data",
        logger: createMockLogger(),
      });

      // No error thrown, just no persona
      expect(result === undefined || result?.appendSystemContext?.indexOf("<user-persona>") === -1).toBeTruthy();
    });

    it("should handle scene index read failure gracefully", async () => {
      const { readSceneIndex } = await import("../scene/scene-index.js");
      (readSceneIndex as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("fail"));

      const cfg = makeConfig({ strategy: "keyword" });
      // Should not throw
      const result = await performAutoRecall({
        userText: "这是一个正常的查询文本",
        actorId: "a1",
        sessionKey: "s1",
        cfg,
        pluginDataDir: "/tmp/test-data",
        logger: createMockLogger(),
      });

      // Graceful — no scene navigation, but no crash
      expect(true).toBe(true);
    });

    it("should handle memory search failure gracefully and return empty", async () => {
      const { queryMemoryRecords } = await import("../record/l1-reader.js");
      (queryMemoryRecords as ReturnType<typeof vi.fn>).mockImplementation(() => { throw new Error("disk fail"); });

      const cfg = makeConfig({ strategy: "keyword" });
      const result = await performAutoRecall({
        userText: "搜索失败场景测试内容",
        actorId: "a1",
        sessionKey: "s1",
        cfg,
        pluginDataDir: "/tmp/test-data",
        logger: createMockLogger(),
      });

      // Should degrade gracefully — not throw
      expect(result).toBeUndefined();
    });
  });

  describe("L2 heat time-curve decay (applyHeatDecay + extractL2FromSceneBlocks)", () => {
    it("applyHeatDecay: fresh keeps full heat, stale halves per half-life, missing/invalid updated → no decay", async () => {
      const { applyHeatDecay } = await import("./auto-recall.js");
      const now = Date.UTC(2026, 7, 14); // 2026-08-14T00:00:00Z

      // 刚刚更新 → 几乎无衰减
      expect(applyHeatDecay(100, "2026-08-14T00:00:00.000Z", 15, now)).toBeCloseTo(100, 5);
      // 15 天前 → 一半
      expect(applyHeatDecay(100, "2026-07-30T00:00:00.000Z", 15, now)).toBeCloseTo(50, 4);
      // 30 天前 → 四分之一
      expect(applyHeatDecay(100, "2026-07-15T00:00:00.000Z", 15, now)).toBeCloseTo(25, 4);
      // updated 缺失 → 不衰减
      expect(applyHeatDecay(100, undefined, 15, now)).toBe(100);
      // updated 非法 → 不衰减
      expect(applyHeatDecay(100, "not-a-date", 15, now)).toBe(100);
      // heat <= 0 → 原样返回
      expect(applyHeatDecay(0, "2026-08-14T00:00:00.000Z", 15, now)).toBe(0);
    });

    it("extractL2FromSceneBlocks: fresh low-heat scenes beat a stale high-heat scene for top-K", async () => {
      const fs = await import("node:fs/promises");
      const readFileMock = (fs.default.readFile as ReturnType<typeof vi.fn>);
      readFileMock.mockReset();
      readFileMock.mockImplementation(async (p: string) => {
        if (p.includes("scene_index.json")) {
          return JSON.stringify([
            { filename: "stale.md", summary: "stale heavy topic", heat: 200, created: "2026-01-01", updated: "2026-05-01" },
            { filename: "fresh.md", summary: "fresh light topic", heat: 100, created: "2026-01-01", updated: "2026-08-13" },
            { filename: "fresh2.md", summary: "fresh2 topic", heat: 100, created: "2026-01-01", updated: "2026-08-13" },
            { filename: "fresh3.md", summary: "fresh3 topic", heat: 60, created: "2026-01-01", updated: "2026-08-12" },
          ]);
        }
        if (p.endsWith("stale.md")) {
          return "-----META-START-----\nupdated: 2026-05-01\nheat: 200\n-----META-END-----\n\n## 用户核心特征\nSTALE feature\n\n## 用户偏好\npref\n\n## 隐性信号\nsignal";
        }
        if (p.endsWith("fresh.md")) {
          return "-----META-START-----\nupdated: 2026-08-13\nheat: 100\n-----META-END-----\n\n## 用户核心特征\nFRESH feature\n\n## 用户偏好\npref\n\n## 隐性信号\nsignal";
        }
        if (p.endsWith("fresh2.md")) {
          return "-----META-START-----\nupdated: 2026-08-13\nheat: 100\n-----META-END-----\n\n## 用户核心特征\nFRESH2 feature\n\n## 用户偏好\npref\n\n## 隐性信号\nsignal";
        }
        if (p.endsWith("fresh3.md")) {
          return "-----META-START-----\nupdated: 2026-08-12\nheat: 60\n-----META-END-----\n\n## 用户核心特征\nFRESH3 feature\n\n## 用户偏好\npref\n\n## 隐性信号\nsignal";
        }
        return "";
      });

      const { extractL2FromSceneBlocks } = await import("./auto-recall.js");
      const result = await extractL2FromSceneBlocks("/tmp/heat-test", "", 15);
      // stale.md: heat 200 @ 2026-05-01 → ~105天前 → 200*0.5^(105/15) ≈ 1.6（被降权挤出 top-3）
      // fresh/fresh2: heat 100 @ 2026-08-13 → ~1天前 → ≈ 95.5
      // fresh3: heat 60 @ 2026-08-12 → ~2天前 → ≈ 54.6
      expect(result).toContain("FRESH feature");
      expect(result).toContain("FRESH2 feature");
      expect(result).toContain("FRESH3 feature");
      expect(result).not.toContain("STALE feature");
    });
  });
});
