#!/usr/bin/env python3
"""
图文识别脚本 - 支持多模型自动降级 + 自动裁切
用法: python3 vision.py <图片路径> [提示词] [--model 模型名]
      python3 vision.py screenshot.png "描述这个页面"
      python3 vision.py screenshot.png --model kimi-k2.6
      python3 vision.py screenshot.png --crop        # 强制裁切左右
      python3 vision.py screenshot.png --no-crop     # 不裁切

自动裁切: 图片宽度>1200px 时自动裁切为左(表单)+右(说明)分别识别再合并
默认模型顺序: kimi-k2.6 → doubao-seed-2.0-code → doubao-seed-code
"""

import sys
import os
import json
import base64
import urllib.request
import urllib.error
import time
import io
import tempfile

CONFIG_PATH = os.path.expanduser("~/.openclaw/openclaw.json")

VISION_MODELS = [
    "kimi-k2.6",
    "doubao-seed-2.0-code",
    "doubao-seed-code",
]

CROP_THRESHOLD = 1200  # 宽度超过此值自动裁切


def load_config():
    with open(CONFIG_PATH) as f:
        config = json.load(f)
    provider = config["models"]["providers"]["arkcode"]
    return {
        "base_url": provider["baseUrl"].rstrip("/"),
        "api_key": provider["apiKey"],
    }


def encode_image(image_path):
    with open(image_path, "rb") as f:
        return base64.b64encode(f.read()).decode("utf-8")


def get_mime(ext):
    mime_map = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".gif": "image/gif",
        ".webp": "image/webp",
    }
    return mime_map.get(ext, "image/png")


def get_image_size(image_path):
    """获取图片尺寸，不依赖 PIL"""
    try:
        from PIL import Image
        with Image.open(image_path) as img:
            return img.size
    except ImportError:
        return None


def crop_image(image_path, crop_left=True):
    """裁切图片左半或右半，不压缩"""
    from PIL import Image
    with Image.open(image_path) as img:
        w, h = img.size
        mid = w // 2
        if crop_left:
            box = (0, 0, mid, h)
        else:
            box = (mid, 0, w, h)
        cropped = img.crop(box)
        tmp = tempfile.NamedTemporaryFile(suffix=".png", delete=False)
        cropped.save(tmp.name)
        return tmp.name


def call_model(cfg, model, image_path, prompt, timeout=120):
    ext = os.path.splitext(image_path)[1].lower()
    mime = get_mime(ext)
    image_data = encode_image(image_path)
    data_url = f"data:{mime};base64,{image_data}"

    payload = {
        "model": model,
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt},
                    {"type": "image_url", "image_url": {"url": data_url}},
                ],
            }
        ],
        "stream": False,
    }

    req = urllib.request.Request(
        url=f"{cfg['base_url']}/chat/completions",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {cfg['api_key']}",
        },
        method="POST",
    )

    with urllib.request.urlopen(req, timeout=timeout) as resp:
        result = json.loads(resp.read().decode("utf-8"))
        return result["choices"][0]["message"]["content"]


def try_models(cfg, models_to_try, image_path, prompt, timeout=120):
    last_error = None
    for m in models_to_try:
        try:
            print(f"[尝试模型: {m}]", file=sys.stderr)
            result = call_model(cfg, m, image_path, prompt, timeout)
            print(f"[成功: {m}]", file=sys.stderr)
            return result
        except urllib.error.HTTPError as e:
            body = e.read().decode("utf-8", errors="replace")
            last_error = f"HTTP {e.code}: {body}"
            print(f"[{m} 失败] {last_error}", file=sys.stderr)
        except Exception as e:
            last_error = str(e)
            print(f"[{m} 失败] {last_error}", file=sys.stderr)
        time.sleep(1)
    return None


def analyze(image_path, prompt=None, model=None, force_crop=False, no_crop=False):
    if prompt is None:
        prompt = "详细描述这张图片的内容"

    cfg = load_config()
    models_to_try = [model] if model else VISION_MODELS

    # 检查是否需要裁切
    should_crop = False
    size = get_image_size(image_path)
    if size and not no_crop:
        w, h = size
        if force_crop or w > CROP_THRESHOLD:
            should_crop = True
            print(f"[图片宽度 {w}px > {CROP_THRESHOLD}px，自动裁切左右分别识别]", file=sys.stderr)

    if should_crop:
        # 裁切左右（不压缩）
        left_path = crop_image(image_path, crop_left=True)
        right_path = crop_image(image_path, crop_left=False)

        # 识别左侧（表单区域）
        print("--- 识别左侧（表单区域）---", file=sys.stderr)
        left_result = try_models(cfg, models_to_try, left_path, prompt, timeout=180)
        os.unlink(left_path)

        # 识别右侧（说明区域）
        print("--- 识别右侧（说明区域）---", file=sys.stderr)
        right_prompt = "描述这个页面右侧说明文档区域的所有内容，包括字段说明、操作规则、校验规则等。列出所有可见文字。"
        right_result = try_models(cfg, models_to_try, right_path, right_prompt)
        os.unlink(right_path)

        # 合并结果
        parts = []
        if left_result:
            parts.append("【左侧表单区域】\n" + left_result)
        if right_result:
            parts.append("\n【右侧说明区域】\n" + right_result)
        if not parts:
            return "[错误] 左右两侧均识别失败"

        return "\n\n---\n\n".join(parts)
    else:
        # 不裁切，直接识别
        result = try_models(cfg, models_to_try, image_path, prompt)
        if result is None:
            return "[错误] 所有模型均失败"
        return result


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("用法: python3 vision.py <图片路径> [提示词] [选项]")
        print("选项:")
        print("  --model <模型名>    指定模型")
        print("  --crop              强制裁切左右")
        print("  --no-crop           不裁切")
        print("示例:")
        print("  python3 vision.py screenshot.png")
        print('  python3 vision.py screenshot.png "描述这个页面"')
        sys.exit(1)

    image_path = sys.argv[1]
    prompt = None
    model = None
    force_crop = False
    no_crop = False

    args = sys.argv[2:]
    i = 0
    while i < len(args):
        if args[i] == "--model" and i + 1 < len(args):
            model = args[i + 1]
            i += 2
        elif args[i] == "--crop":
            force_crop = True
            i += 1
        elif args[i] == "--no-crop":
            no_crop = True
            i += 1
        else:
            prompt = args[i]
            i += 1

    if not os.path.exists(image_path):
        print(f"[错误] 文件不存在: {image_path}")
        sys.exit(1)

    result = analyze(image_path, prompt, model, force_crop, no_crop)
    print(result)
