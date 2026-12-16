---
name: dingtalk-file-send
version: 2.0.0
description: 发送文件到钉钉。当用户要求发送文件到钉钉时调用。⚠️ 钉钉文件发送唯一正确方式，严禁使用其他通道。
license: MIT
---

# 钉钉文件发送

通过钉钉 API 上传文件并发送给指定用户。

## ⚠️⚠️ 重要铁律（2026-09-16 实战验证）⚠️⚠️

**向钉钉发送文件，只能使用本 skill 的脚本方式**（`send-file-to-ddingtalk.sh`）。以下方式**全部会导致用户收不到文件**，严禁使用：

| 方式 | 结果 | 原因 |
|---|---|---|
| `message` 工具 + `media`/`filePath`/`buffer` 附件 | ❌ 用户收不到 | 插件走 v1.0 token + batchSend，钉钉返回 `staffId.notExisted` |
| `lightclaw_upload_file` 云存储上传 | ❌ 工具异常 | 返回 `HTTP 200: undefined`，服务端故障（2026-09-16 实测） |
| 插件 `sendTextMessage`/`sendFileMessage`（client.ts） | ❌ 用户收不到 | 同 message 工具，v1.0 token 通道 |
| webhook 回复（replyViaWebhook） | ⚠️ 仅文本 | 只能发 markdown，不能发文件 |

**根因**：钉钉存在**两种 access_token**，权限作用域不同：
- **旧版 oapi token**（`GET https://oapi.dingtalk.com/gettoken?appkey=&appsecret=`）→ 可正常识别用户 staffId，`batchSend` 文件发送成功 ✅
- **新版 v1.0 token**（`POST https://api.dingtalk.com/v1.0/oauth2/accessToken`）→ `batchSend` 报 `staffId.notExisted`（400），文件发不出 ❌

插件 client.ts 用的是 v1.0 token，所以插件的主动发送通道对当前机器人账号**不可用**。

## 触发条件

当用户说：
- "发送文件到钉钉"
- "发给钉钉"
- "钉钉发送文件"
- "用钉钉API发送"
- 任何需要给用户交付文件/附件到钉钉的场景

## 使用方法

### 方法一：调用脚本（唯一推荐）

```bash
/root/.openclaw/workspace/scripts/send-file-to-ddingtalk.sh <文件路径> <用户ID> [文件名]
```

**参数**：
- `文件路径`：要发送的文件路径（必填）
- `用户ID`：钉钉用户 ID，默认 `132028256339857868`（可选）
- `文件名`：接收方看到的文件名，默认取原文件名（可选）

**示例**：
```bash
# 发送文件到默认用户
/root/.openclaw/workspace/scripts/send-file-to-ddingtalk.sh /tmp/report.md

# 指定用户ID
/root/.openclaw/workspace/scripts/send-file-to-ddingtalk.sh /tmp/report.md 132028256339857868

# 指定文件名
/root/.openclaw/workspace/scripts/send-file-to-ddingtalk.sh /tmp/report.md 132028256339857868 "分析报告.md"
```

### 方法二：直接执行（不推荐，除非脚本不可用）

```bash
# 1. 获取旧版 oapi token（必须用 oapi，不能用 v1.0 oauth2）
ACCESS_TOKEN=$(curl -s "https://oapi.dingtalk.com/gettoken?appkey=$CLIENT_ID&appsecret=$CLIENT_SECRET" | jq -r '.access_token')

# 2. 上传文件获取 media_id
curl -s -X POST "https://oapi.dingtalk.com/media/upload?access_token=$ACCESS_TOKEN&type=file" \
  -F "media=@$FILE_PATH"

# 3. batchSend 发送文件消息
curl -s -X POST "https://api.dingtalk.com/v1.0/robot/oToMessages/batchSend" \
  -H "Content-Type: application/json" \
  -H "x-acs-dingtalk-access-token: $ACCESS_TOKEN" \
  -d '{"robotCode":"<CLIENT_ID>","userIds":["<USER_ID>"],"msgKey":"sampleFile","msgParam":"{\"mediaId\":\"<MEDIA_ID>\",\"fileName\":\"<FILE_NAME>\",\"fileType\":\"file\"}"}'
```

## 流程说明

1. **获取 access_token**：使用**旧版 oapi** 接口（`oapi.dingtalk.com/gettoken`），不能用 v1.0 oauth2
2. **上传文件**：调用 `/media/upload?type=file` 获取 `media_id`
3. **发送消息**：调用 `batchSend`（msgKey=sampleFile）发送文件消息

## 输出示例

```
✅ 文件上传成功: media_id=@lAjPD1mFh3Rglq3OaLRE6c4DXk6t
✅ 文件发送成功: processQueryKey=LPRd6HKuy57I32C+kGaNlUL4nrsLEpf2L1kMRFJtKJI=
```

## 注意事项

- 文件大小限制：钉钉普通文件限制 **20MB**
- 支持的文件类型：md、txt、pdf、doc、docx、xls、xlsx、zip 等（`type=file` 通用）
- 机器人必须有对应权限才能发送文件消息
- 如果发送失败，检查用户 ID 是否正确（staffId 格式）
- **发送成功后必须请用户确认收到**（API 返回 processQueryKey 不代表已送达，但本脚本方式已验证可靠）
- 大文件（>15MB）上传可能需要较长时间，curl 需加 `-m` 超时参数（建议 180s+）
- 发送前确认文件存在且路径正确（脚本有 `-f` 检查）

## 变更记录

- v2.0.0 (2026-09-16)：补充两种 token 差异铁律；明确禁用 message 工具/lightclaw_upload_file；记录 staffId.notExisted 根因；优化超时建议
- v1.0.0 (2026-04-16)：初始版本
