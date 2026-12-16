#!/usr/bin/env python3
"""GitHub Trending 格式化脚本 — 生成详细中文介绍（老模板格式）

2026-10-13 全量替换为老模板格式：
  ## 🔥 GitHub 热门项目 (YYYY年M月D日)
  ### N. [owner/repo](url)
  - 简介：xxx
  - ⭐ Stars：xxx
  - 使用场景：
    - xxx
  - 延伸分析：
    - **技术价值**：xxx
    - **适用人群**：xxx
    - **学习建议**：xxx
    - **商业潜力**：xxx
"""
import json, sys, re, os
from datetime import datetime, timezone, timedelta

# ========== 推荐引擎 v2（2026-10-14） ==========
# 排序: 动量(主键, 最近新增star) → AI方向分(副键) → 排除大项目/学习清单/近3天已推送
# 动量来源（数据源实证结论）:
#   A. trending 页面 starsGained（官方算好的增量, 抓取可选, 失败自动降级）
#   B. Search API 候选池: 平均日增估算 = stars / max(1, 创建天数)（零历史依赖）
# 实证: stargazers API 403/401、GH Archive 停推 star 事件 → 精确增量源已不可用
EXCLUDE_REPOS = ['openclaw', 'hemers']  # 用户点名排除的大项目（可增删）

# 账本: 近 N 天已推送 repo 名单（去重, 防止连推）
PUSHED_DAYS = 3


def parse_date(s):
    """解析 GitHub ISO 日期, 失败返回 None"""
    try:
        return datetime.fromisoformat(s.replace('Z', '+00:00'))
    except Exception:
        return None


def load_pushed(pushed_file, today):
    """读账本, 返回近 PUSHED_DAYS 天已推送 repo 名集合"""
    pushed = set()
    if not pushed_file or not os.path.exists(pushed_file):
        return pushed
    try:
        with open(pushed_file) as f:
            ledger = json.load(f)
        cutoff = today - timedelta(days=PUSHED_DAYS)
        for d, names in ledger.items():
            try:
                d_parsed = datetime.strptime(d, '%Y-%m-%d').replace(tzinfo=timezone.utc)
            except Exception:
                continue
            if d_parsed >= cutoff:
                pushed.update(names)
    except Exception:
        pass
    return pushed


def momentum_of(item, trending):
    """计算动量（日均新增 star）:
    命中 trending → starsGained / min(周期天数, 创建天数)
        （repo 只存在 N 天, 周期内增量就是 N 天涨的, 不能被整周稀释）
    未命中 → 平均日增估算 stars / 创建天数（零历史依赖）
    """
    full_name = item.get('full_name', '')
    if full_name in trending:
        t = trending[full_name]
        gained = t.get('stars_gained', 0)
        period = t.get('period', 'this week')
        period_days = {'today': 1, 'this week': 7, 'this month': 30}.get(period, 7)
        if gained > 0:
            created = parse_date(item.get('created_at', ''))
            if created:
                created_days = max(1, (datetime.now(timezone.utc) - created).days)
                return gained / min(period_days, created_days)
            return gained / period_days
    stars = item.get('stargazers_count', 0)
    created = parse_date(item.get('created_at', ''))
    if created:
        days = max(1, (datetime.now(timezone.utc) - created).days)
        return stars / days
    return stars


