# distinctive-ai-design（OpenClaw 本地版）

原仓库：[houxin0010/distinctive-ai-design](https://github.com/houxin0010/distinctive-ai-design)（Codex skill）
本机落地：`~/.openclaw/workspace/skills/distinctive-ai-design/`，2026-10-28 由 Codex 版重写为 OpenClaw 版，并合并原 `ui-ux-pro-max` 的知识层。

## 它是什么

一个设计**流程** skill，不是设计模板集合：探索（3 个真正不同的方向）→ 定义（brief + 实现）→ 截图盲评 → 减法精修。

## 目录

```
distinctive-ai-design/
├── SKILL.md                         # 主执行指令（含硬规则、本机能力矩阵、失败模式）
├── README.md                        # 本文件
├── references/
│   ├── review-and-media.md          # 原仓库评审与媒体参考（原文）
│   ├── review-prompt-zh.md          # 盲评提示词（可直接粘给子代理）
│   ├── brief-template.md            # brief 八项模板
│   ├── anti-patterns.md             # 模板感清单 + dashboard 实况
│   ├── openclaw-tooling.md          # 工具映射、截图用法、边界、已验证/未验证
│   └── upstream-*.md|yaml           # 原仓库溯源文件（README/VALIDATION/openai.yaml）
├── scripts/
│   └── capture.py                   # 通用 Playwright 截图取证
└── knowledge/                       # 迁自 ui-ux-pro-max（1.1M）
    ├── data/*.csv + data/stacks/*.csv
    ├── assets/data/*.csv
    ├── scripts/{core,design_system,search}.py
    └── upstream-*（旧 SKILL.md、上游原文、_meta）
```

## 与原仓库的差异

| 项 | 原仓库 | 本地版 | 原因 |
|---|---|---|---|
| 安装说明 | `~/.agents/skills` + `skill-installer` | 删除 | OpenClaw 不加载 Codex 目录，装了也不生效 |
| 视频生成流程 | 有 | 裁掉（保留一句「不适用」） | 本机无生成能力，留着只会诱导编造 |
| 图像生成 | 「可用的图像生成工具」 | 降级为「用既有素材/静态方案」并标注限制 | 未验证有该能力 |
| 独立评审 | 子代理 | `sessions_spawn` 子代理 + 中文提示词 | 工具映射 |
| 截图 | 仓库测试 fixture 脚本 | `scripts/capture.py` 通用版（溢出检测 + console 采集） | 去掉 fixture 专属断言 |
| 知识层 | 无 | 并入原 `ui-ux-pro-max` 的 data/scripts | 该 skill 已归档，避免知识丢失 |
| 硬规则 | 分散在正文 | 集中成 8 条（评分≠验收、截图≠原厂值、备份回滚、未验证必须声明、两轮上限、重活下放、方向差异、不讨好评审） | 机制化，不依赖临时记忆 |
| 篇幅 | ~70 行 | 不缩减（按用户要求保留完整方法 + 本地增补） | token 成本已确认接受 |

## 快速使用

```
用 $distinctive-ai-design 看这个界面：先给三个真正不同的方向，写 brief，我选定后再实现。
```

```
用 $distinctive-ai-design 精修这个页面：只做减法，先截图，再让子代理盲评，每轮最多改三个问题。
```

## 已知限制

- 图像/视频生成不可用（未验证）。
- 子代理评审的收敛效果尚未实测；第一次真实使用后应回填结论。
- skill 是否被自动检索，需在新会话中验证；本机写入成功不等于加载成功。
- `knowledge/` 数据是参考值来源，不是审美判决。

## 溯源与版权

方法源自 Anshu Chimala《How to turn your AI into a world-class designer》（Lenny's Newsletter），原仓库作者 houxin0010 做了执行性改编（2026-10-07，已读技巧 1–6）。`knowledge/` 内容来自原 `ui-ux-pro-max` skill（clawhub，ownerId 见 `knowledge/_meta.ui-ux-pro-max.json`），版权归原作者，此处仅作本地归档与引用。
