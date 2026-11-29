import { EventEmitter } from 'node:events';

/**
 * Core Orchestrator Engine.
 * Runs the loop:
 *   plan -> selectModel -> execute -> verifyResult (hallucination detection)
 *   -> retry / escalate with full context handoff -> delegate subtasks
 *   -> update PROJECT_STATE.json & README.md -> READY_FOR_REVIEW -> developer approve / send back.
 */
export class OrchestratorEngine extends EventEmitter {
  constructor({
    workspaceManager,
    stateManager,
    readmeManager,
    modelRegistry,
    planner,
    router,
    verifier,
  }) {
    super();
    this.workspace = workspaceManager;
    this.stateManager = stateManager;
    this.readmeManager = readmeManager;
    this.registry = modelRegistry;
    this.planner = planner;
    this.router = router;
    this.verifier = verifier;

    this.logs = [];
    this.apiUsageTimeline = [];
    this.isRunning = false;
    this.isPaused = false;
    this.pauseWaiters = [];
    this.stopRequested = false;
    this.maxTaskCycles = 5;
  }

  requestPause() {
    if (!this.isRunning || this.isPaused) return false;
    this.isPaused = true;
    this.stateManager.setStatus('paused').catch(() => {});
    this.log('ORCHESTRATOR_PAUSED', 'Orchestrator paused by developer');
    this.emit('state', this.stateManager.getState());
    return true;
  }

  resume() {
    if (!this.isPaused) return false;
    this.isPaused = false;
    this.stateManager.setStatus('running').catch(() => {});
    this.log('ORCHESTRATOR_RESUMED', 'Orchestrator resumed by developer');
    while (this.pauseWaiters.length > 0) {
      const resolve = this.pauseWaiters.shift();
      resolve();
    }
    this.emit('state', this.stateManager.getState());
    return true;
  }

  async waitIfPaused() {
    if (!this.isPaused || this.stopRequested) return;
    await new Promise((resolve) => {
      this.pauseWaiters.push(resolve);
    });
  }

  requestStop() {
    if (!this.isRunning) return false;
    this.stopRequested = true;
    this.isPaused = false;
    while (this.pauseWaiters.length > 0) {
      const resolve = this.pauseWaiters.shift();
      resolve();
    }
    this.log('ORCHESTRATOR_STOP_REQUESTED', 'Stop requested by developer — halting after current step');
    return true;
  }

  log(type, message, data = {}) {
    const entry = {
      id: `evt_${this.logs.length + 1}_${Date.now()}`,
      timestamp: new Date().toISOString(),
      type,
      message,
      data,
    };
    this.logs.push(entry);
    this.emit('event', entry);
    return entry;
  }

  getLogs() {
    return this.logs;
  }

  getApiUsageTimeline() {
    return this.apiUsageTimeline;
  }

  describeKeyUsed(adapter, forceSandbox = false) {
    if (forceSandbox || !adapter.hasLiveApiKey()) {
      return { authType: 'sandbox', keyLabel: 'Sandbox Engine' };
    }
    const creds = this.registry.credentialsManager?.getPublicStatus();
    const info = creds?.providers?.[adapter.provider];
    return {
      authType: info?.authType || 'apiKey',
      keyLabel: info?.masked || `${adapter.provider} key`,
    };
  }

  recordApiUsage({
    taskId,
    attempt,
    adapter,
    forceSandbox = false,
    outcome,
    tokensUsed = 0,
    durationMs = 0,
    switchedTo = null,
    note = '',
  }) {
    const { authType, keyLabel } = this.describeKeyUsed(adapter, forceSandbox);
    const entry = {
      seq: this.apiUsageTimeline.length + 1,
      timestamp: new Date().toISOString(),
      taskId,
      attempt,
      modelId: adapter.id,
      modelName: adapter.displayName,
      provider: adapter.provider,
      tier: adapter.tier,
      authType,
      keyLabel,
      outcome,
      tokensUsed,
      durationMs,
      switchedTo,
      note,
    };
    this.apiUsageTimeline.push(entry);
    return entry;
  }

