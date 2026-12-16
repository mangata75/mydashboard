#!/usr/bin/env python3
"""GitHub Trending 候选池分类工具（2026-10-14 v2：同步推荐引擎 v2 排序）

功能:
  1. 输入 format.py 输出的排序结果（已含动量排序 + Top5 标记），保证与推送一致
  2. 剩余候选按用途分类（19 类词表）
  3. 生成 md 全览文件 + 分类柱状图 PNG（Pillow，中文）

用法:
  github-trend-candidates.py <sorted.json> <out.md> [out.png]

依赖: Pillow（图表）；无 Pillow/字体时自动跳过图表（仅 md）
"""
import json
import os
import sys
from collections import OrderedDict

# ---------- 从 format.py 复用的筛选逻辑 ----------
EXCLUDE = [
    'freecodecamp', 'awesome-', 'awesome ', 'public-apis', 'build-your-own-x',
    'system-design-primer', 'coding-interview', 'developer-roadmap', 'every-programmer',
    'cs-notes', 'javaguide', 'interview', 'project-based-learning',
    'free-programming-books', 'openclaw',
]
EXCLUDE_REPOS = ['openclaw', 'hemers']  # 用户点名排除的大项目（与 format.py 同步）
AI_KEYWORDS = ['ai', 'llm', 'agent', 'gpt', 'model', 'machine learning', 'neural',
    'large language', 'diffusion', 'embedding', 'rag', 'mcp', 'copilot', 'claude',
    'openai', 'anthropic', 'mistral', 'transformer', 'fine-tune', 'inference',
    'prompt', 'vector', 'stable diffusion', 'midjourney', 'ollama', 'lmstudio',
    'vllm', 'langchain', 'llamaindex', 'autogen', 'crewai', 'dify', 'skills',
    'skill', 'agent skill', 'claude code', 'codex', 'harness']
PLUGIN_KEYWORDS = ['plugin', 'extension', 'addon', 'vscode', 'cursor', 'copilot', 'ide',
    'chrome', 'browser', 'tool', 'cli', 'app', 'client', 'ui', 'gui', 'dashboard',
    'panel', 'assistant', 'chatbot', 'bot']

PURPOSE_TERMS = [
    (('app development', 'development platform', 'build ai apps', 'no-code', 'low-code'), 'LLM 应用开发平台'),
    (('llm', 'inference', 'ollama', 'vllm', 'llama', 'gemma', 'mistral', 'deepseek', 'quantiz'), '本地大模型推理/运行工具'),
    (('convert', 'conversion', 'transform', 'parse', 'extract', 'transpil'), '文档/格式转换工具'),
    (('monitor', 'observ', 'metric', 'logging', 'trace', 'alert'), '监控/可观测/告警平台'),
    (('agent', 'workflow', 'orchestr', 'automat', 'pipeline'), 'AI Agent 编排/工作流自动化'),
    (('rag', 'retrieval', 'knowledge', 'vector'), 'RAG 知识库/向量检索'),
    (('generate', 'creation', 'synthes', 'image', 'video', 'audio', 'music', 'stable diffusion'), '内容生成（文/图/音/视频）'),
    (('framework', 'sdk', 'library', 'toolkit', 'engine', 'platform'), '开发框架/工具库（供开发者二次开发）'),
    (('plugin', 'extension', 'vscode', 'cursor', 'copilot', 'ide', 'addon'), '编辑器/IDE 插件或扩展'),
    (('chrome', 'browser', 'webextension', 'web extension'), '浏览器扩展'),
    (('ui', 'dashboard', 'gui', 'frontend', 'react', 'vue', 'web app', 'visual'), '可视化界面/Web 应用'),
    (('database', 'search', 'index', 'storage', 'sql', 'vector'), '数据/向量存储与检索'),
    (('api', 'server', 'backend', 'service', 'deploy', 'gateway'), '后端服务/API/部署'),
    (('cli', 'terminal', 'command', 'tui', 'shell'), '命令行工具'),
    (('test', 'testing', 'qa', 'mock', 'benchmark'), '测试/质量保障工具'),
    (('translate', 'language', 'nlp', 'text', 'sentence'), '自然语言处理/翻译'),
    (('rss', 'feed', 'crawler', 'scrape', 'news', 'aggregat'), '信息聚合/抓取/新闻'),
    (('game', 'gaming', 'sandbox'), '游戏/交互'),
    (('secure', 'auth', 'privacy', 'encrypt', 'security'), '安全/认证/隐私'),
    (('devops', 'docker', 'kubernetes', 'cloud', 'ci', 'cd'), 'DevOps/容器/云'),
]
EMOJI = {
    'LLM 应用开发平台': '🛠️', '本地大模型推理/运行工具': '🧠', '文档/格式转换工具': '📄',
    '监控/可观测/告警平台': '📊', 'AI Agent 编排/工作流自动化': '🤖', 'RAG 知识库/向量检索': '📚',
    '内容生成（文/图/音/视频）': '🎨', '开发框架/工具库（供开发者二次开发）': '🧩',
    '编辑器/IDE 插件或扩展': '🔌', '浏览器扩展': '🌐', '可视化界面/Web 应用': '🖥️',
    '数据/向量存储与检索': '🗄️', '后端服务/API/部署': '☁️', '命令行工具': '💻',
    '测试/质量保障工具': '🧪', '自然语言处理/翻译': '💬', '信息聚合/抓取/新闻': '📰',
    '游戏/交互': '🎮', '安全/认证/隐私': '🔐', 'DevOps/容器/云': '⚙️',
    'AI/大模型相关项目': '🤖', '学习/资源类': '📖', '其他': '📦',
}
LEARNING_TERMS = ['awesome', 'roadmap', 'tutorial', 'learn', 'course', 'guide', 'primer', 'book', 'interview', 'cheat']


