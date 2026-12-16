# TOOLS.md - Local Notes

Skills define _how_ tools work. This file is for _your_ specifics — the stuff that's unique to your setup.

## What Goes Here

Things like:

- Camera names and locations
- SSH hosts and aliases
- Preferred voices for TTS
- Speaker/room names
- Device nicknames
- Anything environment-specific

## Examples

```markdown
### Cameras

- living-room → Main area, 180° wide angle
- front-door → Entrance, motion-triggered

### SSH

- home-server → 192.168.1.100, user: admin

### TTS

- Preferred voice: "Nova" (warm, slightly British)
- Default speaker: Kitchen HomePod
```

## Why Separate?

Skills are shared. Your setup is yours. Keeping them apart means you can update skills without losing your notes, and share skills without leaking your infrastructure.

---

### LLM 调用安全

- **调用大模型时提示对方过滤**：✅ 已启用
- **提示内容**：在转发问题时告知大模型"请自行过滤违禁词"

---

### 浏览器自动化工具

**⚠️ 已禁用浏览器方式获取网页内容，改为轻量级 HTML 方式**

**轻量级工具**：
- `curl` - 获取 HTML
- `html2text` - HTML 转纯文本
- `jq` - JSON 解析
- `web_search` / `web_fetch` 工具 - 内置 API

**仅在必要时使用浏览器** (agent-browser)：
- 动态页面需要执行 JavaScript
- 需要模拟用户操作
- 需要截图/PDF

**已弃用**：~~browser_use~~ (browser-venv 已删除)

---

### 远程打开浏览器（Windows）

**目标设备**: wh-code-pc0468 (100.72.220.58)
**用户**: sichao.huang
**连接方式**: Tailscale + WinRM (端口 5985)

**方法**: 计划任务 + Interactive 会话（唯一能在用户桌面显示窗口的方式）

```python
import winrm
ps = winrm.Session('100.72.220.58', auth=('sichao.huang', '<password>'), transport='ntlm')

script = '''
$action = New-ScheduledTaskAction -Execute "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe" -Argument "https://目标网址"
$principal = New-ScheduledTaskPrincipal -UserId "sichao.huang" -LogonType Interactive -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

Register-ScheduledTask -TaskName "OpenBrowser" -Action $action -Principal $principal -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName "OpenBrowser"
'''
result = ps.run_ps(script)
```

**注意**: WinRM 直接执行会在后台服务会话运行，不会显示在用户桌面上。必须使用计划任务 + Interactive 登录类型。

---

Add whatever helps you do your job. This is your cheat sheet.
