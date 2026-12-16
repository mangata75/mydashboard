#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""通用截图取证脚本（Playwright）。

用途：为设计评审提供真实渲染截图。只证明「渲染成什么样 / 有没有崩」，不判断美观。

用法：
    python3 scripts/capture.py --url http://127.0.0.1:3000 --out ./evidence/round-1
    python3 scripts/capture.py --url http://127.0.0.1:3000 --out ./evidence/round-2 \
        --viewport 1440x900 --viewport 390x844 --wait-for "#app"

输出：
    <out>/<viewport>-full.png      整页截图
    <out>/<viewport>-viewport.png  首屏截图
    <out>/console-errors.json      页面 JS 异常与 console error
    <out>/meta.json                URL / 视口 / 时间戳 / 滚动宽度（溢出判定）

派生自 houxin0010/distinctive-ai-design 的 tests/e2e/capture.py（2026-10-10），
去掉了 fixture 专属断言（#start CTA 等），改为通用取证，并增加溢出检测与 console 采集。
"""
import argparse
import json
import time
from pathlib import Path

from playwright.sync_api import sync_playwright


def parse_viewport(value):
    try:
        width, height = value.lower().split("x")
        return int(width), int(height)
    except ValueError:
        raise argparse.ArgumentTypeError(f"视口格式应为 宽x高，例如 1280x800，收到: {value}")


def main():
    parser = argparse.ArgumentParser(description="通用截图取证（Playwright）")
    parser.add_argument("--url", required=True, help="目标地址，例如 http://127.0.0.1:3000")
    parser.add_argument("--out", required=True, type=Path, help="证据输出目录（不存在则创建）")
    parser.add_argument("--viewport", action="append", type=parse_viewport,
                        default=None, help="视口，可重复，例如 --viewport 1440x900")
    parser.add_argument("--wait-for", default=None, help="等待该 CSS 选择器出现后再截图")
    parser.add_argument("--wait-ms", type=int, default=300, help="截图前额外等待毫秒（默认 300）")
    parser.add_argument("--timeout", type=int, default=30000, help="页面加载超时毫秒（默认 30000）")
    parser.add_argument("--allow-console-errors", action="store_true",
                        help="存在 console error 时不视为失败（仍会记录）")
    args = parser.parse_args()

    viewports = args.viewport or [(1280, 800), (390, 844)]
    args.out.mkdir(parents=True, exist_ok=True)

    results, console_errors = [], []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        for width, height in viewports:
            page = browser.new_page(viewport={"width": width, "height": height}, device_scale_factor=1)
            errors = []
            page.on("pageerror", lambda error: errors.append(f"pageerror: {error}"))
            page.on("console", lambda msg: errors.append(f"console.{msg.type}: {msg.text}")
                    if msg.type == "error" else None)

            response = page.goto(args.url, wait_until="networkidle", timeout=args.timeout)
            if response is None or not response.ok:
                raise SystemExit(f"页面加载失败：{args.url} -> {response.status if response else 'no response'}")

            if args.wait_for:
                page.wait_for_selector(args.wait_for, timeout=args.timeout)

            page.evaluate("document.fonts.ready")
            if args.wait_ms:
                page.wait_for_timeout(args.wait_ms)

            overflow = page.evaluate(
                "() => ({scrollWidth: document.documentElement.scrollWidth, innerWidth: innerWidth})"
            )
            tag = f"{width}x{height}"
            page.screenshot(path=str(args.out / f"{tag}-viewport.png"), full_page=False)
            page.screenshot(path=str(args.out / f"{tag}-full.png"), full_page=True)

            horizontal_overflow = overflow["scrollWidth"] > overflow["innerWidth"] + 1
            results.append({
                "viewport": tag,
                "rendered": True,
                "horizontal_overflow": horizontal_overflow,
                "scroll_width": overflow["scrollWidth"],
                "inner_width": overflow["innerWidth"],
                "js_errors": errors,
            })
            if errors:
                console_errors.append({"viewport": tag, "errors": errors})
            page.close()
        browser.close()

    (args.out / "console-errors.json").write_text(
        json.dumps(console_errors, ensure_ascii=False, indent=2), encoding="utf-8")
    (args.out / "meta.json").write_text(
        json.dumps({
            "url": args.url,
            "captured_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
            "viewports": [f"{w}x{h}" for w, h in viewports],
            "wait_for": args.wait_for,
            "results": results,
            "note": "截图仅证明渲染态；交互/性能/无障碍未验证",
        }, ensure_ascii=False, indent=2), encoding="utf-8")

    overflows = [r["viewport"] for r in results if r["horizontal_overflow"]]
    print(f"已截图 {len(results)} 个视口 -> {args.out}")
    print(f"横向溢出: {overflows or '无'}")
    if console_errors:
        print(f"JS 错误: {len(console_errors)} 个视口有错误（见 console-errors.json）")
        if not args.allow_console_errors:
            raise SystemExit(1)
    print("注意：视觉评审未执行，功能与交互未验证。")


if __name__ == "__main__":
    main()
