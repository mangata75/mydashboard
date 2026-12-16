#!/usr/bin/env python3
"""
截图图文识别工具 - 使用 Kimi/Doubao 多模态模型
支持大图自动切分后拼接识别结果

用法:
  python3 scripts/ocr_image.py <图片路径> [--model kimi-k2.6] [--prompt "自定义提示词"]

依赖:
  pip install Pillow  # 通常已预装
"""

import os
import sys
import json
import base64
import argparse
import time
from io import BytesIO
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    print("请先安装 Pillow: pip install Pillow")
    sys.exit(1)

# ── 配置 ──────────────────────────────────────────
def load_ark_api_key():
    """从 openclaw.json 统一读取 provider apiKey（不硬编码，换 key 全局生效）"""
    cfg_path = os.path.expanduser("~/.openclaw/openclaw.json")
    with open(cfg_path, "r", encoding="utf-8") as f:
        cfg = json.load(f)
    key = (cfg.get("models", {}).get("providers", {}).get("arkcode", {}) or {}).get("apiKey")
    if not key:
        raise SystemExit(f"未在 {cfg_path} 找到 models.providers.arkcode.apiKey")
    return key


API_KEY = load_ark_api_key()
BASE_URL = "https://ark.cn-beijing.volces.com/api/coding/v3"
MODEL = "kimi-k2.6"  # 支持图片输入的模型

# 切分参数：大块减少切分数
MAX_CHUNK_SIZE = 2000       # 切分单块最大边长(px)
OVERLAP = 150               # 重叠区域(px)，避免文字被切分截断
# ─────────────────────────────────────────────────


def encode_image_to_base64(image_path: str) -> str:
    with open(image_path, "rb") as f:
        return base64.b64encode(f.read()).decode("utf-8")


def get_image_format(image_path: str) -> str:
    ext = Path(image_path).suffix.lower()
    return {"png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg"}.get(ext, "image/png")


def split_image(image_path: str):
    """将大图切分为多个小块，返回 [(chunk_image, bbox), ...]"""
    img = Image.open(image_path)
    w, h = img.size

    if w <= MAX_CHUNK_SIZE and h <= MAX_CHUNK_SIZE:
        yield (img, (0, 0, w, h))
        return

    step = MAX_CHUNK_SIZE - OVERLAP
    for top in range(0, h, step):
        for left in range(0, w, step):
            right = min(left + MAX_CHUNK_SIZE, w)
            bottom = min(top + MAX_CHUNK_SIZE, h)
            chunk = img.crop((left, top, right, bottom))
            yield (chunk, (left, top, right, bottom))


def chunk_to_base64_data_url(chunk_img):
    buf = BytesIO()
    chunk_img.save(buf, format="PNG", optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode("utf-8")
    return f"data:image/png;base64,{b64}"


def call_multimodal_api(messages: list, model: str = MODEL, max_retries: int = 3) -> str:
    """调用多模态模型 API（OpenAI 兼容格式），带重试"""
    import urllib.request

    url = f"{BASE_URL}/chat/completions"
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {API_KEY}",
    }

    for attempt in range(max_retries):
        try:
            body = json.dumps({
                "model": model,
                "messages": messages,
                "max_tokens": 4096,
                "temperature": 0.1,
            }).encode("utf-8")

            req = urllib.request.Request(url, data=body, headers=headers, method="POST")
            with urllib.request.urlopen(req, timeout=180) as resp:
                result = json.loads(resp.read().decode("utf-8"))
                return result["choices"][0]["message"]["content"]
        except Exception as e:
            if attempt < max_retries - 1:
                wait = 5 * (attempt + 1)
                print(f"  ⚠ 重试 {attempt+1}/{max_retries}: {e} (等待{wait}s)", flush=True)
                time.sleep(wait)
            else:
                return f"[错误] API 调用失败: {e}"


