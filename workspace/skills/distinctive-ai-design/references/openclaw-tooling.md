# OpenClaw 环境映射（工具、能力、边界）

> 本文件回答一个问题：原 Codex 版指令里的动作，在本机分别用什么工具做。

## 工具映射表

| 原指令里的动作 | Codex 版假设 | 本机做法 |
|---|---|---|
| 安装 skill | `skill-installer` / `~/.agents/skills` | 不适用。OpenClaw 从 `~/.openclaw/workspace/skills/` 加载，本 skill 已就位 |
| 读取页面/组件 | 项目文件访问 | `read`（源码）、`exec`（`grep`/`ls`）、`web_fetch`（外部参考） |
| 捕获截图 | 浏览器工具 | ① `scripts/capture.py`（Playwright，已实测可用）② `browser` 工具（需确认 target 可达） |
| 独立评审 | 新上下文子代理 | `sessions_spawn` 子代理，提示词用 `review-prompt-zh.md` |
| 随机种子 | 本地随机源 | `python3 -c 'import secrets; print(secrets.token_hex(48))'` |
| 图像生成 | 「可用图像生成工具」 | **本机未验证，视为不可用**。改用已有素材 / 纯 CSS 构图 / 静态方案 |
| 视频生成 | 同上 | **不适用**。原章节已裁掉，需要动效时用 CSS/平台能力 |
| token 生成 | — | `knowledge/scripts/design_system.py`（已实测 `--help` 正常） |

## 截图脚本用法

```bash
# 通用截图（默认 1280x800 / 390x844 两档，full_page）
python3 scripts/capture.py --url http://127.0.0.1:PORT --out ./evidence/round-1

# 指定视口与等待选择器
python3 scripts/capture.py --url http://127.0.0.1:PORT --out ./evidence/round-2 \
  --viewport 1440x900 --viewport 390x844 --wait-for "#app"
```

脚本会额外输出 `console-errors.json`（页面 JS 异常）与 `meta.json`（视口、URL、时间戳）。**它不判断美观**，只看渲染是否崩。

## 硬性边界

1. **重启权在用户**。需要重启网关/服务才能生效的改动，只提出，不执行。
2. **不碰核心源码，除非当次明确授权**。改前端样式前先备份（`.bak` / git 可回滚点）。
3. **不在日志、skill 文件、仓库里写密钥**。
4. **不自行引入付费服务**。截图、评审都用本机已有能力。
5. **成本纪律**：截图分析与多方案比对下放子会话，主会话只收结论。skill 本身加载就是固定开销，不要为了「看起来全面」反复全量读取 references。

## 已验证 / 未验证（2026-10-28）

| 项 | 状态 | 依据 |
|---|---|---|
| Playwright + Chromium 可启动 | 已验证 | `~/.cache/ms-playwright/chromium-1208` 存在，`import playwright` 通过 |
| `design_system.py` 可执行 | 已验证 | 新路径下 `--help` 返回正常 usage |
| 对真实 dashboard 截图成功 | **未验证**（本次未跑） | 需知道端口与服务状态后另测 |
| 子代理评审实际收敛效果 | **未验证** | 需一次真实两轮评审才能判断 |
| 图像/视频生成 | **不可用（未验证有工具）** | 不要宣称生成过 |
