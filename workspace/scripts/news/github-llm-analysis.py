#!/usr/bin/env python3
"""GitHub Trending LLM 4件套生成器（2026-10-13 新增）

用法:
    github-llm-analysis.py <items.json> [--timeout 15] [--workers 5]

输入: GitHub API items JSON（含 full_name/description/topics/language/stargazers_count）
输出: stdout 打印 JSON 映射: {"owner/repo": {"tech_value":..., "audience":..., "study_advice":..., "business_value":...}}

设计原则:
  - 从 openclaw.json 统一读 arkcode provider（apiKey/baseUrl），不硬编码
  - 主模型 deepseek-v4-flash（实测单次 3.2-4.1s，并发 5 路约 4-5s 完成 5 项目）
  - 单请求超时 15s（实测最大 4.1s × 3.6 倍余量，防网络抖动）
  - 失败项静默跳过（format.py 回退到规则 4 件套，零空推送）
  - 无配置/无 key 时输出空 JSON（降级纯规则模式，不阻断任务）
"""
import json
import sys
import os
import time
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed

import requests

CONFIG_PATH = os.path.expanduser("~/.openclaw/openclaw.json")
MODEL = "deepseek-v4-flash"
FIELDS = ["tech_value", "audience", "study_advice", "business_value"]


def load_config():
    """从 openclaw.json 读 arkcode provider 配置（脱敏，不打印 key）"""
    try:
        with open(CONFIG_PATH) as f:
            cfg = json.load(f)
        p = cfg.get("models", {}).get("providers", {}).get("arkcode", {})
        return p.get("baseUrl"), p.get("apiKey")
    except Exception:
        return None, None


def build_prompt(repo):
    name = repo.get("full_name", "")
    desc = (repo.get("description") or "")[:200]
    topics = ", ".join((repo.get("topics") or [])[:6])
    lang = repo.get("language") or "多种"
    stars = repo.get("stargazers_count", 0)
    return f"""请针对下面的开源项目，生成「延伸分析」4 件套（每项 1-2 句，中文，具体有洞察，结合项目实际情况，避免空泛套话）：

项目: {name}
描述: {desc}
标签: {topics}
语言: {lang}
星标: {stars:,}

以 JSON 输出（不要多余内容）：
{{"tech_value": "技术价值", "audience": "适用人群", "study_advice": "学习建议", "business_value": "商业潜力"}}"""


def call_one(repo, base_url, api_key, timeout):
    """调用 LLM 生成单个项目的 4 件套；失败返回 None"""
    try:
        url = f"{base_url}/chat/completions"
        headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        }
        payload = {
            "model": MODEL,
            "messages": [
                {"role": "system", "content": "你是专业的开源项目分析师，输出精准、有洞察的中文分析。"},
                {"role": "user", "content": build_prompt(repo)},
            ],
            "temperature": 0.7,
            "max_tokens": 600,
            "response_format": {"type": "json_object"},
        }
        r = requests.post(url, headers=headers, json=payload, timeout=timeout)
        if r.status_code != 200:
            return None
        content = r.json()["choices"][0]["message"]["content"]
        # 容忍 markdown 代码块包裹
        content = content.strip()
        if content.startswith("```"):
            content = content.split("\n", 1)[1].rsplit("```", 1)[0].strip()
        data = json.loads(content)
        if not all(k in data for k in FIELDS):
            return None
        return {k: str(data[k]).strip() for k in FIELDS}
    except Exception:
        return None


def main():
    ap = argparse.ArgumentParser(description="GitHub Trending LLM 4件套生成器")
    ap.add_argument("items_file", help="GitHub API items JSON 文件")
    ap.add_argument("--timeout", type=int, default=20, help="单请求超时秒数（实测 3-4s，默认 15 防抖）")
    ap.add_argument("--workers", type=int, default=5, help="并发数（默认 5）")
    args = ap.parse_args()

    try:
        with open(args.items_file) as f:
            data = json.load(f)
    except Exception:
        print("{}", ensure_ascii=False)
        return
    items = data.get("items", []) if isinstance(data, dict) else data
    if not items:
        print("{}", ensure_ascii=False)
        return

    base_url, api_key = load_config()
    if not base_url or not api_key:
        # 无配置 → 降级纯规则模式
        print("{}", ensure_ascii=False)
        return

    result = {}
    t0 = time.time()
    with ThreadPoolExecutor(max_workers=args.workers) as ex:
        futures = {
            ex.submit(call_one, repo, base_url, api_key, args.timeout): repo.get("full_name", "")
            for repo in items
        }
        for fut in as_completed(futures):
            name = futures[fut]
            r = fut.result()
            if r:
                result[name] = r

    print(json.dumps(result, ensure_ascii=False))
    print(f"# llm-analysis: {len(result)}/{len(items)} 成功, 耗时 {time.time()-t0:.1f}s", file=sys.stderr)


if __name__ == "__main__":
    main()
