---
name: news-aggregator
version: 1.0.3
description: 国内外经济、互联网科技新闻汇总。自动搜索、筛选、整理新闻要点。
license: MIT
---

# News Aggregator

聚合国内外经济、互联网科技新闻，自动筛选要点。

## 新闻源

### 国内经济/商业
- 36氪 (https://36kr.com/information/tech/)
- 虎嗅 (https://www.huxiu.com/)
- 极客公园 (https://www.geekpark.net/)
- 财经网 (https://www.cankaoxiaoxi.com/finance/)
- 第一财经 (https://www.yicai.com/)

### 国内互联网科技
- 量子位 (https://www.1baijia.com/)
- 机器之心 (https://www.jiqizhixin.com/)
- IT之家 (https://www.ithome.com/)
- 极客公园 (https://www.geekpark.net/)

### 国际经济/商业
- 华尔街日报 (WSJ)
- 彭博社 (Bloomberg)
- 路透社 (Reuters)
- Financial Times

### 国际互联网科技
- TechCrunch
- The Verge
- Wired
- Ars Technica

## 工作流

1. **搜索** - 用 tavily 或 web_fetch 搜索各源
2. **筛选** - 过滤重复、过期、不可靠来源
3. **整理** - 按类别整理，每条含标题、来源、要点
4. **输出** - 生成结构化汇总

## 可信度规则

**优先：**
- 官方媒体报道
- 权威机构发布

**谨慎：**
- 论坛帖子
- 匿名消息
- 二手转载

## 输出格式

每个类别包含：**新闻要点** + **趋势分析** + **从业者建议**

```markdown
## [类别名，如：互联网科技 / 经济商业 / AI大模型 / 智能眼镜 / 智能汽车]

### 新闻要点
- 新闻条目1
- 新闻条目2
- 新闻条目3

### 趋势分析
（基于新闻的行业趋势解读，2-3句话）

### 💡 从业者建议
（针对普通互联网从业者的具体可执行建议，3-5条）
```

### 从业者建议模板

| 方向 | 建议 |
|------|------|
| **必学** | AI 工具链（Prompt、Agent、RAG）、on-device AI 开发 |
| **必看** | 智能眼镜生态、具身智能应用、跨境电商 |
| **必转** | 从纯运营/纯开发转向"AI+X"复合能力 |
| **必避** | 国内传统电商运营、单一技能岗位 |

### 总结模板

**一句话总结**：xxx

---
**备注**：如果有特别重要的行业动态，可单独加一个"今日焦点"板块
