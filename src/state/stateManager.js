import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Manages PROJECT_STATE.json inside the single shared `/project` workspace.
 * Every model receives this same state snapshot before executing a task.
 */
export class StateManager {
  constructor(projectDir) {
    this.projectDir = path.resolve(projectDir);
    this.statePath = path.join(this.projectDir, 'PROJECT_STATE.json');
    this.state = null;
  }

  async init({
    goal = 'Build a secure authentication system',
    architecture = {
      frontend: 'Web Dashboard (HTML/JS)',
      backend: 'Node.js (ESM)',
      database: 'In-Memory Store (Demo)',
    },
    rules = [
      'Do not split models into separate repositories — use shared /project workspace only',
      'All authentication and security endpoints require automated tests',
      'Never trust model self-reported success without running real verification checks',
    ],
  } = {}) {
    this.state = {
      goal,
      status: 'initialized', // initialized | running | ready_for_review | approved | changes_requested | halted
      architecture,
      tasks: [],
      current_task: null,
      completed: [],
      failed_attempts: [],
      pending: [],
      rules,
      escalations: [],
      delegations: [],
      hallucinations_caught: [],
      unresolved_warnings: [],
      decisions: [],
      last_test_summary: { passed: 0, failed: 0, total: 0 },
      updated_at: new Date().toISOString(),
    };
    await this.save();
    return this.getState();
  }

  async load() {
    try {
      const raw = await fs.readFile(this.statePath, 'utf8');
      this.state = JSON.parse(raw);
      return this.getState();
    } catch {
      return null;
    }
  }

  async save() {
    if (!this.state) return;
    this.state.updated_at = new Date().toISOString();
    await fs.mkdir(this.projectDir, { recursive: true });
    await fs.writeFile(this.statePath, JSON.stringify(this.state, null, 2) + '\n', 'utf8');
  }

  getState() {
    if (!this.state) return null;
    return JSON.parse(JSON.stringify(this.state));
  }

  async setTasks(tasks) {
    this.state.tasks = tasks.map((t) => ({
      id: t.id,
      description: t.description,
      complexity: t.complexity || 'medium',
      securityRisk: t.securityRisk || 'low',
      requiredReasoning: t.requiredReasoning || 'standard',
      simulateEscalation: Boolean(t.simulateEscalation),
      status: t.status || 'pending',
      model: t.model || null,
      attempts: t.attempts || 0,
      failedAttempts: t.failedAttempts || 0,
      delegatedTo: t.delegatedTo || null,
      parentTaskId: t.parentTaskId || null,
    }));
    this.syncPending();
    await this.save();
  }

  async addTask(task) {
    this.state.tasks.push({
      id: task.id,
      description: task.description,
      complexity: task.complexity || 'medium',
      securityRisk: task.securityRisk || 'low',
      requiredReasoning: task.requiredReasoning || 'standard',
      simulateEscalation: Boolean(task.simulateEscalation),
      status: task.status || 'pending',
      model: task.model || null,
      attempts: 0,
      failedAttempts: 0,
      delegatedTo: null,
      parentTaskId: task.parentTaskId || null,
    });
    this.syncPending();
    await this.save();
  }

  syncPending() {
    this.state.pending = this.state.tasks
      .filter((t) => t.status === 'pending' || t.status === 'in_progress')
      .map((t) => t.description);
  }

  async setStatus(status) {
    this.state.status = status;
    await this.save();
  }

  async setCurrentTask(taskId) {
    this.state.current_task = taskId;
    const t = this.state.tasks.find((item) => item.id === taskId);
    if (t && t.status === 'pending') {
      t.status = 'in_progress';
    }
    this.syncPending();
    await this.save();
  }

  async updateTask(taskId, patch) {
    const t = this.state.tasks.find((item) => item.id === taskId);
    if (!t) return null;
    Object.assign(t, patch);
    if (patch.status === 'completed' && !this.state.completed.includes(t.description)) {
      this.state.completed.push(t.description);
    }
    this.syncPending();
    await this.save();
    return t;
  }

  async recordFailedAttempt({ taskId, taskDescription, model, reason, hallucinated = false }) {
    this.state.failed_attempts.push({
      task: taskDescription,
      taskId,
      model,
      reason,
      hallucinated,
      timestamp: new Date().toISOString(),
    });
    if (hallucinated) {
      this.state.hallucinations_caught.push({
        taskId,
        model,
        reason,
        timestamp: new Date().toISOString(),
      });
    }
    await this.save();
  }

  async recordEscalation({ taskId, fromModel, toModel, reason }) {
    this.state.escalations.push({
      taskId,
      fromModel,
      toModel,
      reason,
      timestamp: new Date().toISOString(),
    });
    await this.save();
  }

  async recordDelegation({ parentTaskId, childTaskId, fromModel, toModel, task }) {
    this.state.delegations.push({
      parentTaskId,
      childTaskId,
      fromModel,
      toModel,
      task,
      timestamp: new Date().toISOString(),
    });
    await this.save();
  }

  async setWarnings(warnings = []) {
    this.state.unresolved_warnings = warnings;
    await this.save();
  }

  async addDecision(decision) {
    if (!this.state.decisions.includes(decision)) {
      this.state.decisions.push(decision);
      await this.save();
    }
  }

  async setTestSummary(summary) {
    this.state.last_test_summary = summary;
    await this.save();
  }
}
