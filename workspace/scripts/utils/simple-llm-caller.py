#!/usr/bin/env python3
"""
简单 LLM 调用脚本 - 调用腾讯云 Kimi-K2.5 模型

用法:
    python simple-llm-caller.py "你的问题"
    python simple-llm-caller.py "你的问题" --model kimi-k2.5
    python simple-llm-caller.py "你的问题" --model glm-5 --stream
    cat prompt.txt | python simple-llm-caller.py --stdin
"""

import argparse
import json
import sys
import os
from pathlib import Path
from typing import Optional, Generator

try:
    import requests
except ImportError:
    print("请安装 requests: pip install requests")
    sys.exit(1)


# ============== 配置 ==============

CONFIG_PATH = Path.home() / ".openclaw" / "openclaw.json"

DEFAULT_CONFIG = {
    "base_url": "https://api.lkeap.cloud.tencent.com/coding/v3",
    "default_model": "kimi-k2.5",
    "timeout": 60,
}

AVAILABLE_MODELS = [
    {"id": "kimi-k2.5", "name": "Kimi-K2.5", "input": ["text", "image"]},
    {"id": "glm-5", "name": "GLM-5", "input": ["text"]},
    {"id": "hunyuan-2.0-instruct", "name": "HunYuan 2.0 Instruct", "input": ["text"]},
    {"id": "hunyuan-2.0-thinking", "name": "HunYuan 2.0 Think", "input": ["text"]},
    {"id": "minimax-m2.5", "name": "MiniMax-M2.5", "input": ["text"]},
    {"id": "tc-code-latest", "name": "自动选择", "input": ["text", "image"]},
]


def load_config() -> dict:
    """加载 OpenClaw 配置文件"""
    if not CONFIG_PATH.exists():
        print(f"配置文件不存在: {CONFIG_PATH}")
        sys.exit(1)

    with open(CONFIG_PATH, "r", encoding="utf-8") as f:
        config = json.load(f)

    # 提取 tencentcodingplan 配置
    providers = config.get("models", {}).get("providers", {})
    tencent = providers.get("tencentcodingplan", {})

    return {
        "base_url": tencent.get("baseUrl", DEFAULT_CONFIG["base_url"]),
        "api_key": tencent.get("apiKey", ""),
        "default_model": config.get("agents", {}).get("defaults", {}).get("model", "kimi-k2.5").split("/")[-1],
    }


def call_llm(
    prompt: str,
    model: str = "kimi-k2.5",
    system_prompt: Optional[str] = None,
    stream: bool = False,
    temperature: float = 0.7,
    max_tokens: int = 4096,
) -> str | Generator[str, None, None]:
    """
    调用腾讯云 LLM API
    
    Args:
        prompt: 用户输入
        model: 模型 ID
        system_prompt: 系统提示词
        stream: 是否流式输出
        temperature: 温度参数
        max_tokens: 最大 token 数
    
    Returns:
        模型响应文本或流式生成器
    """
    config = load_config()
    
    if not config["api_key"]:
        print("错误: API Key 未配置")
        sys.exit(1)

    url = f"{config['base_url']}/chat/completions"
    
    headers = {
        "Authorization": f"Bearer {config['api_key']}",
        "Content-Type": "application/json",
    }

    messages = []
    if system_prompt:
        messages.append({"role": "system", "content": system_prompt})
    messages.append({"role": "user", "content": prompt})

    payload = {
        "model": model,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
        "stream": stream,
    }

    try:
        response = requests.post(
            url,
            headers=headers,
            json=payload,
            timeout=DEFAULT_CONFIG["timeout"],
            stream=stream,
        )
        response.raise_for_status()

        if stream:
            return _stream_response(response)
        else:
            data = response.json()
            return data["choices"][0]["message"]["content"]

    except requests.exceptions.Timeout:
        print(f"错误: 请求超时 ({DEFAULT_CONFIG['timeout']}s)")
        sys.exit(1)
    except requests.exceptions.RequestException as e:
        print(f"请求错误: {e}")
        sys.exit(1)
    except (KeyError, IndexError) as e:
        print(f"响应解析错误: {e}")
        print(f"响应内容: {response.text}")
        sys.exit(1)


def _stream_response(response) -> Generator[str, None, None]:
    """处理流式响应"""
    for line in response.iter_lines():
        if not line:
            continue
        line = line.decode("utf-8")
        if line.startswith("data: "):
            data_str = line[6:]
            if data_str == "[DONE]":
                break
            try:
                data = json.loads(data_str)
                if "choices" in data and len(data["choices"]) > 0:
                    delta = data["choices"][0].get("delta", {})
                    content = delta.get("content", "")
                    if content:
                        yield content
            except json.JSONDecodeError:
                continue


def list_models():
    """列出可用模型"""
    print("可用模型:")
    print("-" * 50)
    for model in AVAILABLE_MODELS:
        input_types = ", ".join(model["input"])
        print(f"  {model['id']:25} {model['name']:25} ({input_types})")


def main():
    parser = argparse.ArgumentParser(
        description="调用腾讯云 LLM API (Kimi-K2.5 等)",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
示例:
  %(prog)s "你好"
  %(prog)s "解释量子计算" --model glm-5
  %(prog)s "写一首诗" --stream
  %(prog)s "分析这张图" --image /path/to/image.png
  echo "你好" | %(prog)s --stdin
  %(prog)s --list-models
        """,
    )

    parser.add_argument("prompt", nargs="?", help="用户输入提示词")
    parser.add_argument("--stdin", action="store_true", help="从标准输入读取提示词")
    parser.add_argument("--model", "-m", default="kimi-k2.5", help="模型 ID (默认: kimi-k2.5)")
    parser.add_argument("--system", "-s", help="系统提示词")
    parser.add_argument("--stream", action="store_true", help="流式输出")
    parser.add_argument("--temperature", "-t", type=float, default=0.7, help="温度参数 (默认: 0.7)")
    parser.add_argument("--max-tokens", type=int, default=4096, help="最大 token 数 (默认: 4096)")
    parser.add_argument("--list-models", "-l", action="store_true", help="列出可用模型")
    parser.add_argument("--image", "-i", help="图片路径（用于多模态模型）")
    parser.add_argument("--json", "-j", action="store_true", help="输出 JSON 格式")

    args = parser.parse_args()

    # 列出模型
    if args.list_models:
        list_models()
        return

    # 获取提示词
    prompt = ""
    if args.stdin:
        prompt = sys.stdin.read().strip()
    elif args.prompt:
        prompt = args.prompt

    if not prompt:
        parser.print_help()
        print("\n错误: 请提供提示词")
        sys.exit(1)

    # 处理图片
    if args.image:
        # TODO: 支持图片输入（需要 base64 编码）
        print("图片输入功能开发中...")
        sys.exit(1)

    # 调用 API
    if args.stream:
        for chunk in call_llm(
            prompt,
            model=args.model,
            system_prompt=args.system,
            stream=True,
            temperature=args.temperature,
            max_tokens=args.max_tokens,
        ):
            print(chunk, end="", flush=True)
        print()  # 换行
    else:
        response = call_llm(
            prompt,
            model=args.model,
            system_prompt=args.system,
            stream=False,
            temperature=args.temperature,
            max_tokens=args.max_tokens,
        )

        if args.json:
            print(json.dumps({
                "model": args.model,
                "prompt": prompt,
                "response": response,
            }, ensure_ascii=False, indent=2))
        else:
            print(response)


if __name__ == "__main__":
    main()