def main():
    if len(sys.argv) < 3:
        print("用法: github-trending-format.py <json_file> <date> [llm_json] [trending_json] [pushed_json] [sorted_out_json]")
        sys.exit(1)

    with open(sys.argv[1]) as f:
        data = json.load(f)

    date_str = sys.argv[2]
    # 可选第3参数：LLM 4件套结果文件（{owner/repo: {tech_value,audience,study_advice,business_value}}）
    # 若某项目缺失 → 回退到规则 4 件套（analyze_project）
    llm_4pcs = {}
    if len(sys.argv) >= 4:
        try:
            with open(sys.argv[3]) as f:
                llm_4pcs = json.load(f)
        except Exception:
            llm_4pcs = {}
    # 可选第4参数: trending 数据（{full_name: {stars_gained, period, ...}}）
    trending = {}
    if len(sys.argv) >= 5 and os.path.exists(sys.argv[4]):
        try:
            with open(sys.argv[4]) as f:
                trending = json.load(f)
        except Exception:
            trending = {}
    # 可选第5参数: 已推送账本路径（用于去重）
    pushed_file = sys.argv[5] if len(sys.argv) >= 6 else None
    # 可选第6参数: 排序结果输出（供 candidates.py 复用, 保证 Top5 一致）
    sorted_out = sys.argv[6] if len(sys.argv) >= 7 else None
    # 兼容两种格式：{items: [...]} 或 [...]
    if isinstance(data, list):
        items = data
    else:
        items = data.get('items', [])
    if not items:
        print("暂无数据")
        sys.exit(0)

    exclude = [
        'freecodecamp', 'awesome-', 'awesome ', 'public-apis', 'build-your-own-x',
        'system-design-primer', 'coding-interview', 'developer-roadmap', 'every-programmer',
        'cs-notes', 'javaguide', 'interview', 'project-based-learning',
        'free-programming-books', 'openclaw',
    ]

    # AI 相关关键词
    ai_keywords = [
        'ai', 'llm', 'agent', 'gpt', 'model', 'machine learning', 'neural',
        'large language', 'diffusion', 'embedding', 'rag', 'mcp', 'copilot',
        'claude', 'openai', 'anthropic', 'mistral', 'transformer', 'fine-tune',
        'inference', 'prompt', 'vector', 'stable diffusion', 'midjourney',
        'ollama', 'lmstudio', 'vllm', 'langchain', 'llamaindex', 'autogen',
        'crewai', 'dify', 'skills', 'skill', 'agent skill', 'claude code',
        'codex', 'harness',
    ]

    # 插件/工具类关键词 —— 权重更高
    plugin_keywords = [
        'plugin', 'extension', 'addon', 'vscode', 'cursor', 'copilot', 'ide',
        'chrome', 'browser', 'tool', 'cli', 'app', 'client', 'ui', 'gui',
        'dashboard', 'panel', 'assistant', 'chatbot', 'bot',
    ]

    def ai_score(item):
        """计算项目的 AI 相关度分数，插件/工具类额外加分"""
        name = item['full_name'].lower()
        desc = (item.get('description') or '').lower()
        topics = ' '.join(item.get('topics', []) or []).lower()
        text = f"{name} {desc} {topics}"

        score = 0
        # AI 基础分
        for kw in ai_keywords:
            if kw in text:
                score += 3 if kw in name else 1

        # 插件/工具额外加分（权重翻倍）
        for kw in plugin_keywords:
            if kw in text:
                score += 6 if kw in name else 2

        # 星标加分
        stars = item.get('stargazers_count', 0)
        score += min(stars // 1000, 8)
        return score

    # 过滤排除项，然后按 AI 相关度打分
    filtered = []
    for item in items:
        item_name = item['full_name'].lower()
        item_desc = (item.get('description') or '').lower()
        # 学习清单/聚合类排除
        if any(kw in item_name or kw in item_desc for kw in exclude):
            continue
        # 用户点名排除的大项目（openclaw / hemers ...）
        if any(k in item_name for k in EXCLUDE_REPOS):
            continue
        filtered.append(item)

    if not filtered:
        print("暂无数据")
        sys.exit(0)

    # ========== 推荐引擎 v2 排序 ==========
    # 主键: 动量（最近新增star, 日均）; 副键: AI 方向分
    # 近 PUSHED_DAYS 天已推送的 repo 排到队尾（去重, 保证每日新面孔）
    today = datetime.now(timezone.utc)
    pushed = load_pushed(pushed_file, today)

    ranked = []
    for item in filtered:
        m = momentum_of(item, trending)
        s = ai_score(item)
        ranked.append({
            'item': item,
            'momentum': m,
            'ai_score': s,
            'pushed': item['full_name'] in pushed,
        })
    # 排序: 未推送优先 → 动量降序 → AI 分降序
    ranked.sort(key=lambda r: (r['pushed'], -r['momentum'], -r['ai_score']))
    top = [r['item'] for r in ranked[:5]]

    # 输出排序结果供 candidates.py 复用（保证 Top5 与 md 一致）
    if sorted_out:
        try:
            with open(sorted_out, 'w') as f:
                json.dump([{
                    'full_name': r['item']['full_name'],
                    'html_url': r['item'].get('html_url', ''),
                    'description': r['item'].get('description') or '',
                    'stargazers_count': r['item'].get('stargazers_count', 0),
                    'language': r['item'].get('language'),
                    'created_at': r['item'].get('created_at', ''),
                    'topics': r['item'].get('topics', []) or [],
                    'momentum': round(r['momentum'], 2),
                    'ai_score': r['ai_score'],
                    'is_top5': r['item'] in top,
                } for r in ranked], f, ensure_ascii=False, indent=1)
        except Exception:
            pass

    # ========== 老模板格式输出 ==========
    output = f"## 🔥 GitHub 热门项目 ({date_str})\n"

    for i, repo in enumerate(top, start=1):
        name = repo['full_name']
        url = repo['html_url']
        raw_desc = repo.get('description') or ''
        stars = repo['stargazers_count']
        lang = repo.get('language') or '多种'
        topics = repo.get('topics', []) or []
        owner = repo['owner']['login'] if repo.get('owner') else ''
        created = repo.get('created_at', '')[:10]
        pushed = repo.get('pushed_at', '')[:10]

        info = analyze_project(name, raw_desc, lang, topics, owner, created)

        # LLM 4件套优先，缺失回退规则 4件套
        llm_item = llm_4pcs.get(name, {})
        tech_value = llm_item.get("tech_value") or info['tech_value']
        audience = llm_item.get("audience") or info['audience']
        study_advice = llm_item.get("study_advice") or info['study_advice']
        business_value = llm_item.get("business_value") or info['business_value']

        output += f"\n### {i}. [{name}]({url})\n"
        output += f"- **简介**: {info['intro']}\n"
        output += f"- **⭐ Stars**: {stars:,}\n"
        output += f"- **使用场景**: \n"
        for scene in info['scenes']:
            output += f"  - {scene}\n"
        output += f"- **延伸分析**: \n"
        output += f"  - **技术价值**: {tech_value}\n"
        output += f"  - **适用人群**: {audience}\n"
        output += f"  - **学习建议**: {study_advice}\n"
        output += f"  - **商业潜力**: {business_value}\n"
        output += "\n---\n"

    output += '> 数据来源: GitHub Trending | 自动推送时间: 14:00'
    print(output)


def analyze_project(name, raw_desc, lang, topics, owner, created):
    """对每个项目进行全面分析，返回老模板 4 件套字段"""
    nd = (name + raw_desc + ' '.join(topics)).lower()
    desc_words = raw_desc.split() if raw_desc else []

    # ========== 特判规则（保留历史高价值项目定制文案） ==========
    special = _special_rules(name, raw_desc, lang, topics, owner, nd)
    if special:
        return _complete_four(special, name, raw_desc, lang, topics, owner)

    # ========== 通用智能分析（用途述说 v2，2026-09-04 优化） ==========
    # 核心原则：用项目官方 description 讲清"这个项目是干嘛的"，
    # 避免输出"了解AI/了解Agent"这类万能套话
    scenes = []

    # 用途推断：基于关键词映射出"项目具体做什么"，而非泛化标签
    # 注意：数组顺序即优先级，具体用途类别排在前面（先命中先采用）
    purpose_terms = [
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
    matched_purpose = ''
    for kws, purpose in purpose_terms:
        if any(k in nd for k in kws):
            matched_purpose = purpose
            break
    if not matched_purpose:
        if any(k in nd for k in ['ai', 'llm', 'gpt', 'model', 'neural', 'deep', 'diffusion', 'inference']):
            matched_purpose = 'AI/大模型相关项目'

    # intro：优先用官方 description 讲清"是干嘛的"
    if raw_desc:
        if matched_purpose:
            intro = f'{matched_purpose}（官方描述：{raw_desc.strip()[:140]}{"…" if len(raw_desc) > 140 else ""}）'
        else:
            intro = raw_desc.strip()[:180] + ('…' if len(raw_desc) > 180 else '')
    else:
        # 无 description 才用类型兜底
        if matched_purpose:
            intro = f'{owner} 开发的{matched_purpose}'
        elif 'ai' in nd or 'agent' in nd:
            intro = f'{owner} 开发的 AI 相关开源项目'
        else:
            intro = f'{owner} 开发的 {lang} 开源项目'

    # scenes：基于具体用途给出场景（替代"了解前沿AI"万能句）
    if matched_purpose:
        scenes.append(f'核心用途：{matched_purpose}')
        if raw_desc:
            # 从官方描述提炼第一个关键能力点作为具体场景
            first_verb = re.split(r'[.\n]', raw_desc)[0].strip()
            if first_verb:
                scenes.append(f'实际能力：{first_verb[:80]}{"…" if len(first_verb) > 80 else ""}')
        if 'plugin' in nd or 'extension' in nd or 'vscode' in nd or 'cursor' in nd:
            scenes.append('安装使用：通过插件市场/IDE 扩展市场直接安装体验')
        elif any(k in nd for k in ['cli', 'terminal', 'command']):
            scenes.append('安装使用：通过包管理器/二进制安装后命令行使用')
        elif any(k in nd for k in ['sdk', 'framework', 'library', 'api']):
            scenes.append('开发集成：接入到自己的项目中作为依赖/模块')
        else:
            scenes.append('体验方式：克隆仓库按 README 快速上手')
    else:
        scenes.append('技术学习：了解该项目的技术实现和架构设计')
        scenes.append('项目参考：作为类似项目的技术参考和灵感来源')

    # 4 件套延伸分析（老模板格式）
    if matched_purpose and raw_desc:
        tech_value = f'这是一个{matched_purpose}项目。官方定位：{raw_desc.strip()[:100]}{"…" if len(raw_desc) > 100 else ""}。作为开源实现，代表了当前 {matched_purpose} 方向的具体落地形态，值得关注其架构设计与工程实现。'
    elif matched_purpose:
        tech_value = f'这是一个{matched_purpose}项目，由 {owner} 开发，基于 {lang} 实现。可作为该方向的开源参考实现。'
    elif raw_desc:
        tech_value = f'该项目主要解决 {raw_desc.split(".")[0]} 的问题，基于 {lang} 实现。技术定位清晰，是了解该领域实践的良好入口。'
    else:
        tech_value = f'这是一个基于 {lang} 的开源项目，由 {owner} 开发，技术实现值得研究参考。'

    if matched_purpose:
        audience = f'关注 {matched_purpose} 的开发者、工程师与技术决策者；{("以及需要相关能力的业务团队" if "工具" in matched_purpose or "平台" in matched_purpose else "以及希望借此提升研发效率的团队")}'
    else:
        audience = '对该技术方向感兴趣的开发者、开源爱好者与技术团队负责人'

    if matched_purpose:
        study_advice = f'建议先阅读 README 理解项目定位与核心用法，再按官方文档安装/集成到实际场景中实践，结合自身业务验证 {matched_purpose} 的适用性'
    else:
        study_advice = '建议先阅读 README 了解项目结构与设计理念，再通过示例代码上手实践，深入理解后可参与社区贡献'

    if matched_purpose:
        business_value = f'可作为 {matched_purpose} 的降本增效方案或产品化基础，直接部署或二次开发均具有较高的商业落地价值'
    else:
        business_value = '作为开源项目具备一定的产品化潜力，可评估其与自身业务的结合点，降低自研成本'

    return {
        'intro': intro,
        'scenes': scenes,
        'tech_value': tech_value,
        'audience': audience,
        'study_advice': study_advice,
        'business_value': business_value,
    }


def _special_rules(name, raw_desc, lang, topics, owner, nd):
    """历史高价值项目定制文案（保留原特判规则，返回基础字段）"""
    # ========== xai-org/grok-build ==========
    if 'grok' in name or 'grok-build' in name:
        return {
            'intro': 'XAI 开源的编码 Agent 开发框架与 TUI 交互工具',
            'scenes': [
                'AI 编码助手开发：作为 Agent 框架脚手架，快速构建自定义编码助手',
                '深度编码工作：全屏模式减少干扰，适合长时间专注编码',
                '团队工具集成：通过插件扩展接入团队内部工具链',
            ],
            'tech_value': '这是 XAI（Elon Musk 的 AI 公司）首个开源编码 Agent 框架。与 Cursor、Copilot 等闭源方案不同，grok-build 采用全屏 TUI 交互模式，更适合深度编码场景。Rust 实现保证了底层性能，插件架构提供了扩展性。',
            'audience': '关注 AI 编码工具发展方向的技术团队、AI 工程师与全栈开发者',
            'study_advice': '先体验 TUI 交互模式理解设计理念，再研究插件架构与 Rust 实现，可作为自研编码 Agent 的参考基座',
            'business_value': 'XAI 品牌背书 + 开源编码 Agent 赛道热度，可作为企业级编码助手私有化部署的基础，商业前景广阔',
        }

    # ========== JustVugg/colibri ==========
    if 'colibri' in name or ('moe' in nd) or ('mixture of experts' in nd):
        return {
            'intro': '在本地硬件上运行前沿 MoE 大模型的轻量推理引擎',
            'scenes': [
                '本地 AI 推理：无需昂贵服务器，在个人电脑上运行前沿 MoE 模型',
                '隐私敏感场景：数据完全本地处理，不经过第三方 API',
                '边缘计算部署：零依赖设计适合嵌入式设备和边缘节点',
            ],
            'tech_value': '核心创新在于"流式专家加载"——MoE 模型中每次推理只激活部分专家，按需从磁盘加载专家权重，大幅降低内存需求。纯 C 实现零依赖，可在几乎任何平台上编译运行。',
            'audience': '预算有限但想体验前沿模型的开发者、关注 AI 推理优化的工程师、边缘计算场景团队',
            'study_advice': '理解 MoE 架构与流式加载原理后，从官方示例跑通本地推理，再针对自身硬件做性能调优',
            'business_value': '本地化/边缘化 AI 推理是确定趋势，可作为私有化部署与离线场景的低成本方案，商业化空间大',
        }

    # ========== img2threejs ==========
    if 'img2threejs' in name or ('image' in name and '3d' in topics):
        return {
            'intro': '从参考图片生成纯代码可编辑 Three.js 3D 模型的 AI 工具',
            'scenes': [
                '3D 内容创作：从参考图快速生成 3D 模型，用于游戏/可视化项目',
                '前端开发：生成 Three.js 代码，直接集成到 Web 项目中',
                '电商/产品展示：将产品图片转为可交互的 3D 展示模型',
            ],
            'tech_value': '解决 3D 内容创作的高门槛问题——传统 3D 建模需要专业软件和技能，该项目只需一张参考图就能生成可直接在浏览器运行的 Three.js 代码。质量门控确保输出质量，动画就绪可直接用于交互场景。',
            'audience': '前端开发者、3D 创作者、电商/产品展示团队、游戏行业内容生产者',
            'study_advice': '先跑通参考图→3D 模型的完整流程，再研究其代码生成逻辑，可尝试接入自己的前端工作流',
            'business_value': '3D 内容生产是明确需求方向，可作为电商展示、虚拟展厅等场景的效率工具，商业模式清晰',
        }

    # ========== andrewyng/openworker ==========
    if 'openworker' in name or 'worker' in name:
        return {
            'intro': 'Andrew Ng 出品的 AI 工作流自动化框架',
            'scenes': [
                '自动化工作流：编排多步骤 AI 任务处理流程',
                '数据流水线：构建从数据采集到分析报告的全自动管线',
                '团队协作：集成多 Agent 分工协作，提升复杂任务处理效率',
            ],
            'tech_value': 'Andrew Ng（吴恩达）是 AI 领域最具影响力的人物之一，其项目通常有极高工程质量和教育价值。聚焦 AI 工作流自动化，涉及 Agent 编排、任务拆分、结果聚合等关键能力。',
            'audience': '正在搭建 AI 工作流的团队、AI 应用开发者、企业技术决策者',
            'study_advice': '关注官方文档与示例，从简单工作流跑通到复杂多 Agent 编排，结合团队场景验证',
            'business_value': 'AI 工作流自动化是降本增效核心方向，Andrew Ng 品牌背书，企业落地价值高',
        }

    # ========== Codex Dream Skin ==========
    if 'codex' in nd and 'skin' in nd:
        return {
            'intro': 'Codex 编辑器的个性化主题皮肤项目',
            'scenes': [
                '编程环境美化：更换编辑器主题，改善视觉体验',
                '团队统一风格：为团队配置统一的编辑器主题',
                '护眼/夜间模式：选择适合长时间编码的配色方案',
            ],
            'tech_value': 'Codex 编辑器主题项目，反映 Codex 编辑器生态的活跃度。技术含量不高但实用性强，是生态繁荣的信号。',
            'audience': '追求个性化编程环境的开发者、Codex 编辑器用户',
            'study_advice': '直接安装体验不同主题，理解主题定制机制后可自定义团队风格',
            'business_value': '主题类项目商业价值有限，但可作为生态入口观察 Codex 编辑器市场机会',
        }

    return None


def _complete_four(special, name, raw_desc, lang, topics, owner):
    """特判分支字段补全（若缺 4 件套任一字段，用通用文案兜底）"""
    default = {
        'tech_value': f'项目 {name} 聚焦 {special.get("intro", "其所在领域")}，代表了当前技术方向。',
        'audience': '关注该方向的开发者、工程师与技术决策者',
        'study_advice': '建议先阅读 README 与官方文档，理解核心设计后再动手实践',
        'business_value': '可作为该方向的落地参考，具备直接或间接的商业应用价值',
    }
    result = dict(special)
    for k, v in default.items():
        result.setdefault(k, v)
    return result


if __name__ == '__main__':
    main()
