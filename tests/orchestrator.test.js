import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { EventEmitter } from 'node:events';

import { validateStructuredResult } from '../src/models/base.js';
import { createOrchestratorServer } from '../src/server.js';

/**
 * Lightweight in-process Express request dispatcher (no TCP socket required).
 */
function invokeExpress(app, { method = 'GET', url = '/', body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = new EventEmitter();
    req.method = method;
    req.url = url;
    req.originalUrl = url;
    req.headers = { 'content-type': 'application/json' };
    req.body = body;
    req._body = body !== null;
    req.query = {};

    const qIdx = url.indexOf('?');
    if (qIdx !== -1) {
      const params = new URLSearchParams(url.slice(qIdx + 1));
      for (const [k, v] of params.entries()) {
        req.query[k] = v;
      }
    }

    let statusCode = 200;
    const headers = {};
    const res = {
      statusCode: 200,
      setHeader(k, v) {
        headers[k.toLowerCase()] = v;
      },
      getHeader(k) {
        return headers[k.toLowerCase()];
      },
      status(code) {
        statusCode = code;
        this.statusCode = code;
        return this;
      },
      json(payload) {
        resolve({ status: statusCode, body: payload });
      },
      send(payload) {
        resolve({ status: statusCode, body: payload });
      },
      end(payload) {
        resolve({ status: statusCode, body: payload });
      },
    };

    app.handle(req, res, (err) => {
      if (err) reject(err);
      else resolve({ status: 404, body: { ok: false, error: 'Not found' } });
    });
  });
}

test('validateStructuredResult rejects unstructured prose', () => {
  assert.throws(
    () => validateStructuredResult('Done! I implemented authentication.'),
    /Unstructured model output rejected/
  );
});

