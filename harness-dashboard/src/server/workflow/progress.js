// progress.js — workflowProgress 信号（复刻自 ACP codebuddy.ai/workflowProgress）
// 信号格式（从 WorkBuddy 破解提取）：
//   run_started   {type:'workflowProgress', event:'run_started',   runId, workflowName, phases}
//   phase_started {type:'workflowProgress', event:'phase_started', runId, phase}
//   phase_finished{type:'workflowProgress', event:'phase_finished',runId, phase}
//   run_finished  {type:'workflowProgress', event:'run_finished',  runId, result, stats}

export class WorkflowProgress {
  constructor({ runId, workflowName, phases = [], sink = null }) {
    this.runId = runId
    this.workflowName = workflowName
    this.phases = phases
    this.sink = sink // 可选回调/推送通道（如钉钉/日志）
    this.startedAt = Date.now()
    this.timeline = []
  }

  _emit(event, extra = {}) {
    const rec = {
      type: 'workflowProgress',
      event,
      runId: this.runId,
      workflowName: this.workflowName,
      ts: Date.now(),
      ...extra,
    }
    this.timeline.push(rec)
    if (this.sink) this.sink(rec)
    return rec
  }

  runStarted() {
    return this._emit('run_started', { phases: this.phases })
  }

  phaseStarted(phase) {
    return this._emit('phase_started', { phase })
  }

  phaseFinished(phase) {
    return this._emit('phase_finished', { phase })
  }

  runFinished(result, stats = {}) {
    return this._emit('run_finished', { result, stats, durationMs: Date.now() - this.startedAt })
  }

  runFailed(error) {
    return this._emit('run_failed', { error: String(error?.message || error) })
  }
}