  async initializeProject({
    goal,
    architecture,
    rules,
    preset,
    demonstrateEscalation = false,
    autoPlan = true,
  }) {
    this.logs = [];
    this.apiUsageTimeline = [];
    this.registry.resetStats();

    await this.workspace.initialize({ reset: true });
    await this.stateManager.init({ goal, architecture, rules });

    this.log('PROJECT_INITIALIZED', `Shared workspace /project initialized for goal: "${goal}"`, {
      goal,
      preset: preset || 'custom',
    });

    if (autoPlan) {
      const tasks = this.planner.planForGoal(goal, { preset, demonstrateEscalation });
      await this.stateManager.setTasks(tasks);
      this.log('TASKS_PLANNED', `Planner broke objective into ${tasks.length} tasks`, {
        tasks: tasks.map((t) => ({ id: t.id, description: t.description, complexity: t.complexity })),
      });
    }

    const state = this.stateManager.getState();
    await this.readmeManager.updateReadme(state, 'Project initialized and tasks planned');
    this.emit('state', state);
    return state;
  }

  async addTasks(tasks) {
    for (const t of tasks) {
      await this.stateManager.addTask(t);
    }
    const state = this.stateManager.getState();
    await this.readmeManager.updateReadme(state, `Added ${tasks.length} task(s) to queue`);
    this.log('TASKS_ADDED', `Added ${tasks.length} task(s) to backlog`, { tasks });
    this.emit('state', state);
    return state;
  }

  /**
   * Execute all pending tasks in the project until complete or blocked,
   * then enter READY_FOR_REVIEW for final developer verification.
   */
  async executeAll({ forceSandbox = false, developerFeedback = null } = {}) {
    if (this.isRunning) {
      throw new Error('Orchestrator is already executing');
    }
    this.isRunning = true;
    this.isPaused = false;
    this.stopRequested = false;

    try {
      await this.stateManager.setStatus('running');
      this.emit('state', this.stateManager.getState());
      this.log('ORCHESTRATOR_STARTED', 'Orchestrator execution loop started');

      let safetyGuard = 0;
      while (safetyGuard < 25 && !this.stopRequested) {
        await this.waitIfPaused();
        if (this.stopRequested) break;
        safetyGuard += 1;
        const state = this.stateManager.getState();
        const nextTask = state.tasks.find(
          (t) => t.status === 'pending' || t.status === 'in_progress'
        );
        if (!nextTask) break;

        await this.executeSingleTask(nextTask.id, { forceSandbox, developerFeedback });
      }

      // Final verification summary across the entire shared workspace
      const finalTestRun = await this.verifier.runTests();
      await this.stateManager.setTestSummary({
        passed: finalTestRun.passedCount,
        failed: finalTestRun.failedCount,
        total: finalTestRun.total,
      });

      const currentState = this.stateManager.getState();
      const warnings = [];
      if (currentState.hallucinations_caught.length > 0) {
        warnings.push(
          `${currentState.hallucinations_caught.length} model hallucination claim(s) overridden and resolved via escalation`
        );
      }
      const blockedTasks = currentState.tasks.filter((t) => t.status === 'failed');
      if (blockedTasks.length > 0) {
        warnings.push(`${blockedTasks.length} task(s) failed after max escalation attempts`);
      }
      await this.stateManager.setWarnings(warnings);
      await this.stateManager.setCurrentTask(null);
      await this.stateManager.setStatus('ready_for_review');

      const finalState = this.stateManager.getState();
      await this.readmeManager.updateReadme(
        finalState,
        'Execution complete — awaiting final developer verification'
      );

      this.log('READY_FOR_REVIEW', 'All tasks processed. Project ready for developer verification.', {
        summary: this.getVerificationSummary(),
      });
      this.emit('state', finalState);
      return finalState;
    } catch (err) {
      await this.stateManager.setStatus('ready_for_review').catch(() => {});
      this.log('ORCHESTRATOR_ERROR', err.message);
      this.emit('state', this.stateManager.getState());
      throw err;
    } finally {
      this.isRunning = false;
      this.isPaused = false;
    }
  }