def ai_score(item):
    name = item['full_name'].lower()
    desc = (item.get('description') or '').lower()
    topics = ' '.join(item.get('topics', []) or []).lower()
    text = f"{name} {desc} {topics}"
    score = 0
    for kw in AI_KEYWORDS:
        if kw in text:
            score += 3 if kw in name else 1
    for kw in PLUGIN_KEYWORDS:
        if kw in text:
            score += 6 if kw in name else 2
    score += min(item.get('stargazers_count', 0) // 1000, 8)
    return score


def classify(item):
    name = item.get('full_name', '')
    desc = item.get('description') or ''
    topics = item.get('topics', []) or []
    nd = (name + desc + ' '.join(topics)).lower()
    for kws, purpose in PURPOSE_TERMS:
        if any(k in nd for k in kws):
            return purpose
    if any(k in nd for k in LEARNING_TERMS):
        return '学习/资源类'
    if any(k in nd for k in ['ai', 'llm', 'gpt', 'model', 'neural', 'deep', 'diffusion', 'inference']):
        return 'AI/大模型相关项目'
    return '其他'


def short_desc(item, n=80):
    d = (item.get('description') or '').strip()
    return d[:n] + ('…' if len(d) > n else '')


def build_md(sorted_items, date_str):
    """返回 (md_content, top5, groups)
    sorted_items: format.py 输出的排序结果（含 is_top5 标记），顺序即最终排序
    """
    top5 = [x for x in sorted_items if x.get('is_top5')]
    top5_names = {x['full_name'] for x in top5}
    rest = [x for x in sorted_items if x['full_name'] not in top5_names]

    groups = OrderedDict()
    for r in rest:
        cat = classify(r)
        groups.setdefault(cat, []).append(r)

    lines = []
    lines.append(f'# 🔥 GitHub Trending 候选项目全览（{date_str}）\n')
    lines.append('> 数据来源: GitHub API + GitHub Trending 页面（动量排序: 最近新增star 优先）\n')
    lines.append(f'> 今日定时推送已取 **Top 5**；本文件为候选池 {len(sorted_items)} 个中剩余 **{len(rest)} 个**（按用途分类）\n')
    lines.append('---\n')
    lines.append('## 🏆 今日 Top 5（已推送）\n')
    for i, r in enumerate(top5, 1):
        lines.append(f"{i}. [{r['full_name']}]({r['html_url']}) ⭐{r['stargazers_count']:,} - {short_desc(r, 60)}")
    lines.append('')
    lines.append('---\n')
    lines.append(f'## 📂 候选池分类（{len(rest)} 个）\n')
    for cat, items_in_cat in sorted(groups.items(), key=lambda kv: -len(kv[1])):
        emoji = EMOJI.get(cat, '📦')
        lines.append(f'### {emoji} {cat}（{len(items_in_cat)}）\n')
        for r in sorted(items_in_cat, key=lambda x: -x.get('stargazers_count', 0)):
            lines.append(f"- [{r['full_name']}]({r['html_url']}) ⭐{r['stargazers_count']:,} | {r.get('language') or '多种'} | {short_desc(r, 70)}")
        lines.append('')
    lines.append('---\n')
    lines.append(f'> 由 github-trend-candidates 分类工具生成（推荐引擎 v2）| {date_str}')
    return '\n'.join(lines), top5, groups


def draw_chart(groups, date_str, out_png):
    """Pillow 柱状图；失败返回 False（不阻塞 md）"""
    try:
        from PIL import Image, ImageDraw, ImageFont
    except ImportError:
        return False

    candidates = [
        '/usr/share/fonts/truetype/droid/DroidSansFallbackFull.ttf',
        '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
    ]
    font_path = next((p for p in candidates if os.path.exists(p)), None)
    if not font_path:
        return False
    try:
        title_font = ImageFont.truetype(font_path, 38)
        cat_font = ImageFont.truetype(font_path, 26)
        num_font = ImageFont.truetype(font_path, 24)
    except Exception:
        return False

    rows = sorted(groups.items(), key=lambda kv: -len(kv[1]))
    max_count = max((len(v) for v in groups.values()), default=1)
    pad = 60
    title_h = 110
    row_h = 64
    W = 1150
    H = pad * 2 + title_h + row_h * len(rows) + 30

    img = Image.new('RGB', (W, H), '#ffffff')
    d = ImageDraw.Draw(img)
    d.text((pad, 34), f'GitHub Trending 候选池分类（{date_str}）', font=title_font, fill='#222222')
    d.text((pad, 82), f'共 {sum(len(v) for v in groups.values())} 个项目 | 按用途分类', font=num_font, fill='#888888')

    bar_x0 = 340
    bar_max_w = W - bar_x0 - pad - 90
    colors = ['#4C72B0', '#DD8452', '#55A868', '#C44E52', '#8172B2', '#937860',
              '#DA8BC3', '#8C8C8C', '#CCB974', '#64B5CD', '#F4B942', '#7E6C5C',
              '#B5BDA8', '#E0A3AD', '#9AC8E2', '#6E8B74', '#C9A227', '#5D8AA8']
    for i, (cat, its) in enumerate(rows):
        y = pad + title_h + i * row_h
        d.text((pad, y + 2), f'{cat}', font=cat_font, fill='#333333')
        w = max(8, int(len(its) / max_count * bar_max_w))
        d.rectangle([bar_x0, y + 8, bar_x0 + w, y + 44], fill=colors[i % len(colors)])
        d.text((bar_x0 + w + 14, y + 6), f'{len(its)}', font=num_font, fill='#222222')

    try:
        img.save(out_png)
        return True
    except Exception:
        return False


def main():
    if len(sys.argv) < 3:
        print("用法: github-trend-candidates.py <sorted.json> <out.md> [out.png]")
        sys.exit(1)
    sorted_file, out_md = sys.argv[1], sys.argv[2]
    out_png = sys.argv[3] if len(sys.argv) >= 4 else None

    with open(sorted_file) as f:
        data = json.load(f)
    # 兼容两种格式：{items: [...]} 或 [...]（format.py 输出的是列表）
    if isinstance(data, dict):
        data = data.get('items', [])
    if not data:
        print("暂无数据")
        sys.exit(0)

    # date 从 md 名推断或默认今天
    import datetime
    date_str = datetime.date.today().isoformat()

    md, top5, groups = build_md(data, date_str)
    with open(out_md, 'w') as f:
        f.write(md)
    print(f"✅ md: {out_md} ({len(data)} 项目, top5+{len([x for g in groups.values() for x in g])} 候选, {len(groups)} 类)")

    if out_png:
        ok = draw_chart(groups, date_str, out_png)
        print(f"{'✅' if ok else '⚠️ 跳过'} 图表: {out_png}")


if __name__ == '__main__':
    main()