test('full hackathon orchestration flow: hallucination catch, escalation, delegation, send-back, approve', async () => {
  const tmpProject = await fs.mkdtemp(path.join(os.tmpdir(), 'codecrax-proj-'));
  const { app, engine } = createOrchestratorServer({ projectDir: tmpProject });

  try {
    // 1. Initialize project via POST /api/project
    const initRes = await invokeExpress(app, {
      method: 'POST',
      url: '/api/project',
      body: {
        goal: 'Build a secure JWT authentication & refresh-token rotation service',
        preset: 'auth-demo',
      },
    });
    assert.equal(initRes.status, 200);
    assert.equal(initRes.body.state.tasks.length, 3);

    // 2. Execute orchestrator via POST /api/execute
    const execRes = await invokeExpress(app, {
      method: 'POST',
      url: '/api/execute',
      body: { forceSandbox: true },
    });
    assert.equal(execRes.status, 200);
    assert.equal(execRes.body.state.status, 'ready_for_review');
    assert.ok(
      execRes.body.verificationSummary.hallucinationsCaught >= 1,
      `Expected hallucination catch, got: ${JSON.stringify(execRes.body.verificationSummary)}`
    );
    assert.ok(
      execRes.body.verificationSummary.escalations >= 2,
      'Expected cheap->medium->strong escalations'
    );
    assert.ok(
      execRes.body.verificationSummary.delegations >= 1,
      'Expected delegation back to cheap model'
    );
    assert.equal(
      execRes.body.state.last_test_summary.failed,
      0,
      'All final workspace tests must pass'
    );
    assert.ok(execRes.body.state.last_test_summary.passed >= 7);

    // 3. Verify GET endpoints: /api/logs, /api/models, /api/state, /api/diff, /api/file
    const logsRes = await invokeExpress(app, { method: 'GET', url: '/api/logs' });
    const modelsRes = await invokeExpress(app, { method: 'GET', url: '/api/models' });
    const stateRes = await invokeExpress(app, { method: 'GET', url: '/api/state' });
    const diffRes = await invokeExpress(app, { method: 'GET', url: '/api/diff' });
    const fileRes = await invokeExpress(app, {
      method: 'GET',
      url: '/api/file?path=src/tokenService.js',
    });

    assert.ok(logsRes.body.logs.some((l) => l.type === 'HALLUCINATION_DETECTED'));
    assert.ok(logsRes.body.logs.some((l) => l.type === 'ESCALATION'));
    assert.ok(logsRes.body.logs.some((l) => l.type === 'DELEGATION_COMPLETED'));
    assert.ok(modelsRes.body.utilization.totalCalls > 0);
    assert.ok(stateRes.body.readme.includes('What Has Been Completed'));
    assert.ok(diffRes.body.diffs.length > 0);
    assert.ok(fileRes.body.content.includes('revokedFamilies'));

    // 4. Developer Send Back with feedback
    const sendBackRes = await invokeExpress(app, {
      method: 'POST',
      url: '/api/verify',
      body: {
        action: 'send_back',
        feedback: 'Add login rate-limiter guard and verification test',
      },
    });
    assert.equal(sendBackRes.status, 200);
    assert.equal(sendBackRes.body.state.status, 'ready_for_review');
    assert.ok(sendBackRes.body.state.tasks.some((t) => t.id.startsWith('rev-')));
    assert.equal(sendBackRes.body.state.last_test_summary.failed, 0);

    // 5. Developer Approve
    const approveRes = await invokeExpress(app, {
      method: 'POST',
      url: '/api/verify',
      body: { action: 'approve' },
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.state.status, 'approved');
    assert.ok(engine.getLogs().some((l) => l.type === 'DEVELOPER_APPROVED'));
  } finally {
    await fs.rm(tmpProject, { recursive: true, force: true });
  }
});

test('credentials manager supports BYOK masking, .env.local persistence, and Google OAuth for Gemini', async () => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'codecrax-creds-'));
  const tmpProject = path.join(tmpRoot, 'project');
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevOpenAI = process.env.OPENAI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.OPENAI_API_KEY;

  const { app, registry } = createOrchestratorServer({
    projectDir: tmpProject,
    credentialsRoot: tmpRoot,
  });

  try {
    // Save BYOK keys
    const saveRes = await invokeExpress(app, {
      method: 'POST',
      url: '/api/credentials',
      body: {
        openaiApiKey: 'sk-test-openai-1234567890',
        persist: true,
      },
    });
    assert.equal(saveRes.status, 200);
    assert.equal(saveRes.body.providers.openai.configured, true);
    assert.equal(saveRes.body.providers.openai.masked, 'sk-t••••7890');
    assert.equal(saveRes.body.providers.gemini.configured, false);

    const envFile = await fs.readFile(path.join(tmpRoot, '.env.local'), 'utf8');
    assert.ok(envFile.includes('OPENAI_API_KEY='));

    // Connect Google OAuth session for Gemini
    const oauthRes = await invokeExpress(app, {
      method: 'POST',
      url: '/api/credentials/google-oauth',
      body: {
        accessToken: 'ya29.fake-oauth-token',
        expiresInSec: 3600,
        profile: { email: 'builder@gmail.com', name: 'Builder' },
      },
    });
    assert.equal(oauthRes.status, 200);
    assert.equal(oauthRes.body.googleUser.connected, true);
    assert.equal(oauthRes.body.googleUser.email, 'builder@gmail.com');
    assert.equal(oauthRes.body.providers.gemini.configured, true);
    assert.equal(oauthRes.body.providers.gemini.authType, 'oauth');
    assert.equal(registry.get('gemini-flash').hasLiveApiKey(), true);

    // Disconnect Google OAuth & OpenAI
    await invokeExpress(app, {
      method: 'POST',
      url: '/api/credentials/disconnect',
      body: { target: 'google' },
    });
    await invokeExpress(app, {
      method: 'POST',
      url: '/api/credentials/disconnect',
      body: { target: 'openai', persist: true },
    });

    const statusRes = await invokeExpress(app, { method: 'GET', url: '/api/credentials' });
    assert.equal(statusRes.body.googleUser.connected, false);
    assert.equal(statusRes.body.providers.gemini.configured, false);
    assert.equal(statusRes.body.providers.openai.configured, false);
  } finally {
    if (prevGemini) process.env.GEMINI_API_KEY = prevGemini;
    else delete process.env.GEMINI_API_KEY;
    if (prevOpenAI) process.env.OPENAI_API_KEY = prevOpenAI;
    else delete process.env.OPENAI_API_KEY;
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
});

