const $ = (id) => document.getElementById(id);

const isStaticDevServer =
  window.location.protocol === 'file:' ||
  window.location.pathname.includes('/public/') ||
  ['5500', '5501', '5173', '8080'].includes(window.location.port);
const API_BASE = isStaticDevServer
  ? `http://${window.location.hostname || 'localhost'}:3000`
  : '';

const HISTORY_STORAGE_KEY = 'modelmesh_history_v1';

let currentData = {
  state: null,
  readme: '',
  files: [],
  models: [],
  utilization: null,
  verificationSummary: null,
  logs: [],
  apiUsageTimeline: [],
  credentials: null,
  isRunning: false,
  isPaused: false,
};

let chatMessages = [];
let sessionHistory = loadHistory();
let activeHistoryId = null;

function loadHistory() {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_STORAGE_KEY) || '[]');
  } catch {
    return [];
  }
}

function saveHistory() {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(sessionHistory.slice(0, 20)));
  } catch {
    // ignore storage quota errors
  }
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function statusPillClass(status) {
  switch (status) {
    case 'completed':
    case 'approved':
      return 'pill-success';
    case 'running':
    case 'in_progress':
    case 'working':
      return 'pill-info';
    case 'ready_for_review':
    case 'changes_requested':
    case 'paused':
      return 'pill-warn';
    case 'failed':
      return 'pill-danger';
    default:
      return 'pill-neutral';
  }
}

async function api(url, options = {}) {
  const target = url.startsWith('http') ? url : `${API_BASE}${url}`;
  const res = await fetch(target, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json();
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || data.message || `Request failed (${res.status})`);
  }
  return data;
}

function pushChatMessage(role, author, text, variant = '') {
  chatMessages.push({
    id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    role,
    author,
    text,
    variant,
    time: new Date().toLocaleTimeString(),
  });
  renderChatArea();
}

function syncChatFromLogs(logs) {
  if (!logs || logs.length === 0) return;
  const derived = [];
  for (const evt of logs) {
    if (evt.type === 'PROJECT_INITIALIZED' && evt.data?.goal) {
      derived.push({
        id: evt.id,
        role: 'user',
        author: 'You',
        text: evt.data.goal,
        variant: '',
        time: new Date(evt.timestamp).toLocaleTimeString(),
      });
    } else if (evt.type === 'TASKS_PLANNED') {
      const list = (evt.data?.tasks || []).map((t) => `• ${t.id}: ${t.description}`).join('\n');
      derived.push({
        id: evt.id,
        role: 'assistant',
        author: 'ModelMESH Planner',
        text: `Planned ${evt.data?.tasks?.length || 0} tasks in shared /project:\n${list}`,
        variant: '',
        time: new Date(evt.timestamp).toLocaleTimeString(),
      });
    } else if (evt.type === 'HALLUCINATION_DETECTED') {
      derived.push({
        id: evt.id,
        role: 'assistant',
        author: 'Verifier · Hallucination Override',
        text: evt.message,
        variant: 'event-alert',
        time: new Date(evt.timestamp).toLocaleTimeString(),
      });
    } else if (evt.type === 'ESCALATION') {
      derived.push({
        id: evt.id,
        role: 'assistant',
        author: 'ModelMESH Router',
        text: `${evt.message} — ${evt.data?.reason || ''}`,
        variant: 'event-highlight',
        time: new Date(evt.timestamp).toLocaleTimeString(),
      });
    } else if (evt.type === 'DELEGATION_REQUESTED') {
      derived.push({
        id: evt.id,
        role: 'assistant',
        author: 'Delegation',
        text: evt.message,
        variant: 'event-highlight',
        time: new Date(evt.timestamp).toLocaleTimeString(),
      });
    } else if (evt.type === 'API_KEY_SWITCH') {
      derived.push({
        id: evt.id,
        role: 'assistant',
        author: 'Auto-Failover Router',
        text: evt.message,
        variant: 'event-highlight',
        time: new Date(evt.timestamp).toLocaleTimeString(),
      });
    } else if (evt.type === 'READY_FOR_REVIEW') {
      const s = evt.data?.summary;
      derived.push({
        id: evt.id,
        role: 'assistant',
        author: 'ModelMESH Gatekeeper',
        text: s
          ? `Project ready for review! Tasks: ${s.tasksCompleted}/${s.totalTasks}, Real tests: ${s.testsPassed}/${s.testsTotal}, Escalations: ${s.escalations}, Hallucinations caught: ${s.hallucinationsCaught}. Use the Completed & Review window to Approve or Send Back.`
          : evt.message,
        variant: '',
        time: new Date(evt.timestamp).toLocaleTimeString(),
      });
    } else if (evt.type === 'DEVELOPER_SENT_BACK') {
      derived.push({
        id: evt.id,
        role: 'user',
        author: 'Developer Feedback',
        text: evt.data?.feedback || evt.message,
        variant: '',
        time: new Date(evt.timestamp).toLocaleTimeString(),
      });
    } else if (evt.type === 'DEVELOPER_APPROVED') {
      derived.push({
        id: evt.id,
        role: 'assistant',
        author: 'ModelMESH',
        text: 'Approved! Shared /project repository finalized.',
        variant: '',
        time: new Date(evt.timestamp).toLocaleTimeString(),
      });
    }
  }
  chatMessages = derived;
}

function recordCurrentRunToHistory() {
  const state = currentData.state;
  if (!state || !state.goal) return;
  if ((currentData.logs || []).length <= 2) return;

  const id = activeHistoryId || `run_${Date.now()}`;
  activeHistoryId = id;
  const entry = {
    id,
    goal: state.goal,
    status: state.status,
    timestamp: new Date().toISOString(),
    summary: currentData.verificationSummary,
    state,
    logs: currentData.logs.slice(-80),
  };

  const idx = sessionHistory.findIndex((h) => h.id === id);
  if (idx >= 0) sessionHistory[idx] = entry;
  else sessionHistory.unshift(entry);

  saveHistory();
  renderHistory();
}

async function refreshAll() {
  try {
    const [stateRes, logsRes, modelsRes, credRes] = await Promise.all([
      api('/api/state'),
      api('/api/logs'),
      api('/api/models'),
      api('/api/credentials'),
    ]);
    $('backend-offline-banner')?.classList.add('hidden');
    currentData = {
      state: stateRes.state,
      readme: stateRes.readme,
      files: stateRes.files,
      utilization: stateRes.utilization,
      verificationSummary: stateRes.verificationSummary,
      isRunning: stateRes.isRunning,
      isPaused: Boolean(stateRes.isPaused),
      logs: logsRes.logs,
      apiUsageTimeline: stateRes.apiUsageTimeline || logsRes.apiUsageTimeline || [],
      models: modelsRes.models,
      credentials: credRes,
    };
    if (logsRes.logs.some((l) => l.type === 'ORCHESTRATOR_STARTED')) {
      syncChatFromLogs(logsRes.logs);
    }
    renderAll();
  } catch (err) {
    $('backend-offline-banner')?.classList.remove('hidden');
    $('sse-badge').textContent = 'Backend Offline';
    $('sse-badge').className = 'pill pill-danger';
    console.warn('Failed to reach orchestrator backend:', err.message);
  }
}