  /**
   * Execute one task through the retry -> escalation -> full context handoff -> delegation loop.
   */
  async executeSingleTask(taskId, { forceSandbox = false, developerFeedback = null } = {}) {
    await this.stateManager.setCurrentTask(taskId);
    let lastTestOutput = '';
    const taskAttempts = [];
    let previousAdapterId = null;

    for (let cycle = 1; cycle <= this.maxTaskCycles; cycle += 1) {
      await this.waitIfPaused();
      if (this.stopRequested) return;
      const state = this.stateManager.getState();
      const task = state.tasks.find((t) => t.id === taskId);
      if (!task || task.status === 'completed') return;

      // Increment attempt counter prior to routing so router sees exact attempt count
      const nextAttempts = task.attempts + 1;
      await this.stateManager.updateTask(taskId, { attempts: nextAttempts });
      const updatedTask = this.stateManager.getState().tasks.find((t) => t.id === taskId);

      const files = await this.workspace.readAllCodeFiles();
      const route = this.router.selectModel(updatedTask, { files });
      let adapter = route.adapter;
      if (!adapter) {
        this.log('ALL_MODELS_EXHAUSTED', `No available models left for ${taskId}: ${route.reason}`);
        await this.stateManager.updateTask(taskId, { status: 'failed', model: null });
        this.emit('state', this.stateManager.getState());
        return;
      }

      if (previousAdapterId && previousAdapterId !== adapter.id) {
        const prevModel = this.registry.get(previousAdapterId);
        await this.stateManager.recordEscalation({
          taskId,
          fromModel: prevModel?.displayName || previousAdapterId,
          toModel: adapter.displayName,
          reason: route.reason,
        });
        this.log(
          'ESCALATION',
          `Escalated ${taskId} from ${prevModel?.displayName || previousAdapterId} → ${adapter.displayName}`,
          {
            taskId,
            fromModel: previousAdapterId,
            toModel: adapter.id,
            reason: route.reason,
            contextHandoff: {
              filesCount: Object.keys(files).length,
              previousAttempts: taskAttempts.length,
              hasErrorOutput: Boolean(lastTestOutput),
            },
          }
        );
      }

      previousAdapterId = adapter.id;
      await this.stateManager.updateTask(taskId, { model: adapter.id });
      this.registry.setStatus(adapter.id, 'working', taskId);
      this.emit('state', this.stateManager.getState());

      this.log(
        'TASK_ASSIGNED',
        `Assigned ${taskId} (attempt #${nextAttempts}) to ${adapter.displayName} [${adapter.tier}]`,
        {
          taskId,
          modelId: adapter.id,
          modelName: adapter.displayName,
          tier: adapter.tier,
          attempt: nextAttempts,
          routingReason: route.reason,
          routingFactors: route.factors,
        }
      );

      // Full Context Handoff passed to every model (especially critical on escalation)
      const fullContext = {
        state: this.stateManager.getState(),
        files,
        attemptNumber: nextAttempts,
        previousAttempts: taskAttempts,
        lastTestOutput,
        developerFeedback,
        forceSandbox,
      };

      // Execute with automatic in-turn failover if an API key is exhausted / billing-blocked
      let modelResult = null;
      const triedInCycle = new Set();
      const transientRetried = new Set();
      while (adapter && !triedInCycle.has(adapter.id)) {
        triedInCycle.add(adapter.id);
        const startedAt = Date.now();
        try {
          modelResult = await adapter.execute(updatedTask, fullContext);
          if (
            modelResult?.status === 'failed' &&
            /insufficient_quota|credit_balance_exhausted|credit balance is too low|billing|quota exceeded/i.test(
              `${modelResult.summary} ${(modelResult.failed || []).join(' ')}`
            )
          ) {
            throw new Error(modelResult.failed?.[0] || modelResult.summary);
          }
          this.recordApiUsage({
            taskId,
            attempt: nextAttempts,
            adapter,
            forceSandbox,
            outcome: modelResult.status === 'failed' ? 'model_failed' : 'executed',
            tokensUsed: modelResult.tokensUsed || 700,
            durationMs: Date.now() - startedAt,
            note: modelResult.summary,
          });
          break;
        } catch (err) {
          const isPermanentBillingErr =
            /insufficient_quota|credit_balance_exhausted|credit balance is too low|billing|402/i.test(
              err.message
            );
          const isTransientRateLimit =
            !isPermanentBillingErr && /429|RESOURCE_EXHAUSTED|503|high demand|rate limit/i.test(err.message);

          if (isPermanentBillingErr || isTransientRateLimit) {
            if (isPermanentBillingErr) {
              this.registry.markBillingBlocked(adapter.id, err.message);
            }
            const fallbackAdapter = this.registry.getNextAvailable(
              ['gemini-flash', 'ollama-local', 'openai-gpt4o', 'anthropic-claude'],
              { requireLive: !forceSandbox }
            );
            this.recordApiUsage({
              taskId,
              attempt: nextAttempts,
              adapter,
              forceSandbox,
              outcome: isPermanentBillingErr ? 'quota_exhausted' : 'rate_limited',
              tokensUsed: 0,
              durationMs: Date.now() - startedAt,
              switchedTo:
                fallbackAdapter && fallbackAdapter.id !== adapter.id
                  ? fallbackAdapter.displayName
                  : null,
              note: err.message,
            });
            const canRetrySame =
              isTransientRateLimit &&
              (!fallbackAdapter || fallbackAdapter.id === adapter.id) &&
              !transientRetried.has(adapter.id);

            this.log(
              'API_KEY_SWITCH',
              `${adapter.displayName} ${isPermanentBillingErr ? 'API credits exhausted' : 'temporarily rate-limited'} — ${
                fallbackAdapter && fallbackAdapter.id !== adapter.id
                  ? `auto-switching to ${fallbackAdapter.displayName}`
                  : canRetrySame
                    ? 'retrying after brief cooldown'
                    : 'no remaining live key available'
              }`,
              {
                taskId,
                fromModel: adapter.id,
                toModel: fallbackAdapter?.id || null,
                error: err.message,
              }
            );

            if (canRetrySame) {
              transientRetried.add(adapter.id);
              triedInCycle.delete(adapter.id);
              await new Promise((r) => setTimeout(r, 1500));
              continue;
            }
            if (fallbackAdapter && !triedInCycle.has(fallbackAdapter.id)) {
              adapter = fallbackAdapter;
              previousAdapterId = adapter.id;
              await this.stateManager.updateTask(taskId, { model: adapter.id });
              this.registry.setStatus(adapter.id, 'working', taskId);
              this.emit('state', this.stateManager.getState());
              continue;
            }
            if (isPermanentBillingErr || isTransientRateLimit) {
              if (isTransientRateLimit && /RESOURCE_EXHAUSTED|PerDay|quota/i.test(err.message)) {
                this.registry.markBillingBlocked(adapter.id, err.message);
              }
              await this.stateManager.updateTask(taskId, { model: null });
            }
          } else {
            this.recordApiUsage({
              taskId,
              attempt: nextAttempts,
              adapter,
              forceSandbox,
              outcome: 'error',
              tokensUsed: 0,
              durationMs: Date.now() - startedAt,
              note: err.message,
            });
          }

          modelResult = {
            status: 'failed',
            summary: `Adapter execution error: ${err.message}`,
            files_modified: [],
            file_changes: [],
            completed: [],
            failed: [err.message],
            uncertain: [],
            tests: { passed: 0, failed: 1 },
            next_action: 'Retry or escalate',
            confidence: 0,
            tokensUsed: 200,
          };
          break;
        }
      }

      if (!modelResult) {
        modelResult = {
          status: 'failed',
          summary: 'No available model produced a result',
          files_modified: [],
          file_changes: [],
          completed: [],
          failed: ['No available model produced a result'],
          uncertain: [],
          tests: { passed: 0, failed: 1 },
          next_action: 'Check API quotas or enable Sandbox Mode',
          confidence: 0,
          tokensUsed: 0,
        };
      }

      // Apply file edits to the SINGLE shared `/project` workspace
      const appliedFiles = await this.workspace.applyFileChanges(
        modelResult.file_changes || [],
        `${adapter.displayName} (${taskId})`
      );

      this.log(
        'MODEL_RESPONDED',
        `${adapter.displayName} returned structured status="${modelResult.status}" (confidence ${Math.round(modelResult.confidence * 100)}%)`,
        {
          taskId,
          modelId: adapter.id,
          modelName: adapter.displayName,
          tier: adapter.tier,
          structuredResult: {
            status: modelResult.status,
            summary: modelResult.summary,
            files_modified: appliedFiles.length ? appliedFiles : modelResult.files_modified,
            completed: modelResult.completed,
            failed: modelResult.failed,
            uncertain: modelResult.uncertain,
            claimedTests: modelResult.tests,
            confidence: modelResult.confidence,
            delegate: modelResult.delegate || null,
          },
        }
      );

      // Evidence-first Verification (Hallucination Detection)
      const verification = await this.verifier.verifyModelResult(modelResult);
      lastTestOutput = verification.output;

      // Update latest timeline entry outcome with real verification verdict
      const latestTimeline = this.apiUsageTimeline[this.apiUsageTimeline.length - 1];
      if (latestTimeline && latestTimeline.taskId === taskId && latestTimeline.outcome === 'executed') {
        latestTimeline.outcome = verification.hallucinated
          ? 'hallucination_overridden'
          : verification.verified
            ? 'verified_pass'
            : 'verified_fail';
      }

      await this.stateManager.setTestSummary(verification.tests);

      if (verification.hallucinated) {
        this.log('HALLUCINATION_DETECTED', verification.reason, {
          taskId,
          modelId: adapter.id,
          modelName: adapter.displayName,
          claimedStatus: modelResult.status,
          claimedTests: modelResult.tests,
          actualTests: verification.tests,
          failingTests: verification.failingTests,
        });
      }

      this.registry.recordExecution(adapter.id, {
        success: verification.verified,
        hallucinated: verification.hallucinated,
        delegated: Boolean(modelResult.delegate),
        tokensUsed: modelResult.tokensUsed || 700,
      });

      if (!verification.verified) {
        const failCount = updatedTask.failedAttempts + 1;
        await this.stateManager.updateTask(taskId, { failedAttempts: failCount });
        await this.stateManager.recordFailedAttempt({
          taskId,
          taskDescription: updatedTask.description,
          model: adapter.displayName,
          reason: verification.reason,
          hallucinated: verification.hallucinated,
        });

        taskAttempts.push({
          attempt: nextAttempts,
          model: adapter.displayName,
          tier: adapter.tier,
          summary: modelResult.summary,
          filesModified: appliedFiles,
          verificationError: verification.reason,
        });

        this.log(
          'VERIFICATION_FAILED',
          `Real verification FAILED for ${taskId} on ${adapter.displayName}: ${verification.failingTests.join(', ') || verification.reason}`,
          {
            taskId,
            modelId: adapter.id,
            tests: verification.tests,
            output: verification.output.slice(0, 1200),
          }
        );

        await this.readmeManager.updateReadme(
          this.stateManager.getState(),
          `Attempt #${nextAttempts} failed on ${adapter.displayName}: ${verification.reason}`
        );
        this.emit('state', this.stateManager.getState());
        continue;
      }

      // Verification PASSED!
      this.log(
        'VERIFICATION_PASSED',
        `Verified ${taskId} on ${adapter.displayName}: ${verification.tests.passed}/${verification.tests.total} real tests passed`,
        {
          taskId,
          modelId: adapter.id,
          modelName: adapter.displayName,
          tests: verification.tests,
        }
      );

      // Handle Hierarchical Delegation if requested by strong/medium model
      if (modelResult.delegate && modelResult.delegate.action === 'delegate') {
        await this.handleDelegation({
          parentTask: updatedTask,
          fromAdapter: adapter,
          delegation: modelResult.delegate,
          forceSandbox,
        });
      }

      await this.stateManager.updateTask(taskId, { status: 'completed' });
      await this.stateManager.addDecision(
        `${taskId} resolved & verified by ${adapter.displayName} (${verification.tests.passed}/${verification.tests.total} tests passing)`
      );
      await this.readmeManager.updateReadme(
        this.stateManager.getState(),
        `Completed ${taskId} via ${adapter.displayName}`
      );
      this.emit('state', this.stateManager.getState());
      return;
    }

    // Exhausted max cycles without passing
    await this.stateManager.updateTask(taskId, { status: 'failed' });
    this.log('TASK_BLOCKED', `Task ${taskId} failed after ${this.maxTaskCycles} escalation cycles`, {
      taskId,
    });
    this.emit('state', this.stateManager.getState());
  }