test('ollama local/cloud routing for lower tasks and terminal command execution', async () => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'codecrax-ollama-'));
  const tmpProject = path.join(tmpRoot, 'project');
  const prevOllamaEnv = {
    OLLAMA_ENABLED: process.env.OLLAMA_ENABLED,
    OLLAMA_MODE: process.env.OLLAMA_MODE,
    OLLAMA_MODEL: process.env.OLLAMA_MODEL,
    OLLAMA_API_KEY: process.env.OLLAMA_API_KEY,
  };
  delete process.env.OLLAMA_ENABLED;
  delete process.env.OLLAMA_MODE;
  delete process.env.OLLAMA_MODEL;
  delete process.env.OLLAMA_API_KEY;

  const { app, registry } = createOrchestratorServer({
    projectDir: tmpProject,
    credentialsRoot: tmpRoot,
  });

  try {
    // 1. Configure Ollama Cloud for lower tasks
    const saveRes = await invokeExpress(app, {
      method: 'POST',
      url: '/api/credentials',
      body: {
        ollamaEnabled: true,
        ollamaMode: 'cloud',
        ollamaModel: 'qwen3-coder:480b-cloud',
        ollamaApiKey: 'ollama-cloud-test-key',
        persist: true,
      },
    });
    assert.equal(saveRes.status, 200);
    assert.equal(saveRes.body.providers.ollama.configured, true);
    assert.equal(saveRes.body.ollama.model, 'qwen3-coder:480b-cloud');
    assert.equal(registry.getByTier('cheap').id, 'ollama-local');

    // 2. Run orchestrator in sandbox mode and confirm ollama-local handled cheap/delegated tasks
    await invokeExpress(app, {
      method: 'POST',
      url: '/api/project',
      body: { goal: 'Build JWT auth', preset: 'auth-demo' },
    });
    const execRes = await invokeExpress(app, {
      method: 'POST',
      url: '/api/execute',
      body: { forceSandbox: true },
    });
    assert.equal(execRes.status, 200);
    const logsRes = await invokeExpress(app, { method: 'GET', url: '/api/logs' });
    assert.ok(
      logsRes.body.logs.some(
        (l) => l.type === 'TASK_ASSIGNED' && l.data?.modelId === 'ollama-local'
      ),
      'Expected lower tasks to route to ollama-local when enabled'
    );

    // 3. Test terminal execution & ollama status endpoints
    const termRes = await invokeExpress(app, {
      method: 'POST',
      url: '/api/terminal/exec',
      body: { command: 'node -v', cwdMode: 'root' },
    });
    assert.equal(termRes.status, 200);
    assert.equal(termRes.body.result.exitCode, 0);
    assert.ok(termRes.body.result.stdout.startsWith('v'));

    const ollamaStatusRes = await invokeExpress(app, {
      method: 'GET',
      url: '/api/ollama/status',
    });
    assert.equal(ollamaStatusRes.status, 200);
    assert.equal(ollamaStatusRes.body.ok, true);
  } finally {
    for (const [k, v] of Object.entries(prevOllamaEnv)) {
      if (v !== undefined) process.env[k] = v;
      else delete process.env[k];
    }
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
});