def main():
    parser = argparse.ArgumentParser(description="截图图文识别工具")
    parser.add_argument("image", help="图片文件路径")
    parser.add_argument("--model", default=MODEL, help=f"模型 (默认: {MODEL})")
    parser.add_argument("--prompt", default=None, help="自定义提示词")
    parser.add_argument("--no-chunk", action="store_true", help="禁用大图切分")
    parser.add_argument("--output", default=None, help="输出文件路径")
    args = parser.parse_args()

    if not os.path.exists(args.image):
        print(f"错误: 文件不存在: {args.image}")
        sys.exit(1)

    prompt = args.prompt or (
        "请详细描述这张截图中的所有可见内容，包括：\n"
        "1. 页面标题和弹窗标题\n"
        "2. 所有查询条件（输入框、下拉框、按钮的标签和类型）\n"
        "3. 数据表格的列名\n"
        "4. 所有可见的按钮名称\n"
        "5. 页面结构和布局说明\n"
        "请尽可能精确，不要遗漏任何可见的文字信息。"
        "如果看不清某些文字，直接说看不清，不要编造。"
    )

    img = Image.open(args.image)
    w, h = img.size
    print(f"图片: {args.image}")
    print(f"尺寸: {w}x{h}")
    print(f"模型: {args.model}")
    print()

    # 尝试整图识别
    if not args.no_chunk and (w > MAX_CHUNK_SIZE or h > MAX_CHUNK_SIZE):
        print(f"图片较大，切分为小块处理...")
        chunks = list(split_image(args.image))
        print(f"切分为 {len(chunks)} 块")

        results = []
        for i, (chunk_img, bbox) in enumerate(chunks):
            left, top, right, bottom = bbox
            label = f"块{i+1}/{len(chunks)} ({left},{top})-({right},{bottom})"
            print(f"  [{label}] 识别中...", end=" ", flush=True)

            data_url = chunk_to_base64_data_url(chunk_img)
            messages = [
                {
                    "role": "user",
                    "content": [
                        {"type": "image_url", "image_url": {"url": data_url}},
                        {
                            "type": "text",
                            "text": (
                                f"这是图片的一个区域（左上角({left},{top})，右下角({right},{bottom})）。"
                                f"请详细描述图中所有可见的文字内容，包括标签、字段名、数值、按钮文字等。"
                                f"注意：这是整体截图的一部分，内容可能不完整。"
                            ),
                        },
                    ],
                }
            ]
            result = call_multimodal_api(messages, args.model)
            char_count = len(result) if result else 0
            print(f"完成 ({char_count}字符)", flush=True)
            results.append((bbox, result))

        # 保存各块原始结果
        raw_parts = []
        for bbox, text in results:
            left, top, right, bottom = bbox
            raw_parts.append(f"【区域 ({left},{top})-({right},{bottom})】\n{text}")
        raw_text = "\n\n".join(raw_parts)

        # 先保存原始拼接结果（保证不丢数据）
        out_path = args.output or (Path(args.image).with_suffix(".ocr.txt"))
        with open(out_path, "w", encoding="utf-8") as f:
            f.write(raw_text)
        print(f"原始拼接结果已保存到: {out_path}")

        # 尝试合并，失败则直接用原始拼接
        final = raw_text
        try:
            print("\n尝试合并去重...", flush=True)
            merge_prompt = (
                f"以下是图片各区域的识别结果，请合并去重，整理成完整的结构化文档内容：\n\n{raw_text}"
            )
            messages = [
                {"role": "user", "content": [{"type": "text", "text": merge_prompt}]}
            ]
            merged = call_multimodal_api(messages, args.model)
            if merged and len(merged) > 50:
                final = merged
                # 覆盖保存合并后的结果
                with open(out_path, "w", encoding="utf-8") as f:
                    f.write(final)
                print(f"合并结果已更新到: {out_path}")
            else:
                print("  ⚠ 合并结果为空或过短，使用原始拼接", flush=True)
        except Exception as e:
            print(f"  ⚠ 合并失败: {e}，使用原始拼接", flush=True)
    else:
        print(f"整图识别 ({w}x{h})...", flush=True)
        data_url = f"data:{get_image_format(args.image)};base64,{encode_image_to_base64(args.image)}"
        messages = [
            {
                "role": "user",
                "content": [
                    {"type": "image_url", "image_url": {"url": data_url}},
                    {"type": "text", "text": prompt},
                ],
            }
        ]
        final = call_multimodal_api(messages, args.model)

    print("\n" + "=" * 60)
    print("识别结果:")
    print("=" * 60)
    print(final)
    print("=" * 60)

    # 如果没保存过（非切分模式），保存
    out_path = args.output or (Path(args.image).with_suffix(".ocr.txt"))
    if not os.path.exists(out_path) or os.path.getsize(out_path) == 0:
        with open(out_path, "w", encoding="utf-8") as f:
            f.write(final)
        print(f"\n结果已保存到: {out_path}")


if __name__ == "__main__":
    main()