"use strict";
/**
 * arkcode-media-understanding Plugin v1.0.0
 *
 * 为 OpenClaw image 工具注册 arkcode（火山方舟）媒体理解 provider。
 *
 * 背景（2026-09-16）：
 * - image 工具报 "No media-understanding provider registered for arkcode"，
 *   根因是内置 provider 白名单只有 groq/deepgram/google/moonshot 等，arkcode 不在其中。
 * - 但 OpenClaw 插件可通过 api.registerMediaUnderstandingProvider() 注册自定义 provider（官方扩展点）。
 * - 本插件直接调用火山方舟 OpenAI-compatible 端点（chat/completions），
 *   使用 agents.defaults.imageModel 指定的模型（默认 doubao-seed-2.0-code，豆包视觉）。
 *
 * 非侵入式：不改 OpenClaw 核心源码，仅新增插件。
 */

// ============================
// 配置
// ============================
const DEFAULT_BASE_URL = "https://ark.cn-beijing.volces.com/api/coding/v3";
const DEFAULT_MODEL = "doubao-seed-2.0-code";

/**
 * 从 image 工具传入的 cfg 中解析 arkcode provider 配置
 * req.cfg 结构 = openclaw.json（含 models.providers.arkcode）
 */
function resolveArkRuntime(req) {
  const providerCfg = req?.cfg?.models?.providers?.arkcode;
  const baseUrl = (providerCfg?.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "");
  const apiKey = providerCfg?.apiKey || process.env.ARK_API_KEY;
  // 2026-10-28 修复：imageModel 形如 "arkcode/xxx" 时，provider 前缀会被原样发给
  // 火山方舟 coding 端点，导致 404 UnsupportedModel（实测带前缀必失败、去前缀 200）。
  // 因此这里统一剥掉 "provider/" 前缀，只把模型 ID 发出去。
  const rawModel = req?.model || DEFAULT_MODEL;
  const model = String(rawModel).split("/").pop();
  return { baseUrl, apiKey, model };
}

/**
 * 调用火山方舟 chat/completions（OpenAI-compatible）
 * content 数组：text + image_url(data URL)
 */
async function completeImage(req, images) {
  const { baseUrl, apiKey, model } = resolveArkRuntime(req);
  if (!apiKey) {
    throw new Error("arkcode media provider: 缺少 apiKey（openclaw.json models.providers.arkcode.apiKey 或环境变量 ARK_API_KEY）");
  }

  const prompt = req.prompt || "Describe the image.";
  const content = [{ type: "text", text: prompt }];
  for (const img of images) {
    const mime = img.mime || "image/png";
    const b64 = img.buffer.toString("base64");
    content.push({
      type: "image_url",
      image_url: { url: `data:${mime};base64,${b64}` },
    });
  }

  const maxTokens = typeof req.maxTokens === "number" && req.maxTokens > 0 ? req.maxTokens : 4096;
  // 超时不硬编码：优先用主代码传入的 timeoutMs；未传时读配置 tools.media.image.timeoutSeconds；
  // 仍无则用 OpenClaw 官方 media-understanding 默认（image: 60s）。（2026-10-16 修复，见 backup/image-timeout-fix-*）
  const cfgTimeoutSeconds = req?.cfg?.tools?.media?.image?.timeoutSeconds;
  const timeoutMs =
    typeof req.timeoutMs === "number" && req.timeoutMs > 0
      ? req.timeoutMs
      : typeof cfgTimeoutSeconds === "number" && cfgTimeoutSeconds > 0
        ? cfgTimeoutSeconds * 1000
        : 60000;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let resp;
  try {
    resp = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content }],
        max_tokens: maxTokens,
      }),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`arkcode describeImage failed [${resp.status}]: ${errText.slice(0, 300)}`);
  }

  const data = await resp.json();
  const text = data?.choices?.[0]?.message?.content ?? "";
  if (!text) {
    throw new Error("arkcode describeImage: 返回内容为空");
  }
  return { text, model };
}

// ============================
// Provider 定义
// ============================
const arkcodeMediaUnderstandingProvider = {
  id: "arkcode",
  capabilities: ["image"],
  describeImage: async (req) => {
    const result = await completeImage(req, [
      { buffer: req.buffer, fileName: req.fileName, mime: req.mime },
    ]);
    return result;
  },
  describeImages: async (req) => {
    const images = (req.images || []).map((img, i) => ({
      buffer: img.buffer,
      fileName: img.fileName || `image-${i + 1}`,
      mime: img.mime,
    }));
    const result = await completeImage(req, images);
    return result;
  },
};

// ============================
// 插件入口
// ============================
function register(api) {
  if (api && typeof api.registerMediaUnderstandingProvider === "function") {
    api.registerMediaUnderstandingProvider(arkcodeMediaUnderstandingProvider);
    console.log("[arkcode-media-understanding] 已注册 arkcode 媒体理解 provider（image 工具可用豆包 doubao-seed-2.0-code 识别图片）");
  } else {
    console.warn("[arkcode-media-understanding] api.registerMediaUnderstandingProvider 不可用，跳过注册");
  }
}

module.exports = register;
module.exports.default = register;
module.exports.openclaw = {
  id: "arkcode-media-understanding",
  mediaUnderstandingProviders: [arkcodeMediaUnderstandingProvider],
};