test('auto-switches away from quota-exhausted API key and records API key usage timeline', async () => {
  const tmpProject = await fs.mkdtemp(path.join(os.tmpdir(), 'codecrax-failover-'));
  const { app, engine, registry } = createOrchestratorServer({ projectDir: tmpProject });

  const openai = registry.get('openai-gpt4o');
  const gemini = registry.get('gemini-flash');
  const origOpenAiExec = openai.execute.bind(openai);
  const origGeminiHasKey = gemini.hasLiveApiKey.bind(gemini);
  const origOpenAiHasKey = openai.hasLiveApiKey.bind(openai);

  // Simulate OpenAI having an exhausted key while Gemini is available
  openai.hasLiveApiKey = () => true;
  gemini.hasLiveApiKey = () => true;
  openai.execute = async () => {
    throw new Error('OpenAI API error (429): credit_balance_exhausted');
  };
  gemini.execute = async (task, ctx) => origOpenAiExec(task, { ...ctx, forceSandbox: true });

  try {
    await invokeExpress(app, {
      method: 'POST',
      url: '/api/project',
      body: { goal: 'Build basic calculator utility', preset: 'custom', autoPlan: false },
    });
    await invokeExpress(app, {
      method: 'POST',
      url: '/api/tasks',
      body: {
        tasks: [
          {
            id: 'calc-001',
            description: 'Implement calculator add/subtract module',
            complexity: 'medium', // Initially routes to OpenAI
            securityRisk: 'low',
          },
        ],
      },
    });

    const execRes = await invokeExpress(app, {
      method: 'POST',
      url: '/api/execute',
      body: { forceSandbox: false },
    });
    assert.equal(execRes.status, 200);
    assert.equal(execRes.body.state.status, 'ready_for_review');

    const timeline = engine.getApiUsageTimeline();
    assert.ok(timeline.some((e) => e.provider === 'openai' && e.outcome === 'quota_exhausted'));
    assert.ok(
      timeline.some((e) => e.provider === 'gemini' && e.outcome === 'verified_pass'),
      'Expected immediate failover to Gemini and verified pass'
    );
    assert.ok(engine.getLogs().some((l) => l.type === 'API_KEY_SWITCH'));
    assert.equal(execRes.body.verificationSummary.modelsUsed, 1);
    assert.deepEqual(execRes.body.verificationSummary.activeModels, ['Gemini 3 Flash']);
  } finally {
    openai.execute = origOpenAiExec;
    openai.hasLiveApiKey = origOpenAiHasKey;
    gemini.hasLiveApiKey = origGeminiHasKey;
    await fs.rm(tmpProject, { recursive: true, force: true });
  }
});

test('final product endpoint detects playable HTML preview and runnable scripts', async () => {
  const tmpProject = await fs.mkdtemp(path.join(os.tmpdir(), 'codecrax-product-'));
  const { app } = createOrchestratorServer({ projectDir: tmpProject });

  try {
    await invokeExpress(app, {
      method: 'POST',
      url: '/api/project',
      body: { goal: 'make me a basic dino run game', preset: 'custom', autoPlan: true },
    });
    const execRes = await invokeExpress(app, {
      method: 'POST',
      url: '/api/execute',
      body: { forceSandbox: true },
    });
    assert.equal(execRes.status, 200);
    assert.equal(execRes.body.state.last_test_summary.failed, 0);

    const productRes = await invokeExpress(app, { method: 'GET', url: '/api/product' });
    assert.equal(productRes.status, 200);
    assert.equal(productRes.body.preferredHtml, 'index.html');
    assert.equal(productRes.body.previewUrl, '/preview/index.html');
    assert.ok(productRes.body.entryScripts.includes('src/game.js'));
  } finally {
    await fs.rm(tmpProject, { recursive: true, force: true });
  }
});