  /**
   * Hierarchical AI Execution: Strong/Medium model delegates simple cleanup or repetitive
   * edits to Cheap Model, runs verification, and reports back.
   */
  async handleDelegation({ parentTask, fromAdapter, delegation, forceSandbox }) {
    const targetTier = delegation.suggested_model || 'cheap';
    const childAdapter = this.registry.getByTier(targetTier) || this.registry.getCheapest();
    const childTaskId = `${parentTask.id}-del-1`;

    this.log(
      'DELEGATION_REQUESTED',
      `${fromAdapter.displayName} delegated "${delegation.task}" → ${childAdapter.displayName} [${childAdapter.tier}]`,
      {
        parentTaskId: parentTask.id,
        childTaskId,
        fromModel: fromAdapter.displayName,
        toModel: childAdapter.displayName,
        capability: delegation.required_capability,
      }
    );

    const childTask = {
      id: childTaskId,
      description: delegation.task,
      complexity: 'low',
      securityRisk: 'low',
      requiredReasoning: 'standard',
      isDelegated: true,
      parentTaskId: parentTask.id,
      status: 'in_progress',
      model: childAdapter.id,
      attempts: 1,
      failedAttempts: 0,
    };

    await this.stateManager.addTask(childTask);
    await this.stateManager.recordDelegation({
      parentTaskId: parentTask.id,
      childTaskId,
      fromModel: fromAdapter.displayName,
      toModel: childAdapter.displayName,
      task: delegation.task,
    });

    this.registry.setStatus(childAdapter.id, 'working', childTaskId);
    this.emit('state', this.stateManager.getState());

    const files = await this.workspace.readAllCodeFiles();
    const delStart = Date.now();
    const childResult = await childAdapter.execute(childTask, {
      state: this.stateManager.getState(),
      files,
      attemptNumber: 1,
      forceSandbox,
    });

    const applied = await this.workspace.applyFileChanges(
      childResult.file_changes || [],
      `${childAdapter.displayName} (${childTaskId})`
    );

    const verification = await this.verifier.verifyModelResult(childResult);
    this.recordApiUsage({
      taskId: childTaskId,
      attempt: 1,
      adapter: childAdapter,
      forceSandbox,
      outcome: verification.verified ? 'verified_pass' : 'verified_fail',
      tokensUsed: childResult.tokensUsed || 400,
      durationMs: Date.now() - delStart,
      note: `Delegated by ${fromAdapter.displayName}`,
    });
    this.registry.recordExecution(childAdapter.id, {
      success: verification.verified,
      hallucinated: verification.hallucinated,
      tokensUsed: childResult.tokensUsed || 400,
    });

    await this.stateManager.updateTask(childTaskId, {
      status: verification.verified ? 'completed' : 'failed',
      model: childAdapter.id,
    });

    this.log(
      verification.verified ? 'DELEGATION_COMPLETED' : 'DELEGATION_FAILED',
      `Delegated subtask ${childTaskId} (${childAdapter.displayName}) ${verification.verified ? 'verified passing' : 'failed'}: ${applied.join(', ')}`,
      {
        parentTaskId: parentTask.id,
        childTaskId,
        filesModified: applied,
        tests: verification.tests,
      }
    );
  }