function renderAll() {
  renderTopbar();
  renderChatArea();
  renderHistory();
  renderCompletedWindow();
  renderOrchestrationTree();
  renderKeyUsageGraph();
  renderTimeline();
  renderTaskGraph();
  renderModelsAndUtilization();
  renderStatePanel();
}

function renderTopbar() {
  const status = currentData.state?.status || 'initialized';
  const badge = $('pipeline-badge');
  badge.textContent = status.replaceAll('_', ' ');
  badge.className = `pill ${statusPillClass(status)}`;

  const execBtn = $('execute-btn');
  const pauseBtn = $('pause-btn');
  const stopBtn = $('stop-btn');
  execBtn.disabled = Boolean(currentData.isRunning);
  $('execute-btn-icon').textContent = currentData.isPaused ? '⏸' : currentData.isRunning ? '•••' : '▶';
  if (stopBtn) stopBtn.classList.toggle('hidden', !currentData.isRunning);
  if (pauseBtn) {
    pauseBtn.classList.toggle('hidden', !currentData.isRunning);
    pauseBtn.textContent = currentData.isPaused ? '▶ Resume' : '⏸ Pause';
    pauseBtn.className = currentData.isPaused ? 'btn btn-warn btn-xs' : 'btn btn-glass btn-xs';
  }

  const hint = $('composer-mode-hint');
  if (currentData.isPaused) {
    hint.textContent = 'Mode: Paused — click ▶ Resume or ■ Stop';
  } else if (status === 'ready_for_review' && chatMessages.length > 0) {
    hint.textContent = 'Mode: Type feedback to Send Back (or click + New Session)';
  } else if (currentData.isRunning) {
    hint.textContent = 'Mode: Orchestrator running in /project...';
  } else {
    hint.textContent = 'Mode: Press Enter or ▶ to run ModelMESH';
  }

  const labelEl = $('connect-models-label');
  if (labelEl && currentData.credentials) {
    const { providers, googleUser } = currentData.credentials;
    const liveCount = ['ollama', 'gemini', 'openai', 'anthropic'].filter(
      (p) => providers?.[p]?.configured
    ).length;
    if (googleUser?.connected) {
      labelEl.textContent = `${googleUser.email} (${liveCount}/4 Live)`;
    } else if (liveCount > 0) {
      labelEl.textContent = `Models Connected (${liveCount}/4 Live)`;
    } else {
      labelEl.textContent = 'Connect Models (Sandbox)';
    }
  }
}

function renderChatArea() {
  const hero = $('welcome-hero');
  const feed = $('chat-feed');

  if (chatMessages.length === 0) {
    hero.classList.remove('hidden');
    feed.classList.add('hidden');
    return;
  }

  hero.classList.add('hidden');
  feed.classList.remove('hidden');

  feed.innerHTML = chatMessages
    .map(
      (m) => `
      <div class="chat-msg ${escapeHtml(m.role)} ${escapeHtml(m.variant)}">
        <div class="chat-msg-head">
          <strong>${escapeHtml(m.author)}</strong>
          <span>${escapeHtml(m.time)}</span>
        </div>
        <div style="white-space: pre-wrap;">${escapeHtml(m.text)}</div>
      </div>`
    )
    .join('');

  feed.scrollTop = feed.scrollHeight;
}

function renderHistory() {
  $('history-count').textContent = String(sessionHistory.length);
  const listEl = $('history-list');
  if (sessionHistory.length === 0) {
    listEl.innerHTML = '<div class="history-empty">No past runs yet</div>';
    return;
  }

  listEl.innerHTML = sessionHistory
    .map(
      (item) => `
      <button class="history-item ${item.id === activeHistoryId ? 'active' : ''}" data-hid="${escapeHtml(item.id)}">
        <div class="history-item-title">${escapeHtml(item.goal)}</div>
        <div class="history-item-meta">
          <span>${escapeHtml((item.status || '').replaceAll('_', ' '))}</span>
          <span>${new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
        </div>
      </button>`
    )
    .join('');

  listEl.querySelectorAll('.history-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = sessionHistory.find((h) => h.id === btn.dataset.hid);
      if (!found) return;
      activeHistoryId = found.id;
      currentData.state = found.state;
      currentData.logs = found.logs || [];
      currentData.verificationSummary = found.summary;
      syncChatFromLogs(currentData.logs);
      renderAll();
    });
  });
}

function renderCompletedWindow() {
  const state = currentData.state;
  const summary = currentData.verificationSummary;
  const popup = $('completed-popup-window');
  const banner = $('verification-banner');
  const pill = $('verification-status-pill');
  const title = $('completed-window-title');
  const emptyNote = $('completed-empty-note');
  const checklist = $('completed-list-preview');

  const completed = state?.completed || [];
  if (completed.length > 0) {
    emptyNote.classList.add('hidden');
    checklist.innerHTML = completed
      .map((item) => `<div class="completed-item"><span>✓</span><span>${escapeHtml(item)}</span></div>`)
      .join('');
  } else {
    emptyNote.classList.remove('hidden');
    checklist.innerHTML = '';
  }

  const status = state?.status;
  popup.classList.toggle('review-ready', status === 'ready_for_review');
  popup.classList.toggle('approved', status === 'approved');

  if (!summary || !['ready_for_review', 'approved', 'changes_requested'].includes(status)) {
    banner.classList.add('hidden');
    pill.textContent = status === 'running' ? 'IN PROGRESS' : 'PENDING';
    pill.className = `pill ${status === 'running' ? 'pill-info' : 'pill-neutral'}`;
    title.textContent = 'Completed & Review';
    return;
  }

  banner.classList.remove('hidden');
  if (status === 'approved') {
    title.textContent = 'Project Approved';
    pill.textContent = 'APPROVED';
    pill.className = 'pill pill-success';
  } else if (status === 'changes_requested') {
    title.textContent = 'Revising Feedback';
    pill.textContent = 'IN REVISION';
    pill.className = 'pill pill-info';
  } else {
    title.textContent = 'Project Ready for Review';
    pill.textContent = 'REVIEW GATE';
    pill.className = 'pill pill-warn';
  }

  const activeModelsTitle = (summary.activeModels || []).join(', ') || 'None';
  const metrics = [
    ['Tasks', `${summary.tasksCompleted}/${summary.totalTasks}`],
    ['Tests', `${summary.testsPassed}/${summary.testsTotal}`],
    ['Models Used', `${summary.modelsUsed}${summary.activeModels?.length ? ` (${summary.activeModels.join(', ')})` : ''}`],
    ['Escalations', summary.escalations],
    ['Failures', summary.failedAttempts],
    ['Hallucinations', summary.hallucinationsCaught],
    ['Delegated', summary.delegations],
    ['Warnings', summary.unresolvedWarnings],
  ];

  $('verification-metrics').innerHTML = metrics
    .map(
      ([label, val]) => `
      <div class="metric-box" title="${escapeHtml(label === 'Models Used' ? activeModelsTitle : val)}">
        <div class="metric-label">${escapeHtml(label)}</div>
        <div class="metric-value" style="${label === 'Models Used' ? 'font-size:0.78rem; line-height:1.2;' : ''}">${escapeHtml(val)}</div>
      </div>`
    )
    .join('');

  $('approve-btn').disabled = status === 'approved';
}

