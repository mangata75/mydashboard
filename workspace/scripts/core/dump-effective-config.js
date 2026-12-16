#!/usr/bin/env node
/**
 * dump-effective-config v1.0 (B1-1)
 * 配置单一事实源审计 —— 输出每个配置项的"实际生效值 + 来源"
 *
 * 生效优先级: env > openclaw.json 实配 > plugin.json configSchema 默认 > 代码 DEFAULT
 * 只读脚本,零副作用。对标 dsh --dump-config。
 *
 * 用法:
 *   node scripts/dump-effective-config.js              # 全部插件
 *   node scripts/dump-effective-config.js context-optimizer
 *   node scripts/dump-effective-config.js memory-tdai
 *
 * 覆盖范围(随插件扩展):
 *   - context-optimizer (extensions/context-optimizer/index.ts DEFAULT_CONFIG + plugin.json)
 *   - memory-tdai        (config.ts pipeline/recall + task-scheduler-v3.ts + task-orchestrator-hook-fixed.ts)
 */
"use strict";
const fs = require("fs");
const path = require("path");

const OPENCLAW_HOME = process.env.OPENCLAW_HOME || "/root/.openclaw";
const openclawJsonPath = path.join(OPENCLAW_HOME, "openclaw.json");
const extensionsDir = path.join(OPENCLAW_HOME, "extensions");

const PLUGINS = {
  "context-optimizer": {
    codeDefaults: {
      triggerThreshold: 120000,      // index.ts DEFAULT_CONFIG
      preemptiveThreshold: 60000,    // index.ts DEFAULT_CONFIG (⚠️ env 名错位见下)
      targetTokens: 40000,           // index.ts DEFAULT_CONFIG
      preserveRecentTurns: 3,        // index.ts DEFAULT_CONFIG
      llmModel: "glm-5",             // index.ts DEFAULT_CONFIG
      cacheTimeout: 300000           // index.ts DEFAULT_CONFIG
    },
    envOverrides: {
      CONTEXT_OPTIMIZER_THRESHOLD: "preemptiveThreshold", // ⚠️ 命名错位: 名字像 triggerThreshold,实际写 preemptiveThreshold (index.ts:641-642)
      CONTEXT_OPTIMIZER_MODEL: "llmModel"
    }
  },
  "memory-tdai": {
    codeDefaults: {
      // pipeline (config.ts:293+)
      everyNConversations: 5,
      enableWarmup: true,
      l1IdleTimeoutSeconds: 60,
      l2DelayAfterL1Seconds: 90,
      l2MinIntervalSeconds: 300,
      l2MaxIntervalSeconds: 1800,
      sessionActiveWindowHours: 24,
      // recall (config.ts recall group)
      maxResults: 5,
      scoreThreshold: 0.3,
      // scheduler (src/orchestrator/task-scheduler-v3.ts:140)
      maxConcurrency: 10,
      taskTimeoutMs: 300000,
      maxRetries: 2,
      retryDelayMs: 800,
      // orchestrator (src/hooks/task-orchestrator-hook-fixed.ts:442)
      maxSteps: 15,
      executionTimeout: 300000,
      maxParallel: 10
    },
    envOverrides: {}
  }
};

function loadJson(p) {
  try { return JSON.parse(fs.readFileSync(p, "utf-8")); }
  catch { return null; }
}

function fmt(v) {
  if (typeof v === "string") return v;
  return JSON.stringify(v);
}

/** 递归在嵌套配置组(pipeline/recall/embedding 等)里查找 key */
function deepFind(obj, key, depth = 0) {
  if (!obj || typeof obj !== "object" || depth > 6) return undefined;
  if (key in obj) return obj[key];
  for (const v of Object.values(obj)) {
    const r = deepFind(v, key, depth + 1);
    if (r !== undefined) return r;
  }
  return undefined;
}

function main() {
  const filter = process.argv[2] || "all";
  const openclaw = loadJson(openclawJsonPath);
  if (!openclaw) { console.error("✗ openclaw.json 读取失败"); process.exit(1); }
  const entries = openclaw.plugins?.entries || {};

  const targets = Object.keys(PLUGINS).filter(id => filter === "all" || filter === id);
  if (targets.length === 0) { console.error("未知插件:", filter, "| 可选:", Object.keys(PLUGINS).join(",")); process.exit(1); }

  console.log(`# dump-effective-config  (${new Date().toISOString()})`);
  console.log(`# 生效优先级: env > openclaw.json > plugin.json schema > 代码默认`);

  for (const id of targets) {
    const def = PLUGINS[id];
    const jsonCfg = entries[id]?.config || {};
    const pluginJson = loadJson(path.join(extensionsDir, id, "openclaw.plugin.json"));
    const schemaDefaults = {};
    if (pluginJson?.configSchema?.properties) {
      for (const [k, v] of Object.entries(pluginJson.configSchema.properties)) {
        if ("default" in v) schemaDefaults[k] = v.default;
      }
    }

    console.log(`\n=== ${id} (enabled: ${entries[id]?.enabled ?? "?"}) ===`);
    console.log(`| 配置项 | 生效值 | 来源 | 代码默认 | 漂移/说明 |`);
    console.log(`|---|---|---|---|---|`);

    for (const key of Object.keys(def.codeDefaults)) {
      let envKey = null;
      for (const [e, k] of Object.entries(def.envOverrides)) if (k === key) envKey = e;
      const envRaw = envKey && process.env[envKey] !== undefined ? process.env[envKey] : undefined;
      const envVal = envRaw !== undefined ? (typeof def.codeDefaults[key] === "number" ? Number(envRaw) : envRaw) : undefined;

      const codeVal = def.codeDefaults[key];
      const jsonVal = key in jsonCfg ? jsonCfg[key] : deepFind(jsonCfg, key);
      const schemaVal = key in schemaDefaults ? schemaDefaults[key] : undefined;

      let effective, source;
      if (envVal !== undefined) { effective = envVal; source = `env(${envKey})`; }
      else if (jsonVal !== undefined) { effective = jsonVal; source = "openclaw.json"; }
      else if (schemaVal !== undefined) { effective = schemaVal; source = "plugin.json schema"; }
      else { effective = codeVal; source = "代码默认"; }

      const drift = [];
      if (jsonVal !== undefined && jsonVal !== codeVal) drift.push("json≠代码");
      if (schemaVal !== undefined && schemaVal !== codeVal) drift.push("schema≠代码");
      if (envVal !== undefined) drift.push("env覆盖");
      if (drift.length === 0) drift.push("一致");
      if (envKey && envRaw === undefined && def.envOverrides[envKey]) drift.push(`(env ${envKey} 未设置)`);
      console.log(`| ${key} | ${fmt(effective)} | ${source} | ${fmt(codeVal)} | ${drift.join(", ")} |`);
    }
  }
}

main();
