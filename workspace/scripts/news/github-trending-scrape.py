#!/usr/bin/env python3
"""GitHub Trending 页面解析器（2026-10-14 新增，推荐引擎 v2 数据源A）

抓取 github.com/trending?since=weekly 各语言页 HTML，解析卡片字段：
  - full_name (owner/repo)
  - description
  - language
  - stars 总数
  - stars_gained（本周新增 star，GitHub 官方算好的增量信号）

用法:
  github-trending-scrape.py <out.json> <html_file> [html_file...]

输出:
  {"owner/repo": {"stars": N, "stars_gained": N, "description": "...", "language": "..."}, ...}
  多页命中同一 repo 时 stars_gained 取最大（All 页与语言页可能重复）

失败容忍: 单个 HTML 文件解析失败仅警告跳过，不阻断
"""
import json
import re
import sys

PERIOD_MULTIPLIER = {
    'today': 1.0,
    'this week': 7.0,
    'this month': 30.0,
}


def parse_page(html_text):
    """解析单页 trending HTML，返回 {full_name: item}"""
    items = {}
    arts = re.findall(r'<article class="Box-row">.*?</article>', html_text, re.S)
    for art in arts:
        # repo 名: <h2...><a href="/owner/repo">
        m = re.search(r'<h2[^>]*>\s*<a[^>]*href="/([^/"]+/[^/"]+)"', art)
        if not m:
            continue
        full_name = m.group(1)

        # 描述: <p class="col-9 color-fg-muted...">...</p>
        desc = ''
        m = re.search(r'<p[^>]*class="[^"]*col-9[^"]*"[^>]*>(.*?)</p>', art, re.S)
        if m:
            desc = re.sub(r'<[^>]+>', '', m.group(1)).strip()

        # 语言: <span itemprop="programmingLanguage">X</span>
        lang = ''
        m = re.search(r'itemprop="programmingLanguage">([^<]+)<', art)
        if m:
            lang = m.group(1).strip()

        # star 总数: stargazers 链接内 </svg> 35,826</a>
        stars = 0
        m = re.search(r'<a[^>]*href="/[^"]+/stargazers"[^>]*>.*?</svg>\s*([\d,]+)\s*</a>', art, re.S)
        if m:
            stars = int(m.group(1).replace(',', ''))

        # stars_gained: "28,663 stars this week" / "X stars today"
        gained = 0
        period = None
        m = re.search(r'([\d,]+)\s+stars\s+(this week|today|this month)', art)
        if m:
            gained = int(m.group(1).replace(',', ''))
            period = m.group(2)

        if full_name:
            items[full_name] = {
                'stars': stars,
                'stars_gained': gained,
                'period': period,
                'description': desc,
                'language': lang,
            }
    return items


def main():
    if len(sys.argv) < 3:
        print("用法: github-trending-scrape.py <out.json> <html_file> [html_file...]")
        sys.exit(1)
    out_file = sys.argv[1]
    html_files = sys.argv[2:]

    merged = {}
    page_count = 0
    for f in html_files:
        try:
            with open(f, encoding='utf-8', errors='ignore') as fh:
                items = parse_page(fh.read())
        except Exception as e:
            print(f"⚠️ 解析失败(跳过): {f} → {e}", file=sys.stderr)
            continue
        page_count += 1
        for name, item in items.items():
            if name not in merged or item['stars_gained'] > merged[name]['stars_gained']:
                merged[name] = item

    with open(out_file, 'w', encoding='utf-8') as f:
        json.dump(merged, f, ensure_ascii=False, indent=1)
    print(f"✅ trending 解析完成: {page_count} 页 → {len(merged)} 个 repo → {out_file}")


if __name__ == '__main__':
    main()
