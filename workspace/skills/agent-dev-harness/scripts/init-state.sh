#!/bin/bash
# init-state.sh - 初始化 Harness 状态文件
# 用法: ./init-state.sh <project_name> <flow_type>

HARNESS_DIR=".harness"
STATE_FILE="$HARNESS_DIR/HARNESS-STATE.md"
TEMPLATE_FILE="$(dirname "$0")/../templates/HARNESS-STATE.md"

PROJECT_NAME="${1:-unnamed-project}"
FLOW_TYPE="${2:-skill}"

# 检查是否已初始化
if [ -f "$STATE_FILE" ]; then
  echo "⚠️ Harness 已初始化"
  echo "状态文件: $STATE_FILE"
  echo ""
  echo "如需重新初始化，请先删除:"
  echo "  rm -rf $HARNESS_DIR"
  exit 1
fi

# 创建目录结构
mkdir -p "$HARNESS_DIR"
mkdir -p "$HARNESS_DIR/decisions"
mkdir -p "$HARNESS_DIR/checkpoints"

# 复制模板
if [ -f "$TEMPLATE_FILE" ]; then
  cp "$TEMPLATE_FILE" "$STATE_FILE"
else
  # 如果模板不存在，创建默认内容
  cat > "$STATE_FILE" << 'EOF'
# HARNESS-STATE.md

> 状态文件 - 记录 Harness 流程的当前状态

---

## 元信息

- harness_version: "2.0"
- project_name: "{project-name}"
- flow_type: "{flow-type}"
- created_at: "{timestamp}"
- updated_at: "{timestamp}"

---

## 当前状态

- current_phase: "plan"
- phase_status: "pending"
- current_wave: null
- wave_status: "pending"

---

## 阶段历史

### plan

- status: "pending"
- started_at: null
- completed_at: null
- gate_result: null
- gate_items: []
- decisions_file: null
- artifacts: []

### execute

- status: "pending"
- started_at: null
- completed_at: null
- current_wave: null
- wave_status: null
- tasks: []
- decisions_file: null
- artifacts: []

### verify

- status: "pending"
- started_at: null
- completed_at: null
- gate_result: null
- gate_items: []
- decisions_file: null
- artifacts: []

### ship

- status: "pending"
- started_at: null
- completed_at: null
- gate_result: null
- gate_items: []
- decisions_file: null
- artifacts: []

---

## 阻塞信息

- blocked: false
- blocked_phase: null
- blocked_reason: null
- blocked_at: null
- user_action_required: false

---

## 检查点

- latest_checkpoint: null
- checkpoint_time: null
- rollback_available: false

---

## 用户确认

- design_confirmed: false
- design_confirmed_at: null
- design_confirmed_by: null
- user_acceptance: false
- user_acceptance_at: null
- release_approved: false
- release_approved_at: null
- gateway_restart_approved: false
- gateway_restart_approved_at: null
EOF
fi

# 替换占位符
TIMESTAMP=$(date -Iseconds)
sed -i "s/{project-name}/$PROJECT_NAME/g" "$STATE_FILE"
sed -i "s/{flow-type}/$FLOW_TYPE/g" "$STATE_FILE"
sed -i "s/{timestamp}/$TIMESTAMP/g" "$STATE_FILE"

echo "✅ Harness 初始化完成"
echo ""
echo "项目名称: $PROJECT_NAME"
echo "流程类型: $FLOW_TYPE"
echo "状态文件: $STATE_FILE"
echo ""
echo "下一步: /harness-plan <需求描述>"
