#!/usr/bin/env python3
"""
Kimi K2.6 图文识别脚本
用法: python3 kimi-vision.py <图片路径> [提示词]
      python3 kimi-vision.py screenshot.png "描述这个页面"
      python3 kimi-vision.py screenshot.png  # 默认提示词: "详细描述这张图片的内容"
"""

import sys
import os
import json
import base64

# 从 openclaw.json 读取配置
CONFIG_PATH = os.path.expanduser("~/.openclaw/openclaw.json")

def load_config():
    with open(CONFIG_PATH) as f:
        config = json.load(f)
    provider = config["models"]["providers"]["arkcode"]
    return {
        "base_url": provider["baseUrl"].rstrip("/"),
        "api_key": provider["apiKey"],
        "model": "kimi-k2.6",
    }

def encode_image(image_path):
    with open(image_path, "rb") as f:
        return base64.b64encode(f.read()).decode("utf-8")

def analyze(image_path, prompt=None):
    if prompt is None:
        prompt = "详细描述这张图片的内容"

    cfg = load_config()
    
    # 判断图片类型
    ext = os.path.splitext(image_path)[1].lower()
    mime_map = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".gif": "image/gif",
        ".webp": "image/webp",
    }
    mime = mime_map.get(ext, "image/png")
    
    image_data = encode_image(image_path)
    data_url = f"data:{mime};base64,{image_data}"

    import urllib.request

    payload = {
        "model": cfg["model"],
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

    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            result = json.loads(resp.read().decode("utf-8"))
            content = result["choices"][0]["message"]["content"]
            return content
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="replace")
        return f"[错误] HTTP {e.code}: {body}"
    except Exception as e:
        return f"[错误] {e}"


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("用法: python3 kimi-vision.py <图片路径> [提示词]")
        sys.exit(1)

    image_path = sys.argv[1]
    prompt = sys.argv[2] if len(sys.argv) > 2 else None

    if not os.path.exists(image_path):
        print(f"[错误] 文件不存在: {image_path}")
        sys.exit(1)

    result = analyze(image_path, prompt)
    print(result)
