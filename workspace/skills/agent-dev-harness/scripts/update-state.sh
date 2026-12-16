#!/bin/bash
# update-state.sh - 更新 Harness 状态文件
# 用法: ./update-state.sh <action> [args]

# 获取脚本绝对路径（解决相对路径调用问题）
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPT_PATH="$SCRIPT_DIR/update-state.sh"

HARNESS_DIR=".harness"
STATE_FILE="$HARNESS_DIR/HARNESS-STATE.md"

# 检查状态文件
if [ ! -f "$STATE_FILE" ]; then
  echo "❌ 状态文件不存在"
  echo "请先执行: ./init-state.sh <project_name> <flow_type>"
  exit 1
fi

# 更新时间戳
update_timestamp() {
  TIMESTAMP=$(date -Iseconds)
  sed -i "s/updated_at: .*/updated_at: \"$TIMESTAMP\"/" "$STATE_FILE"
}

case "$1" in
  "phase")
    # 更新阶段状态
    # 用法: ./update-state.sh phase <phase> <status>
    PHASE="$2"
    STATUS="$3"
    
    if [ -z "$PHASE" ] || [ -z "$STATUS" ]; then
      echo "用法: $0 phase <plan|execute|verify|ship> <pending|in_progress|completed|failed|blocked>"
      exit 1
    fi
    
    # 更新当前阶段
    sed -i "s/current_phase: .*/current_phase: \"$PHASE\"/" "$STATE_FILE"
    sed -i "s/phase_status: .*/phase_status: \"$STATUS\"/" "$STATE_FILE"
    
    # 更新阶段历史
    # 找到对应阶段块并更新
    awk "/^### $PHASE/,/^### / { sub(/status: .*/, \"status: \\\"$STATUS\\\"\"); print; next } { print }" "$STATE_FILE" > "$STATE_FILE.tmp" && mv "$STATE_FILE.tmp" "$STATE_FILE"
    
    # 如果状态是 in_progress，记录开始时间
    if [ "$STATUS" = "in_progress" ]; then
      TIMESTAMP=$(date -Iseconds)
      awk "/^### $PHASE/,/^### / { sub(/started_at: .*/, \"started_at: \\\"$TIMESTAMP\\\"\"); print; next } { print }" "$STATE_FILE" > "$STATE_FILE.tmp" && mv "$STATE_FILE.tmp" "$STATE_FILE"
    fi
    
    # 如果状态是 completed，记录完成时间
    if [ "$STATUS" = "completed" ]; then
      TIMESTAMP=$(date -Iseconds)
      awk "/^### $PHASE/,/^### / { sub(/completed_at: .*/, \"completed_at: \\\"$TIMESTAMP\\\"\"); print; next } { print }" "$STATE_FILE" > "$STATE_FILE.tmp" && mv "$STATE_FILE.tmp" "$STATE_FILE"
    fi
    
    update_timestamp
    echo "✅ 阶段状态已更新: $PHASE = $STATUS"
    ;;
    
  "wave")
    # 更新 Wave 状态
    # 用法: ./update-state.sh wave <wave_number> <status>
    WAVE="$2"
    STATUS="$3"
    
    sed -i "s/current_wave: .*/current_wave: $WAVE/" "$STATE_FILE"
    sed -i "s/wave_status: .*/wave_status: \"$STATUS\"/" "$STATE_FILE"
    
    update_timestamp
    echo "✅ Wave 状态已更新: Wave $WAVE = $STATUS"
    ;;
    
  "block")
    # 设置阻塞状态
    # 用法: ./update-state.sh block "<reason>"
    REASON="$2"
    PHASE=$(grep "current_phase:" "$STATE_FILE" | awk -F'"' '{print $2}')
    TIMESTAMP=$(date -Iseconds)
    
    sed -i "s/blocked: .*/blocked: true/" "$STATE_FILE"
    sed -i "s/blocked_phase: .*/blocked_phase: \"$PHASE\"/" "$STATE_FILE"
    sed -i "s/blocked_reason: .*/blocked_reason: \"$REASON\"/" "$STATE_FILE"
    sed -i "s/blocked_at: .*/blocked_at: \"$TIMESTAMP\"/" "$STATE_FILE"
    sed -i "s/user_action_required: .*/user_action_required: true/" "$STATE_FILE"
    
    update_timestamp
    echo "🚫 已设置阻塞: $REASON"
    ;;
    
  "unblock")
    # 清除阻塞状态
    # 用法: ./update-state.sh unblock
    sed -i "s/blocked: .*/blocked: false/" "$STATE_FILE"
    sed -i "s/blocked_phase: .*/blocked_phase: null/" "$STATE_FILE"
    sed -i "s/blocked_reason: .*/blocked_reason: null/" "$STATE_FILE"
    sed -i "s/blocked_at: .*/blocked_at: null/" "$STATE_FILE"
    sed -i "s/user_action_required: .*/user_action_required: false/" "$STATE_FILE"
    
    update_timestamp
    echo "✅ 阻塞已清除"
    ;;
    
  "confirm")
    # 用户确认
    # 用法: ./update-state.sh confirm <type>
    # type: design | acceptance | release | gateway
    TYPE="$2"
    TIMESTAMP=$(date -Iseconds)
    
    case "$TYPE" in
      "design")
        sed -i "s/design_confirmed: .*/design_confirmed: true/" "$STATE_FILE"
        sed -i "s/design_confirmed_at: .*/design_confirmed_at: \"$TIMESTAMP\"/" "$STATE_FILE"
        echo "✅ 设计确认已记录"
        ;;
      "acceptance")
        sed -i "s/user_acceptance: .*/user_acceptance: true/" "$STATE_FILE"
        sed -i "s/user_acceptance_at: .*/user_acceptance_at: \"$TIMESTAMP\"/" "$STATE_FILE"
        echo "✅ 用户验收已记录"
        ;;
      "release")
        sed -i "s/release_approved: .*/release_approved: true/" "$STATE_FILE"
        sed -i "s/release_approved_at: .*/release_approved_at: \"$TIMESTAMP\"/" "$STATE_FILE"
        echo "✅ 发布审批已记录"
        ;;
      "gateway")
        sed -i "s/gateway_restart_approved: .*/gateway_restart_approved: true/" "$STATE_FILE"
        sed -i "s/gateway_restart_approved_at: .*/gateway_restart_approved_at: \"$TIMESTAMP\"/" "$STATE_FILE"
        echo "✅ Gateway 重启审批已记录"
        ;;
      *)
        echo "用法: $0 confirm <design|acceptance|release|gateway>"
        exit 1
        ;;
    esac
    
    # 清除阻塞（使用脚本绝对路径）
    "$SCRIPT_PATH" unblock
    ;;
    
  "checkpoint")
    # 保存检查点
    # 用法: ./update-state.sh checkpoint <phase>
    PHASE="$2"
    CHECKPOINT_FILE="$HARNESS_DIR/checkpoints/cp-$PHASE-$(date +%Y%m%d-%H%M%S).md"
    
    mkdir -p "$HARNESS_DIR/checkpoints"
    cp "$STATE_FILE" "$CHECKPOINT_FILE"
    
    TIMESTAMP=$(date -Iseconds)
    sed -i "s|latest_checkpoint: .*|latest_checkpoint: \"$CHECKPOINT_FILE\"|" "$STATE_FILE"
    sed -i "s/checkpoint_time: .*/checkpoint_time: \"$TIMESTAMP\"/" "$STATE_FILE"
    sed -i "s/rollback_available: .*/rollback_available: true/" "$STATE_FILE"
    
    echo "✅ 检查点已保存: $CHECKPOINT_FILE"
    ;;
    
  "task")
    # 更新任务状态
    # 用法: ./update-state.sh task <task_id> <status>
    TASK_ID="$2"
    STATUS="$3"
    
    # 这个需要更复杂的解析，暂时简化
    echo "任务状态更新: $TASK_ID = $STATUS"
    ;;
    
  *)
    echo "用法: $0 <action> [args]"
    echo ""
    echo "Actions:"
    echo "  phase <phase> <status>    - 更新阶段状态"
    echo "  wave <wave> <status>      - 更新 Wave 状态"
    echo "  block \"<reason>\"          - 设置阻塞"
    echo "  unblock                   - 清除阻塞"
    echo "  confirm <type>            - 用户确认"
    echo "  checkpoint <phase>        - 保存检查点"
    echo "  task <id> <status>        - 更新任务状态"
    exit 1
    ;;
esac