function renderOrchestrationTree() {
  const container = $('orchestration-tree');
  const logs = currentData.logs || [];
  if (logs.length === 0) {
    container.innerHTML = '<div class="empty-state">Waiting for orchestrator run...</div>';
    return;
  }

  const lines = ['<div><strong>USER</strong> → <strong>ORCHESTRATOR</strong></div>'];

  for (const evt of logs) {
    if (evt.type === 'TASK_ASSIGNED') {
      lines.push(
        `<div> ├── <strong>${escapeHtml(evt.data.taskId)}</strong> → ${escapeHtml(evt.data.modelName)} <span class="muted">[${escapeHtml(evt.data.tier)}, #${evt.data.attempt}]</span></div>`
      );
    } else if (evt.type === 'HALLUCINATION_DETECTED') {
      lines.push(`<div class="tree-node-fail"> │    └── ⚠ HALLUCINATION OVERRIDE</div>`);
    } else if (evt.type === 'VERIFICATION_FAILED') {
      lines.push(
        `<div class="tree-node-fail"> │    └── ✗ tests failed (${escapeHtml(evt.data.tests?.failed ?? '?')})</div>`
      );
    } else if (evt.type === 'ESCALATION') {
      lines.push(
        `<div class="tree-node-esc"> │    └── ⬆ ${escapeHtml(evt.data.fromModel)} → ${escapeHtml(evt.data.toModel)}</div>`
      );
    } else if (evt.type === 'VERIFICATION_PASSED') {
      lines.push(
        `<div class="tree-node-ok"> │    └── ✓ verified (${escapeHtml(evt.data.tests?.passed)}/${escapeHtml(evt.data.tests?.total)} passed)</div>`
      );
    } else if (evt.type === 'DELEGATION_REQUESTED') {
      lines.push(
        `<div class="tree-node-del"> │    └── ↳ delegated ${escapeHtml(evt.data.childTaskId)} → ${escapeHtml(evt.data.toModel)}</div>`
      );
    } else if (evt.type === 'DELEGATION_COMPLETED') {
      lines.push(`<div class="tree-node-ok"> │         └── ✓ delegated subtask verified</div>`);
    } else if (evt.type === 'API_KEY_SWITCH') {
      lines.push(`<div class="tree-node-warn"> │    └── ⚡ ${escapeHtml(evt.message)}</div>`);
    } else if (evt.type === 'READY_FOR_REVIEW') {
      lines.push(`<div class="tree-node-warn"> └── ⚑ READY FOR DEVELOPER REVIEW</div>`);
    } else if (evt.type === 'DEVELOPER_APPROVED') {
      lines.push(`<div class="tree-node-ok"> └── ✓ DEVELOPER APPROVED</div>`);
    } else if (evt.type === 'DEVELOPER_SENT_BACK') {
      lines.push(`<div class="tree-node-warn"> └── ↺ SENT BACK: "${escapeHtml(evt.data.feedback)}"</div>`);
    }
  }

  container.innerHTML = lines.join('');
  container.scrollTop = container.scrollHeight;
}

function renderKeyUsageGraph() {
  const timeline = currentData.apiUsageTimeline || [];
  const countEl = $('key-graph-count');
  const wrap = $('key-graph-svg-wrap');
  const ledger = $('key-ledger-list');
  if (!wrap || !ledger) return;

  countEl.textContent = `${timeline.length} call${timeline.length === 1 ? '' : 's'}`;
  if (timeline.length === 0) {
    wrap.innerHTML =
      '<div class="empty-state">Run the orchestrator to view when each API key was used and any automatic failover switches.</div>';
    ledger.innerHTML = '';
    return;
  }

  const lanes = [
    { key: 'ollama', label: 'Ollama' },
    { key: 'gemini', label: 'Gemini' },
    { key: 'openai', label: 'OpenAI' },
    { key: 'anthropic', label: 'Anthropic' },
  ];
  const leftPad = 78;
  const stepX = 56;
  const rowH = 38;
  const topPad = 18;
  const width = Math.max(360, leftPad + timeline.length * stepX + 30);
  const height = topPad + lanes.length * rowH + 26;

  const points = timeline.map((item, idx) => {
    const laneIdx = Math.max(
      0,
      lanes.findIndex((l) => l.key === item.provider)
    );
    const x = leftPad + idx * stepX + 20;
    const y = topPad + laneIdx * rowH + rowH / 2;
    return { item, x, y };
  });

  const laneLines = lanes
    .map((lane, idx) => {
      const y = topPad + idx * rowH + rowH / 2;
      return `
        <text x="6" y="${y + 4}" fill="#93a1ba" font-size="11" font-family="ui-monospace, monospace">${escapeHtml(lane.label)}</text>
        <line x1="${leftPad}" y1="${y}" x2="${width - 12}" y2="${y}" stroke="rgba(255,255,255,0.08)" stroke-dasharray="3 3" />
      `;
    })
    .join('');

  const connectors = points
    .slice(1)
    .map((pt, i) => {
      const prev = points[i];
      const isSwitch = prev.item.outcome === 'quota_exhausted';
      const stroke = isSwitch ? '#fbbf24' : 'rgba(96, 165, 250, 0.55)';
      const dash = isSwitch ? 'stroke-dasharray="4 3"' : '';
      return `<line x1="${prev.x}" y1="${prev.y}" x2="${pt.x}" y2="${pt.y}" stroke="${stroke}" stroke-width="2" ${dash} />`;
    })
    .join('');

  const nodes = points
    .map(({ item, x, y }) => {
      let fill = '#60a5fa';
      if (item.outcome === 'verified_pass') fill = '#34d399';
      else if (item.outcome === 'quota_exhausted') fill = '#fbbf24';
      else if (['verified_fail', 'hallucination_overridden', 'error'].includes(item.outcome))
        fill = '#f87171';

      const timeStr = new Date(item.timestamp).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      const tip = `#${item.seq} ${timeStr} | ${item.taskId} | ${item.modelName} (${item.keyLabel}) | ${item.outcome} | ${item.tokensUsed} tok`;

      return `
        <g>
          <circle cx="${x}" cy="${y}" r="7" fill="${fill}" stroke="#0b0f18" stroke-width="2">
            <title>${escapeHtml(tip)}</title>
          </circle>
          <text x="${x}" y="${height - 6}" text-anchor="middle" fill="#93a1ba" font-size="9" font-family="ui-monospace, monospace">#${item.seq}</text>
          <text x="${x}" y="${y - 11}" text-anchor="middle" fill="#cbd5e1" font-size="9" font-family="ui-monospace, monospace">${escapeHtml(item.taskId)}</text>
        </g>
      `;
    })
    .join('');

  wrap.innerHTML = `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">${laneLines}${connectors}${nodes}</svg>`;

  ledger.innerHTML = [...timeline]
    .reverse()
    .map((item) => {
      const timeStr = new Date(item.timestamp).toLocaleTimeString();
      const badgeCls =
        item.outcome === 'verified_pass'
          ? 'pill-success'
          : item.outcome === 'quota_exhausted'
            ? 'pill-warn'
            : 'pill-danger';
      return `
        <div class="key-ledger-row outcome-${escapeHtml(item.outcome)}">
          <div class="key-ledger-top">
            <span><strong>#${item.seq}</strong> · <code>${escapeHtml(item.taskId)}</code> · ${escapeHtml(item.modelName)}</span>
            <span class="pill ${badgeCls}">${escapeHtml(item.outcome.replaceAll('_', ' '))}</span>
          </div>
          <div class="muted">
            Key: <code>${escapeHtml(item.keyLabel)}</code> (${escapeHtml(item.authType)}) · ${item.tokensUsed} tok · ${item.durationMs}ms · ${escapeHtml(timeStr)}
          </div>
          ${item.switchedTo ? `<div style="color:#fde68a;">⚡ Auto-switched to <strong>${escapeHtml(item.switchedTo)}</strong></div>` : ''}
        </div>
      `;
    })
    .join('');
}