  /**
   * Developer Verification Action: Approve or Send Back with feedback.
   */
  async handleDeveloperVerification({ action, feedback = '' }) {
    const state = this.stateManager.getState();
    if (!state) throw new Error('No active project');

    if (action === 'approve') {
      await this.stateManager.setStatus('approved');
      await this.stateManager.addDecision('Final developer review APPROVED');
      await this.readmeManager.updateReadme(
        this.stateManager.getState(),
        'Developer APPROVED final project output'
      );
      this.log('DEVELOPER_APPROVED', 'Developer approved the verified project!');
      const updated = this.stateManager.getState();
      this.emit('state', updated);
      return updated;
    }

    if (action === 'send_back') {
      const cleanFeedback = String(feedback || 'Address developer review feedback').trim();
      await this.stateManager.setStatus('changes_requested');
      const revisionNum = state.tasks.filter((t) => t.id.startsWith('rev-')).length + 1;
      const revTask = {
        id: `rev-00${revisionNum}`,
        description: `Developer feedback: ${cleanFeedback}`,
        complexity: 'medium',
        securityRisk: 'medium',
        requiredReasoning: 'standard',
      };
      await this.stateManager.addTask(revTask);
      this.log('DEVELOPER_SENT_BACK', `Developer sent project back with feedback: "${cleanFeedback}"`, {
        feedback: cleanFeedback,
        taskId: revTask.id,
      });

      return this.executeAll({ developerFeedback: cleanFeedback });
    }

    throw new Error(`Unsupported verification action: ${action}`);
  }

  getVerificationSummary() {
    const state = this.stateManager.getState();
    if (!state) return null;

    // Only count models that actually executed (exclude quota_exhausted / rate_limited attempts)
    const activeModels = new Set();
    for (const entry of this.apiUsageTimeline) {
      if (!['quota_exhausted', 'rate_limited'].includes(entry.outcome)) {
        activeModels.add(entry.modelName);
      }
    }
    if (activeModels.size === 0) {
      for (const t of state.tasks) {
        if (t.status === 'completed' && t.model) {
          const adapter = this.registry.get(t.model);
          activeModels.add(adapter ? adapter.displayName : t.model);
        }
      }
    }

    return {
      status: state.status,
      tasksCompleted: state.tasks.filter((t) => t.status === 'completed').length,
      totalTasks: state.tasks.length,
      testsPassed: state.last_test_summary?.passed ?? 0,
      testsTotal: state.last_test_summary?.total ?? 0,
      modelsUsed: activeModels.size,
      activeModels: [...activeModels],
      escalations: state.escalations.length,
      failedAttempts: state.failed_attempts.length,
      hallucinationsCaught: state.hallucinations_caught.length,
      delegations: state.delegations.length,
      unresolvedWarnings: state.unresolved_warnings.length,
    };
  }
}