test('orchestrator supports pausing and resuming mid-execution', async () => {
  const tmpProject = await fs.mkdtemp(path.join(os.tmpdir(), 'codecrax-pause-'));
  const { app, engine } = createOrchestratorServer({ projectDir: tmpProject });

  try {
    await invokeExpress(app, {
      method: 'POST',
      url: '/api/project',
      body: { goal: 'Build pause test task', preset: 'custom', autoPlan: true },
    });

    // Start async run, pause immediately, verify paused state, then resume
    const runPromise = engine.executeAll({ forceSandbox: true });
    const pauseRes = await invokeExpress(app, { method: 'POST', url: '/api/pause' });
    assert.equal(pauseRes.status, 200);
    assert.equal(pauseRes.body.isPaused, true);

    const resumeRes = await invokeExpress(app, { method: 'POST', url: '/api/resume' });
    assert.equal(resumeRes.status, 200);
    assert.equal(resumeRes.body.isPaused, false);

    const finalState = await runPromise;
    assert.equal(finalState.status, 'ready_for_review');
    assert.ok(engine.getLogs().some((l) => l.type === 'ORCHESTRATOR_PAUSED'));
    assert.ok(engine.getLogs().some((l) => l.type === 'ORCHESTRATOR_RESUMED'));
  } finally {
    await fs.rm(tmpProject, { recursive: true, force: true });
  }
});

test('transient 429 rate-limit cooldown retries cleanly without null modelResult crash', async () => {
  const tmpProject = await fs.mkdtemp(path.join(os.tmpdir(), 'codecrax-retry429-'));
  const { app, engine, registry } = createOrchestratorServer({ projectDir: tmpProject });
  const gemini = registry.get('gemini-flash');
  const origExec = gemini.execute.bind(gemini);
  const origHasKey = gemini.hasLiveApiKey.bind(gemini);

  let calls = 0;
  gemini.hasLiveApiKey = () => true;
  gemini.execute = async (task, ctx) => {
    calls += 1;
    if (calls === 1) {
      throw new Error('Gemini API error (429): rate limit');
    }
    return origExec(task, { ...ctx, forceSandbox: true });
  };

  try {
    await invokeExpress(app, {
      method: 'POST',
      url: '/api/project',
      body: { goal: 'Test 429 cooldown', preset: 'custom', autoPlan: false },
    });
    await invokeExpress(app, {
      method: 'POST',
      url: '/api/tasks',
      body: {
        tasks: [
          {
            id: 'rl-001',
            description: 'Implement rate-limit resilient helper',
            complexity: 'low',
            securityRisk: 'low',
          },
        ],
      },
    });
    const execRes = await invokeExpress(app, {
      method: 'POST',
      url: '/api/execute',
      body: { forceSandbox: false },
    });
    assert.equal(execRes.status, 200);
    assert.equal(execRes.body.state.status, 'ready_for_review');
    assert.equal(calls, 2);
    assert.ok(engine.getLogs().some((l) => l.type === 'VERIFICATION_PASSED'));
  } finally {
    gemini.execute = origExec;
    gemini.hasLiveApiKey = origHasKey;
    await fs.rm(tmpProject, { recursive: true, force: true });
  }
});

test('root, favicon, and concurrent initial state requests never return 500', async () => {
  const tmpProject = await fs.mkdtemp(path.join(os.tmpdir(), 'codecrax-initrace-'));
  const { app } = createOrchestratorServer({ projectDir: tmpProject });

  try {
    const [s1, s2, prod, fav] = await Promise.all([
      invokeExpress(app, { method: 'GET', url: '/api/state' }),
      invokeExpress(app, { method: 'GET', url: '/api/state' }),
      invokeExpress(app, { method: 'GET', url: '/api/product' }),
      invokeExpress(app, { method: 'GET', url: '/favicon.ico' }),
    ]);
    assert.equal(s1.status, 200);
    assert.equal(s2.status, 200);
    assert.equal(prod.status, 200);
    assert.equal(fav.status, 204);
  } finally {
    await fs.rm(tmpProject, { recursive: true, force: true });
  }
});
