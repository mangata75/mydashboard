# HARNESS-STATE.md

> 状态文件 - 记录 Harness 流程的当前状态
> 由 init-state.sh 初始化，update-state.sh 更新

---

## 元信息

- harness_version: "2.0"
- project_name: "{project-name}"
- flow_type: "{flow-type}"
- created_at: "{timestamp}"
- updated_at: "{timestamp}"

---

## 当前状态

- current_phase: "plan" | "execute" | "verify" | "ship"
- phase_status: "pending" | "in_progress" | "completed" | "failed" | "blocked"
- current_wave: {N} | null
- wave_status: "pending" | "running" | "completed"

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

---

## 备注

{user-notes}