function renderTimeline() {
  const logs = currentData.logs || [];
  $('log-count').textContent = `${logs.length} events`;

  const html = [...logs]
    .reverse()
    .map((evt) => {
      const time = new Date(evt.timestamp).toLocaleTimeString();
      let detail = '';
      if (evt.data?.routingReason) {
        detail = `Router: ${evt.data.routingReason}`;
      } else if (evt.data?.structuredResult) {
        detail = JSON.stringify(evt.data.structuredResult, null, 2);
      } else if (evt.data?.output) {
        detail = evt.data.output;
      }

      return `
        <div class="log-item type-${escapeHtml(evt.type)}">
          <div class="log-head">
            <strong>${escapeHtml(evt.type)}</strong>
            <span>${escapeHtml(time)}</span>
          </div>
          <div>${escapeHtml(evt.message)}</div>
          ${detail ? `<pre class="log-details">${escapeHtml(detail)}</pre>` : ''}
        </div>
      `;
    })
    .join('');

  $('timeline-list').innerHTML = html;
}

function renderTaskGraph() {
  const tasks = currentData.state?.tasks || [];
  const completedCount = tasks.filter((t) => t.status === 'completed').length;
  $('task-counter').textContent = `${completedCount} / ${tasks.length} done`;

  $('task-graph').innerHTML = tasks
    .map((t) => {
      const isChild = Boolean(t.parentTaskId);
      return `
        <div class="task-node ${isChild ? 'delegated' : ''}">
          <div class="task-node-top">
            <span class="task-id">${isChild ? '↳ ' : ''}${escapeHtml(t.id)}</span>
            <span class="pill ${statusPillClass(t.status)}">${escapeHtml(t.status)}</span>
          </div>
          <div>${escapeHtml(t.description)}</div>
          <div class="task-meta">
            <span>Complexity: <strong>${escapeHtml(t.complexity)}</strong></span>
            <span>Risk: <strong>${escapeHtml(t.securityRisk)}</strong></span>
            <span>Model: <strong>${escapeHtml(t.model || 'unassigned')}</strong></span>
            <span>Attempts: <strong>${escapeHtml(t.attempts)}</strong></span>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderModelsAndUtilization() {
  const util = currentData.utilization;
  const models = currentData.models || [];

  if (util) {
    $('total-calls-label').textContent = `${util.totalCalls} calls`;
    const rows = [
      ['Cheap / Lower (Ollama / Gemini Flash)', util.tiers.cheap, 'fill-cheap'],
      ['Medium (GPT-4o)', util.tiers.medium, 'fill-medium'],
      ['Strong (Claude Sonnet 4)', util.tiers.strong, 'fill-strong'],
    ];

    $('tier-utilization').innerHTML = rows
      .map(
        ([label, info, cls]) => `
        <div class="bar-row">
          <div class="bar-label">
            <span>${escapeHtml(label)}</span>
            <span>${info.calls} (${info.percent}%) · ${info.tokens} tok</span>
          </div>
          <div class="bar-track">
            <div class="bar-fill ${cls}" style="width: ${info.percent}%"></div>
          </div>
        </div>`
      )
      .join('');
  }

  $('model-roster').innerHTML = models
    .map(
      (m) => `
      <div class="model-card">
        <div class="model-card-top">
          <strong>${escapeHtml(m.displayName)}</strong>
          <span class="pill ${m.stats.billingBlocked ? 'pill-danger' : m.stats.status === 'working' ? 'pill-info' : 'pill-neutral'}">${m.stats.billingBlocked ? 'No Credits' : escapeHtml(m.stats.status)}</span>
        </div>
        <div class="muted">${escapeHtml(m.role)} · ${m.liveApiConfigured ? 'Live Connected' : 'Sandbox'}</div>
        <div class="muted">Calls: ${m.stats.calls} · Success: ${m.stats.successRate}% · Est. $${m.stats.estimatedCostUsd}</div>
      </div>`
    )
    .join('');
}

function renderStatePanel() {
  const state = currentData.state;
  if (!state) return;

  const totalTasks = Math.max(1, state.tasks.length);
  const completedPct = Math.round((state.completed.length / totalTasks) * 100);
  const testTotal = Math.max(1, state.last_test_summary?.total || 0);
  const testPct = state.last_test_summary?.total
    ? Math.round((state.last_test_summary.passed / testTotal) * 100)
    : 0;
  const failPct = Math.min(100, state.failed_attempts.length * 25);
  const escPct = Math.min(100, state.escalations.length * 33);

  const bars = [
    ['Completed', `${state.completed.length}/${state.tasks.length}`, completedPct, 'fill-cheap'],
    [
      'Tests Passing',
      `${state.last_test_summary?.passed ?? 0}/${state.last_test_summary?.total ?? 0}`,
      testPct,
      'fill-medium',
    ],
    ['Escalations', `${state.escalations.length}`, escPct, 'fill-strong'],
    ['Failures / Overrides', `${state.failed_attempts.length}`, failPct, 'fill-danger'],
  ];

  $('state-bars').innerHTML = bars
    .map(
      ([label, right, pct, cls]) => `
      <div class="bar-row">
        <div class="bar-label">
          <span>${escapeHtml(label)}</span>
          <span>${escapeHtml(right)}</span>
        </div>
        <div class="bar-track">
          <div class="bar-fill ${cls}" style="width: ${pct}%"></div>
        </div>
      </div>`
    )
    .join('');

  $('workspace-files').innerHTML = (currentData.files || [])
    .map(
      (f) => `
      <li class="file-item" data-path="${escapeHtml(f)}">
        <span>${escapeHtml(f)}</span>
        <span class="muted">View</span>
      </li>`
    )
    .join('');

  document.querySelectorAll('.file-item').forEach((el) => {
    el.addEventListener('click', () => openCodeModal(el.dataset.path));
  });

  $('state-json-pre').textContent = JSON.stringify(state, null, 2);
  $('readme-pre').textContent = currentData.readme || '';
}

function activateTab(tabId) {
  document.querySelectorAll('.tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tabId);
  });
  document.querySelectorAll('.tab-pane').forEach((p) => {
    p.classList.toggle('active', p.id === `tab-${tabId}`);
  });
  $('live-popup-window').classList.remove('hidden');
}

async function openCodeModal(initialPath = null) {
  const files = currentData.files || [];
  const target = initialPath || files.find((f) => f.startsWith('src/')) || files[0];
  $('modal-title').textContent = 'Shared Workspace Code (/project)';

  const options = files
    .map(
      (f) =>
        `<option value="${escapeHtml(f)}" ${f === target ? 'selected' : ''}>${escapeHtml(f)}</option>`
    )
    .join('');

  $('modal-body').innerHTML = `
    <div style="display:flex; flex-direction:column; gap:6px;">
      <label for="modal-file-select" class="muted">Select File in /project</label>
      <select id="modal-file-select">${options}</select>
    </div>
    <pre id="modal-code-pre" class="code-viewer" style="max-height:58vh;">Loading...</pre>
  `;
  $('modal-overlay').classList.remove('hidden');

  const loadFile = async (p) => {
    const res = await api(`/api/file?path=${encodeURIComponent(p)}`);
    $('modal-code-pre').textContent = res.content;
  };

  if (target) await loadFile(target);
  $('modal-file-select').addEventListener('change', (e) => loadFile(e.target.value));
}

async function openDiffModal() {
  $('modal-title').textContent = 'Workspace Changes & Model Attribution';
  $('modal-body').innerHTML = '<div class="muted">Loading workspace diffs...</div>';
  $('modal-overlay').classList.remove('hidden');

  const data = await api('/api/diff');
  const diffsHtml =
    data.diffs.length === 0
      ? '<div class="muted">No code modifications yet.</div>'
      : data.diffs
          .map(
            (d) => `
        <div class="diff-block">
          <div class="diff-header">
            <strong>${escapeHtml(d.path)}</strong>
            <span class="pill pill-info">${escapeHtml(d.status)}</span>
          </div>
          <pre class="diff-pre">${escapeHtml(d.patch)}</pre>
        </div>`
          )
          .join('');

  $('modal-body').innerHTML = diffsHtml;
}

async function openFinalProductModal() {
  $('modal-title').textContent = 'Final Product Terminal & Live Preview (/project)';
  $('modal-body').innerHTML = '<div class="muted">Inspecting final product in /project...</div>';
  $('modal-overlay').classList.remove('hidden');

  const product = await api('/api/product');
  const hasPreview = Boolean(product.previewUrl);
  const fullPreviewUrl = hasPreview ? `${API_BASE}${product.previewUrl}` : '';
  const entryScript = product.entryScripts?.[0] || 'src/index.js';

  const previewHtml = hasPreview
    ? `
      <div class="product-pane">
        <div class="sub-header-row" style="margin:0;">
          <span>Live Product Preview (${escapeHtml(product.preferredHtml)})</span>
          <div style="display:flex; gap:6px;">
            <button id="reload-preview-btn" class="btn btn-glass btn-xs">Reload</button>
            <a class="btn btn-glass btn-xs" href="${escapeHtml(fullPreviewUrl)}" target="_blank" rel="noreferrer" style="text-decoration:none;">Open Tab ↗</a>
          </div>
        </div>
        <iframe id="product-preview-iframe" class="product-iframe" src="${escapeHtml(fullPreviewUrl)}"></iframe>
      </div>
    `
    : '';

  const quickButtons = [
    ['npm test', 'npm test'],
    [`node ${entryScript}`, `node ${entryScript}`],
    ['ls -la src tests', 'ls -la && ls -la src tests'],
    ['cat README.md', 'cat README.md'],
  ]
    .map(
      ([label, cmd]) =>
        `<button class="btn btn-glass btn-xs product-quick-btn" data-cmd="${escapeHtml(cmd)}">▶ ${escapeHtml(label)}</button>`
    )
    .join('');

  $('modal-body').innerHTML = `
    <div class="muted">
      Shared Workspace: <code>${escapeHtml(product.projectDir)}</code> · Files: <strong>${product.files.length}</strong> · Goal: ${escapeHtml(product.state?.goal || 'N/A')}
    </div>
    <div class="product-split ${hasPreview ? 'has-preview' : ''}">
      ${previewHtml}
      <div class="product-pane">
        <div class="sub-header-row" style="margin:0;">
          <span>Final Product Terminal (<code>/project</code>)</span>
          <span class="pill pill-success">${escapeHtml(product.state?.status || 'ready')}</span>
        </div>
        <div class="terminal-quick-cmds">${quickButtons}</div>
        <div class="terminal-input-row">
          <input id="product-term-input" type="text" placeholder="Run command in /project (e.g. npm test, node src/index.js)..." />
          <button id="product-term-run-btn" class="btn btn-primary btn-xs">Run</button>
        </div>
        <pre id="product-term-output" class="code-viewer product-term-output">$ cd /project</pre>
      </div>
    </div>
  `;

  const runInProductTerminal = async (cmd) => {
    const clean = String(cmd || '').trim();
    if (!clean) return;
    const outEl = $('product-term-output');
    outEl.textContent += `\n\n$ /project > ${clean}\nRunning...`;
    outEl.scrollTop = outEl.scrollHeight;
    try {
      const res = await api('/api/terminal/exec', {
        method: 'POST',
        body: JSON.stringify({ command: clean, cwdMode: 'project' }),
      });
      const { stdout, stderr, exitCode } = res.result;
      const body = [stdout, stderr].filter(Boolean).join('\n').trim() || '(no output)';
      outEl.textContent += `\n${body}\n[exit ${exitCode}]`;
      outEl.scrollTop = outEl.scrollHeight;
    } catch (err) {
      outEl.textContent += `\nError: ${err.message}`;
    }
  };

  $('reload-preview-btn')?.addEventListener('click', () => {
    const frame = $('product-preview-iframe');
    if (frame) frame.src = `${fullPreviewUrl}?t=${Date.now()}`;
  });

  document.querySelectorAll('.product-quick-btn').forEach((btn) => {
    btn.addEventListener('click', () => runInProductTerminal(btn.dataset.cmd));
  });

  $('product-term-run-btn')?.addEventListener('click', () => {
    runInProductTerminal($('product-term-input').value);
    $('product-term-input').value = '';
  });

  $('product-term-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      runInProductTerminal($('product-term-input').value);
      $('product-term-input').value = '';
    }
  });

  // Immediately run `npm test` in /project so the final product verification output is visible
  await runInProductTerminal('npm test');
}

async function loadGoogleIdentityScript() {
  if (window.google?.accounts?.oauth2) return;
  await new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-gsi="1"]');
    if (existing) {
      existing.addEventListener('load', resolve, { once: true });
      existing.addEventListener('error', reject, { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.dataset.gsi = '1';
    script.onload = resolve;
    script.onerror = () => reject(new Error('Failed to load Google Identity Services script'));
    document.head.appendChild(script);
  });
}

async function openConnectModelsModal() {
  const creds = await api('/api/credentials');
  currentData.credentials = creds;
  renderTopbar();

  $('modal-title').textContent = 'Connect AI Models, Google Account & Ollama';
  const originHint = window.location.origin;

  const googleSection = creds.googleUser?.connected
    ? `
      <div class="google-profile-chip">
        <div class="google-profile-info">
          ${creds.googleUser.picture ? `<img class="google-avatar" src="${escapeHtml(creds.googleUser.picture)}" alt="" />` : ''}
          <div>
            <strong>${escapeHtml(creds.googleUser.name || creds.googleUser.email)}</strong>
            <div class="muted">${escapeHtml(creds.googleUser.email)} · Gemini OAuth Active</div>
          </div>
        </div>
        <button id="google-signout-btn" class="btn btn-glass btn-sm">Sign Out</button>
      </div>
    `
    : `
      <div class="muted">
        Sign in with Google OAuth 2.0 for Gemini (authorized JS origin: <code>${escapeHtml(originHint)}</code>), or configure Ollama / BYOK keys below.
      </div>
      <div class="cred-row" style="grid-template-columns: 1fr auto auto;">
        <input id="google-client-id-input" type="text" placeholder="Google OAuth Client ID (e.g. 123456-abc.apps.googleusercontent.com)" value="${escapeHtml(creds.googleClientId || '')}" />
        <button id="save-client-id-btn" class="btn btn-glass btn-sm">Save Client ID</button>
        <button id="google-signin-btn" class="btn btn-primary btn-sm">Sign in with Google</button>
      </div>
    `;

  const providerRows = [
    ['gemini', 'Gemini (Cheap)', 'GEMINI_API_KEY (aistudio.google.com)'],
    ['openai', 'OpenAI (Medium)', 'OPENAI_API_KEY (sk-...)'],
    ['anthropic', 'Anthropic (Strong)', 'ANTHROPIC_API_KEY (sk-ant-...)'],
  ]
    .map(([key, label, placeholder]) => {
      const info = creds.providers?.[key] || {};
      const statusText = info.configured ? `Connected (${info.masked})` : 'Sandbox Mode';
      const statusCls = info.configured ? 'pill-success' : 'pill-neutral';
      return `
        <div class="cred-row">
          <div>
            <strong>${escapeHtml(label)}</strong>
            <div><span class="pill ${statusCls}" style="margin-top:4px">${escapeHtml(statusText)}</span></div>
          </div>
          <input id="key-${key}" type="password" placeholder="${escapeHtml(placeholder)}" autocomplete="off" />
          <button class="btn btn-glass btn-sm test-key-btn" data-provider="${key}">Test</button>
          <button class="btn btn-glass btn-sm clear-key-btn" data-provider="${key}">Clear</button>
        </div>
      `;
    })
    .join('');

  const ollamaCfg = creds.ollama || {
    mode: 'local',
    host: 'http://127.0.0.1:11434',
    model: 'qwen2.5-coder:7b',
    enabled: false,
  };
  const ollamaStatus = creds.providers?.ollama || {};

  $('modal-body').innerHTML = `
    <div class="cred-section">
      <h4>1. Google Account OAuth (Gemini)</h4>
      ${googleSection}
    </div>
    <div class="cred-section">
      <h4>2. Ollama — Local Terminal &amp; Ollama Cloud Models (Lower Tasks)</h4>
      <div class="muted">
        Route lower-complexity coding, scaffolding, and cleanup to local terminal Ollama (<code>$0</code>) or <strong>Ollama Cloud</strong> (<code>qwen3-coder:480b-cloud</code>, <code>deepseek-v3.1:671b-cloud</code>).
        <span class="pill ${ollamaStatus.configured ? 'pill-success' : 'pill-neutral'}" style="margin-left:6px">${ollamaStatus.configured ? escapeHtml(ollamaStatus.masked) : 'Inactive'}</span>
      </div>
      <div class="cred-row" style="grid-template-columns: 150px 1fr 1fr;">
        <select id="ollama-mode-select">
          <option value="local" ${ollamaCfg.mode === 'local' ? 'selected' : ''}>Local Terminal</option>
          <option value="cloud" ${ollamaCfg.mode === 'cloud' ? 'selected' : ''}>Ollama Cloud</option>
        </select>
        <input id="ollama-host-input" type="text" placeholder="Host (http://127.0.0.1:11434)" value="${escapeHtml(ollamaCfg.host || 'http://127.0.0.1:11434')}" />
        <input id="ollama-model-input" type="text" list="ollama-model-presets" placeholder="Model tag (e.g. qwen2.5-coder:7b)" value="${escapeHtml(ollamaCfg.model || 'qwen2.5-coder:7b')}" />
        <datalist id="ollama-model-presets">
          <option value="qwen2.5-coder:7b"></option>
          <option value="llama3.2"></option>
          <option value="deepseek-coder-v2"></option>
          <option value="qwen3-coder:480b-cloud"></option>
          <option value="deepseek-v3.1:671b-cloud"></option>
          <option value="gpt-oss:120b-cloud"></option>
        </datalist>
      </div>
      <div class="cred-row" style="grid-template-columns: 1fr auto auto auto;">
        <input id="ollama-key-input" type="password" placeholder="OLLAMA_API_KEY (required only for Ollama Cloud)" autocomplete="off" />
        <button id="ollama-detect-btn" class="btn btn-glass btn-sm">Detect Local</button>
        <button id="ollama-test-btn" class="btn btn-glass btn-sm">Test Ollama</button>
        <button id="ollama-save-btn" class="btn btn-primary btn-sm">Enable &amp; Save</button>
      </div>
      <div id="ollama-detected-list" class="muted"></div>
    </div>
    <div class="cred-section">
      <h4>3. Cloud Provider API Keys (BYOK)</h4>
      ${providerRows}
      <div class="verification-btns" style="justify-content: space-between; align-items: center; margin-top: 4px;">
        <label class="checkbox-inline">
          <input id="persist-keys-checkbox" type="checkbox" checked />
          <span>Save locally to <code>.env.local</code></span>
        </label>
        <div style="display:flex; gap:8px;">
          <button id="ollama-disable-btn" class="btn btn-glass btn-sm">Disable Ollama</button>
          <button id="save-keys-btn" class="btn btn-primary btn-sm">Save API Keys</button>
        </div>
      </div>
      <div id="cred-status-msg" class="muted"></div>
    </div>
  `;

  $('modal-overlay').classList.remove('hidden');

  const setMsg = (text, isError = false) => {
    const el = $('cred-status-msg');
    if (!el) return;
    el.textContent = text;
    el.style.color = isError ? '#fca5a5' : '#6ee7b7';
  };

  $('save-keys-btn')?.addEventListener('click', async () => {
    try {
      const payload = {
        geminiApiKey: $('key-gemini').value,
        openaiApiKey: $('key-openai').value,
        anthropicApiKey: $('key-anthropic').value,
        persist: $('persist-keys-checkbox').checked,
      };
      await api('/api/credentials', { method: 'POST', body: JSON.stringify(payload) });
      await refreshAll();
      await openConnectModelsModal();
      setMsg('Saved API keys and updated live adapters.');
    } catch (err) {
      setMsg(err.message, true);
    }
  });

  document.querySelectorAll('.test-key-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const provider = btn.dataset.provider;
      const inlineKey = $(`key-${provider}`)?.value?.trim() || '';
      setMsg(`Testing ${provider}...`);
      try {
        const res = await api('/api/credentials/test', {
          method: 'POST',
          body: JSON.stringify({ provider, apiKey: inlineKey }),
        });
        // Auto-save valid inline key so user doesn't have to click Save separately
        if (inlineKey) {
          const savePayload = { persist: $('persist-keys-checkbox').checked };
          if (provider === 'gemini') savePayload.geminiApiKey = inlineKey;
          if (provider === 'openai') savePayload.openaiApiKey = inlineKey;
          if (provider === 'anthropic') savePayload.anthropicApiKey = inlineKey;
          await api('/api/credentials', { method: 'POST', body: JSON.stringify(savePayload) });
          await refreshAll();
          await openConnectModelsModal();
        }
        setMsg(res.message || 'Connected!');
      } catch (e) {
        setMsg(e.message, true);
      }
    });
  });

  document.querySelectorAll('.clear-key-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const provider = btn.dataset.provider;
      await api('/api/credentials/disconnect', {
        method: 'POST',
        body: JSON.stringify({ target: provider, persist: true }),
      });
      await refreshAll();
      await openConnectModelsModal();
      setMsg(`Cleared ${provider} credentials.`);
    });
  });

  $('save-client-id-btn')?.addEventListener('click', async () => {
    const googleClientId = $('google-client-id-input').value.trim();
    if (!googleClientId) return setMsg('Enter a Google OAuth Client ID first.', true);
    await api('/api/credentials', {
      method: 'POST',
      body: JSON.stringify({ googleClientId, persist: true }),
    });
    setMsg('Google OAuth Client ID saved.');
  });

  $('google-signin-btn')?.addEventListener('click', async () => {
    const clientId = $('google-client-id-input').value.trim() || creds.googleClientId;
    if (!clientId) return setMsg('Enter & save your Google OAuth Client ID first.', true);
    try {
      setMsg('Opening Google Sign-In...');
      await loadGoogleIdentityScript();
      const tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope:
          'https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/generative-language.retriever',
        callback: async (tokenResp) => {
          if (tokenResp.error || !tokenResp.access_token) {
            setMsg(`Google OAuth error: ${tokenResp.error || 'Cancelled'}`, true);
            return;
          }
          await api('/api/credentials/google-oauth', {
            method: 'POST',
            body: JSON.stringify({
              accessToken: tokenResp.access_token,
              expiresInSec: tokenResp.expires_in || 3600,
            }),
          });
          await refreshAll();
          await openConnectModelsModal();
          setMsg('Signed in with Google and connected Gemini OAuth!');
        },
      });
      tokenClient.requestAccessToken({ prompt: 'consent' });
    } catch (err) {
      setMsg(err.message, true);
    }
  });

  $('google-signout-btn')?.addEventListener('click', async () => {
    await api('/api/credentials/disconnect', {
      method: 'POST',
      body: JSON.stringify({ target: 'google' }),
    });
    await refreshAll();
    await openConnectModelsModal();
  });

  $('ollama-detect-btn')?.addEventListener('click', async () => {
    const res = await api('/api/ollama/status');
    const names = (res.models || []).map((m) => m.name);
    const listEl = $('ollama-detected-list');
    if (!res.daemonRunning && !res.cliInstalled) {
      listEl.textContent =
        'Ollama not detected locally. Install from ollama.com or switch to Ollama Cloud.';
    } else if (names.length === 0) {
      listEl.textContent =
        'Ollama detected — pull a model via >_ Terminal (e.g. "ollama pull qwen2.5-coder:7b").';
    } else {
      listEl.innerHTML = `Detected: ${names
        .map(
          (n) =>
            `<button type="button" class="btn btn-glass btn-xs pick-ollama-model" data-model="${escapeHtml(n)}" style="margin:2px;">${escapeHtml(n)}</button>`
        )
        .join('')}`;
      listEl.querySelectorAll('.pick-ollama-model').forEach((b) => {
        b.addEventListener('click', () => {
          $('ollama-model-input').value = b.dataset.model;
        });
      });
    }
  });

  $('ollama-save-btn')?.addEventListener('click', async () => {
    try {
      await api('/api/credentials', {
        method: 'POST',
        body: JSON.stringify({
          ollamaEnabled: true,
          ollamaMode: $('ollama-mode-select').value,
          ollamaHost: $('ollama-host-input').value,
          ollamaModel: $('ollama-model-input').value,
          ollamaApiKey: $('ollama-key-input').value,
          persist: $('persist-keys-checkbox').checked,
        }),
      });
      await refreshAll();
      await openConnectModelsModal();
      setMsg('Ollama enabled for lower-complexity tasks!');
    } catch (err) {
      setMsg(err.message, true);
    }
  });

  $('ollama-test-btn')?.addEventListener('click', async () => {
    setMsg('Testing Ollama connection...');
    try {
      const res = await api('/api/credentials/test', {
        method: 'POST',
        body: JSON.stringify({
          provider: 'ollama',
          mode: $('ollama-mode-select').value,
          host: $('ollama-host-input').value,
          model: $('ollama-model-input').value,
          apiKey: $('ollama-key-input').value.trim(),
        }),
      });
      setMsg(res.message || 'Ollama connected');
    } catch (e) {
      setMsg(e.message, true);
    }
  });

  $('ollama-disable-btn')?.addEventListener('click', async () => {
    await api('/api/credentials/disconnect', {
      method: 'POST',
      body: JSON.stringify({ target: 'ollama', persist: true }),
    });
    await refreshAll();
    await openConnectModelsModal();
    setMsg('Ollama disabled; cheap tier reverted to Gemini Flash.');
  });
}

// Terminal & Local Ollama Discovery
async function checkLocalOllamaStatus() {
  const pill = $('ollama-local-pill');
  if (!pill) return;
  try {
    const res = await api('/api/ollama/status');
    if (res.daemonRunning) {
      pill.textContent = `Ollama Running (${res.models.length} models)`;
      pill.className = 'pill pill-success';
    } else if (res.cliInstalled) {
      pill.textContent = 'Ollama CLI Ready (Daemon stopped)';
      pill.className = 'pill pill-warn';
    } else {
      pill.textContent = 'Ollama Local Not Found';
      pill.className = 'pill pill-neutral';
    }
  } catch {
    pill.textContent = 'Ollama Unavailable';
    pill.className = 'pill pill-neutral';
  }
}

async function runTerminalCommand(command, cwdMode = null) {
  const cmd = String(command ?? $('terminal-cmd-input').value).trim();
  if (!cmd) return;
  const cwd = cwdMode || $('terminal-cwd-select').value;
  const outEl = $('terminal-output-pre');
  outEl.textContent += `\n\n$ [${cwd === 'project' ? '/project' : '/'}] ${cmd}\nRunning...`;
  outEl.scrollTop = outEl.scrollHeight;

  try {
    const res = await api('/api/terminal/exec', {
      method: 'POST',
      body: JSON.stringify({ command: cmd, cwdMode: cwd }),
    });
    const { stdout, stderr, exitCode } = res.result;
    const body = [stdout, stderr].filter(Boolean).join('\n').trim() || '(no output)';
    outEl.textContent += `\n${body}\n[exit ${exitCode}]`;
    outEl.scrollTop = outEl.scrollHeight;
    if (cmd.startsWith('ollama')) checkLocalOllamaStatus();
  } catch (err) {
    outEl.textContent += `\nError: ${err.message}`;
  }
}

async function startOrResumeFromComposer() {
  const text = $('goal-input').value.trim();
  if (!text || currentData.isRunning) return;

  const status = currentData.state?.status;
  if (status === 'ready_for_review' && chatMessages.length > 0 && text !== currentData.state?.goal) {
    pushChatMessage('user', 'Developer Feedback', text);
    $('goal-input').value = '';
    await api('/api/verify', {
      method: 'POST',
      body: JSON.stringify({ action: 'send_back', feedback: text, async: true }),
    });
    return;
  }

  activeHistoryId = `run_${Date.now()}`;
  const presetVal = $('preset-select').value;
  const forceSandbox = Boolean($('force-sandbox-checkbox')?.checked);

  chatMessages = [];
  pushChatMessage('user', 'You', text);

  await api('/api/project', {
    method: 'POST',
    body: JSON.stringify({
      goal: text,
      preset: presetVal === 'auth-demo' ? 'auth-demo' : 'custom',
      demonstrateEscalation: presetVal === 'custom-escalation',
      autoPlan: true,
    }),
  });

  $('live-popup-window').classList.remove('hidden');
  activateTab('live-tree');

  $('execute-btn').disabled = true;
  await api('/api/execute', {
    method: 'POST',
    body: JSON.stringify({ async: true, forceSandbox }),
  });
}

// Wire controls
$('connect-models-btn').addEventListener('click', () => openConnectModelsModal());
$('toggle-live-popup-btn').addEventListener('click', () =>
  $('live-popup-window').classList.toggle('hidden')
);
$('toggle-completed-popup-btn').addEventListener('click', () =>
  $('completed-popup-window').classList.toggle('hidden')
);
$('nav-open-live-btn').addEventListener('click', () => activateTab('live-tree'));
$('nav-open-completed-btn').addEventListener('click', () =>
  $('completed-popup-window').classList.remove('hidden')
);
$('nav-open-terminal-btn').addEventListener('click', () => activateTab('terminal'));
$('nav-open-product-btn').addEventListener('click', () => openFinalProductModal());
$('open-product-btn').addEventListener('click', () => openFinalProductModal());
$('view-product-btn').addEventListener('click', () => openFinalProductModal());

$('new-session-btn').addEventListener('click', async () => {
  recordCurrentRunToHistory();
  activeHistoryId = null;
  chatMessages = [];
  $('goal-input').value = '';
  $('preset-select').value = 'custom';
  await api('/api/project', {
    method: 'POST',
    body: JSON.stringify({ goal: '', preset: 'custom', autoPlan: false }),
  });
  await refreshAll();
  $('goal-input').focus();
});

$('init-btn').addEventListener('click', async () => {
  const goal = $('goal-input').value.trim();
  if (!goal) {
    $('goal-input').focus();
    return;
  }
  const presetVal = $('preset-select').value;
  chatMessages = [];
  activeHistoryId = null;
  await api('/api/project', {
    method: 'POST',
    body: JSON.stringify({
      goal,
      preset: presetVal === 'auth-demo' ? 'auth-demo' : 'custom',
      demonstrateEscalation: presetVal === 'custom-escalation',
      autoPlan: true,
    }),
  });
  await refreshAll();
});

$('execute-btn').addEventListener('click', () =>
  startOrResumeFromComposer().catch((err) => {
    pushChatMessage('assistant', 'ModelMESH Notice', err.message, 'event-alert');
    $('execute-btn').disabled = false;
  })
);

$('pause-btn')?.addEventListener('click', async () => {
  if (currentData.isPaused) {
    await api('/api/resume', { method: 'POST' });
    currentData.isPaused = false;
  } else {
    await api('/api/pause', { method: 'POST' });
    currentData.isPaused = true;
  }
  renderTopbar();
});

$('stop-btn')?.addEventListener('click', async () => {
  await api('/api/stop', { method: 'POST' });
});

$('goal-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    startOrResumeFromComposer().catch((err) => {
      pushChatMessage('assistant', 'ModelMESH Notice', err.message, 'event-alert');
      $('execute-btn').disabled = false;
    });
  }
});

document.querySelectorAll('.starter-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    $('goal-input').value = chip.dataset.goal;
    $('preset-select').value = chip.dataset.preset;
    startOrResumeFromComposer().catch((err) =>
      pushChatMessage('assistant', 'ModelMESH Notice', err.message, 'event-alert')
    );
  });
});

$('view-code-btn').addEventListener('click', () => openCodeModal());
$('view-changes-btn').addEventListener('click', () => openDiffModal());
$('modal-close').addEventListener('click', () => $('modal-overlay').classList.add('hidden'));

$('approve-btn').addEventListener('click', async () => {
  await api('/api/verify', {
    method: 'POST',
    body: JSON.stringify({ action: 'approve' }),
  });
  await refreshAll();
  recordCurrentRunToHistory();
});

$('send-back-btn').addEventListener('click', async () => {
  const feedback = $('feedback-input').value.trim();
  if (!feedback) {
    pushChatMessage('assistant', 'ModelMESH Notice', 'Enter feedback describing what needs to be fixed.', 'event-alert');
    return;
  }
  try {
    await api('/api/verify', {
      method: 'POST',
      body: JSON.stringify({ action: 'send_back', feedback, async: true }),
    });
  } catch (err) {
    pushChatMessage('assistant', 'ModelMESH Notice', err.message, 'event-alert');
  }
});

$('refresh-ollama-btn')?.addEventListener('click', () => checkLocalOllamaStatus());
$('terminal-run-btn')?.addEventListener('click', () => {
  runTerminalCommand();
  $('terminal-cmd-input').value = '';
});
$('terminal-cmd-input')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    runTerminalCommand();
    $('terminal-cmd-input').value = '';
  }
});
document.querySelectorAll('.quick-cmd-btn').forEach((btn) => {
  btn.addEventListener('click', () => runTerminalCommand(btn.dataset.cmd, btn.dataset.cwd || 'root'));
});

// Popup Tabs & Subtabs
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => activateTab(btn.dataset.tab));
});

document.querySelectorAll('.sub-tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.sub-tab-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.sub-tab-pane').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    $(`subtab-${btn.dataset.subtab}`).classList.add('active');
  });
});

// Live SSE connection
function connectSSE() {
  const es = new EventSource(`${API_BASE}/api/events`);
  es.addEventListener('connected', () => {
    $('backend-offline-banner')?.classList.add('hidden');
    $('sse-badge').textContent = 'Live Stream';
    $('sse-badge').className = 'pill pill-success';
    if (!currentData.state) refreshAll();
  });
  es.addEventListener('log', (e) => {
    const entry = JSON.parse(e.data);
    currentData.logs.push(entry);
    syncChatFromLogs(currentData.logs);
    renderChatArea();
    renderOrchestrationTree();
    renderTimeline();
  });
  es.addEventListener('state', async (e) => {
    const payload = JSON.parse(e.data);
    currentData.state = payload.state;
    currentData.models = payload.models;
    currentData.utilization = payload.utilization;
    currentData.verificationSummary = payload.verificationSummary;
    if (payload.apiUsageTimeline) {
      currentData.apiUsageTimeline = payload.apiUsageTimeline;
    }
    currentData.isPaused = Boolean(payload.isPaused || payload.state?.status === 'paused');
    currentData.isRunning = Boolean(
      payload.isRunning ?? ['running', 'paused'].includes(payload.state?.status)
    );
    try {
      const stateRes = await api('/api/state');
      currentData.readme = stateRes.readme;
      currentData.files = stateRes.files;
      currentData.isRunning = stateRes.isRunning;
    } catch {
      // ignore transient poll
    }
    if (['ready_for_review', 'approved'].includes(currentData.state?.status)) {
      $('completed-popup-window').classList.remove('hidden');
      recordCurrentRunToHistory();
    }
    renderAll();
  });
  es.onerror = () => {
    $('sse-badge').textContent = 'Reconnecting...';
    $('sse-badge').className = 'pill pill-warn';
  };
}

await refreshAll();
checkLocalOllamaStatus();
connectSSE();
