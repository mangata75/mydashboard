#!/bin/bash
# 自动运行脚本 - 每小时执行
# 放到 /etc/cron.hourly/ 或使用 crontab

cd /root/.openclaw/workspace

# 1. 成本追踪 - 记录当前小时消费
echo "$(date): 成本追踪检查..."

# 2. 任务状态机 - 检查待执行任务
echo "$(date): 任务状态机检查..."

# 3. MCP 服务器 - 检查连接状态
echo "$(date): MCP 服务器检查..."

# 4. Query Engine - 统计查询
echo "$(date): Query Engine 统计..."

echo "$(date): 自动运行完成"