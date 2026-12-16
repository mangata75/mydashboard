#!/bin/bash
# daily-health-check.sh - 每日健康检查主入口
# 执行时间: 每日 06:00
# 注意: 与心跳检测（heartbeat）无关，是独立的 cron 定时任务

set -e

SCRIPT_DIR="/root/.openclaw/workspace/scripts"
LOG_DIR="/tmp/daily-health"
DATE=$(date +%Y%m%d)
YESTERDAY=$(date -d "yesterday" +%Y-%m-%d)
LOG_FILE="$LOG_DIR/health-check-$DATE.log"

# 创建日志目录
mkdir -p "$LOG_DIR"

# 初始化日志
echo "==========================================" | tee "$LOG_FILE"
echo "OpenClaw 每日健康检查" | tee -a "$LOG_FILE"
echo "执行时间: $(date '+%Y-%m-%d %H:%M:%S')" | tee -a "$LOG_FILE"
echo "检查日期: $YESTERDAY（前一天日志）" | tee -a "$LOG_FILE"
echo "==========================================" | tee -a "$LOG_FILE"
echo "" | tee -a "$LOG_FILE"

# 赋予脚本执行权限
chmod +x "$SCRIPT_DIR"/*.sh 2>/dev/null || true

# Module 1: Session 归档系统
echo "📦 [Module 1] Session 归档系统" | tee -a "$LOG_FILE"
bash "$SCRIPT_DIR/session-archiver.sh" 2>&1 | tee -a "$LOG_FILE"
echo "" | tee -a "$LOG_FILE"

# Module 2: 进程清理系统
echo "🧹 [Module 2] 进程清理系统" | tee -a "$LOG_FILE"
bash "$SCRIPT_DIR/process-cleaner.sh" 2>&1 | tee -a "$LOG_FILE"
echo "" | tee -a "$LOG_FILE"

# Module 3: 安全扫描系统
echo "🔒 [Module 3] 安全扫描系统" | tee -a "$LOG_FILE"
bash "$SCRIPT_DIR/security-scan-basic.sh" 2>&1 | tee -a "$LOG_FILE"
echo "" | tee -a "$LOG_FILE"

# Module 4: 日志分析系统
echo "📊 [Module 4] 日志分析系统" | tee -a "$LOG_FILE"
bash "$SCRIPT_DIR/log-analyzer.sh" 2>&1 | tee -a "$LOG_FILE"
echo "" | tee -a "$LOG_FILE"

# Module 5: 插件与服务健康检查
echo "🔌 [Module 5] 插件与服务健康检查" | tee -a "$LOG_FILE"
bash "$SCRIPT_DIR/health-check-plugin.sh" 2>&1 | tee -a "$LOG_FILE"
echo "" | tee -a "$LOG_FILE"

# Module 6: Skill 优化分析
echo "💡 [Module 6] Skill 优化分析" | tee -a "$LOG_FILE"
bash "$SCRIPT_DIR/skill-optimizer.sh" 2>&1 | tee -a "$LOG_FILE"
echo "" | tee -a "$LOG_FILE"

# Module 7: 告警聚合与推送
echo "📤 [Module 7] 告警聚合系统" | tee -a "$LOG_FILE"
bash "$SCRIPT_DIR/alert-aggregator.sh" 2>&1 | tee -a "$LOG_FILE"
echo "" | tee -a "$LOG_FILE"

# 完成
echo "==========================================" | tee -a "$LOG_FILE"
echo "✅ 检查完成: $(date '+%Y-%m-%d %H:%M:%S')" | tee -a "$LOG_FILE"
echo "==========================================" | tee -a "$LOG_FILE"