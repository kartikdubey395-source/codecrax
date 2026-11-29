import express from 'express';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { ModelRegistry } from './models/registry.js';
import { CredentialsManager } from './models/credentialsManager.js';
import { WorkspaceManager } from './workspace/workspaceManager.js';
import { TerminalManager } from './workspace/terminalManager.js';
import { StateManager } from './state/stateManager.js';
import { ReadmeManager } from './state/readmeManager.js';
import { TaskPlanner } from './orchestrator/planner.js';
import { ModelRouter } from './orchestrator/router.js';
import { Verifier } from './orchestrator/verifier.js';
import { OrchestratorEngine } from './orchestrator/engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

export function createOrchestratorServer({
  projectDir = process.env.VERCEL
    ? path.join(os.tmpdir(), 'codecrax-project')
    : path.join(ROOT_DIR, 'project'),
  publicDir = path.join(ROOT_DIR, 'public'),
  credentialsRoot = process.env.VERCEL ? os.tmpdir() : ROOT_DIR,
} = {}) {
  const app = express();
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    return next();
  });
  app.use(express.json({ limit: '2mb' }));
  app.use(express.static(publicDir));
  app.use('/preview', express.static(projectDir));

  app.get('/', (_req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });
  app.get('/favicon.ico', (_req, res) => res.status(204).end());

  const credentialsManager = new CredentialsManager(credentialsRoot);
  const registry = new ModelRegistry({ credentialsManager });
  const workspaceManager = new WorkspaceManager(projectDir);
  const terminalManager = new TerminalManager({ rootDir: ROOT_DIR, projectDir });
  const stateManager = new StateManager(projectDir);
  const readmeManager = new ReadmeManager({
    projectDir,
    workspaceManager,
    modelRegistry: registry,
  });
  const planner = new TaskPlanner();
  const router = new ModelRouter(registry);
  const verifier = new Verifier(projectDir);

  const engine = new OrchestratorEngine({
    workspaceManager,
    stateManager,
    readmeManager,
    modelRegistry: registry,
    planner,
    router,
    verifier,
  });

  // SSE subscribers for real-time live orchestration dashboard
  const sseClients = new Set();
  const broadcast = (eventName, payload) => {
    const msg = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of sseClients) {
      res.write(msg);
    }
  };

  engine.on('event', (entry) => broadcast('log', entry));
  engine.on('state', (state) =>
    broadcast('state', {
      state,
      models: registry.listWithStats(),
      utilization: registry.getTierUtilization(),
      verificationSummary: engine.getVerificationSummary(),
      apiUsageTimeline: engine.getApiUsageTimeline(),
      isRunning: engine.isRunning,
      isPaused: engine.isPaused,
    })
  );

  // Initialize an empty workspace if none exists yet (serialized to prevent concurrent init races)
  let initPromise = null;
  const ensureInitialized = async () => {
    if (stateManager.getState()) return;
    if (!initPromise) {
      initPromise = (async () => {
        // On serverless platforms (e.g., Vercel), seed /tmp workspace from bundled ./project if present
        if (projectDir !== path.join(ROOT_DIR, 'project')) {
          try {
            await fs.access(projectDir);
          } catch {
            try {
              await fs.cp(path.join(ROOT_DIR, 'project'), projectDir, { recursive: true });
            } catch {
              // ignore if bundled project doesn't exist
            }
          }
        }
        const existing = await stateManager.load();
        if (!existing) {
          await engine.initializeProject({
            goal: '',
            preset: 'custom',
            autoPlan: false,
          });
        } else {
          await workspaceManager.initialize({ reset: false });
        }
      })().finally(() => {
        initPromise = null;
      });
    }
    await initPromise;
  };

  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    sseClients.add(res);
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

    req.on('close', () => {
      sseClients.delete(res);
    });
  });

  app.post('/api/project', async (req, res) => {
    try {
      const {
        goal = '',
        architecture,
        rules,
        preset = 'auth-demo',
        demonstrateEscalation = false,
        autoPlan = true,
      } = req.body || {};

      const state = await engine.initializeProject({
        goal,
        architecture,
        rules,
        preset,
        demonstrateEscalation,
        autoPlan,
      });
      res.json({ ok: true, state });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/tasks', async (req, res) => {
    try {
      await ensureInitialized();
      const { goal, tasks, preset, demonstrateEscalation } = req.body || {};
      if (Array.isArray(tasks) && tasks.length > 0) {
        const state = await engine.addTasks(tasks);
        return res.json({ ok: true, state });
      }
      if (goal) {
        const planned = planner.planForGoal(goal, { preset, demonstrateEscalation });
        const state = await engine.addTasks(planned);
        return res.json({ ok: true, state, planned });
      }
      return res.status(400).json({ ok: false, error: 'Provide either `tasks` array or `goal`' });
    } catch (err) {
      return res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/execute', async (req, res) => {
    try {
      await ensureInitialized();
      const { forceSandbox = false, async: runAsync = false } = req.body || {};
      if (engine.isRunning) {
        return res.status(409).json({ ok: false, error: 'Orchestrator is already running' });
      }
      if (runAsync) {
        engine.executeAll({ forceSandbox }).catch((err) => {
          engine.log('ORCHESTRATOR_ERROR', err.message);
        });
        return res.json({ ok: true, started: true });
      }
      const state = await engine.executeAll({ forceSandbox });
      return res.json({
        ok: true,
        state,
        verificationSummary: engine.getVerificationSummary(),
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/pause', (_req, res) => {
    const paused = engine.requestPause();
    res.json({ ok: true, paused, isPaused: engine.isPaused, isRunning: engine.isRunning });
  });

  app.post('/api/resume', (_req, res) => {
    const resumed = engine.resume();
    res.json({ ok: true, resumed, isPaused: engine.isPaused, isRunning: engine.isRunning });
  });

  app.post('/api/stop', (_req, res) => {
    const stopped = engine.requestStop();
    res.json({ ok: true, stopRequested: stopped, isRunning: engine.isRunning, isPaused: engine.isPaused });
  });

  app.post('/api/verify', async (req, res) => {
    try {
      await ensureInitialized();
      const { action, feedback = '', async: runAsync = false } = req.body || {};
      if (action === 'send_back' && runAsync) {
        if (engine.isRunning) {
          return res.status(409).json({ ok: false, error: 'Orchestrator is already running' });
        }
        engine.handleDeveloperVerification({ action, feedback }).catch((err) => {
          engine.log('ORCHESTRATOR_ERROR', err.message);
        });
        return res.json({ ok: true, started: true });
      }
      const state = await engine.handleDeveloperVerification({ action, feedback });
      return res.json({
        ok: true,
        state,
        verificationSummary: engine.getVerificationSummary(),
      });
    } catch (err) {
      return res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.get('/api/state', async (_req, res) => {
    try {
      await ensureInitialized();
      const state = stateManager.getState();
      const files = await workspaceManager.listFiles();
      let readme = '';
      try {
        readme = await workspaceManager.readFile('README.md');
      } catch {
        readme = '';
      }
      res.json({
        ok: true,
        state,
        readme,
        files,
        isRunning: engine.isRunning,
        isPaused: engine.isPaused,
        utilization: registry.getTierUtilization(),
        verificationSummary: engine.getVerificationSummary(),
        apiUsageTimeline: engine.getApiUsageTimeline(),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.get('/api/logs', (_req, res) => {
    res.json({
      ok: true,
      logs: engine.getLogs(),
      apiUsageTimeline: engine.getApiUsageTimeline(),
    });
  });

  app.get('/api/models', (_req, res) => {
    res.json({
      ok: true,
      models: registry.listWithStats(),
      utilization: registry.getTierUtilization(),
    });
  });

  app.get('/api/credentials', (_req, res) => {
    res.json({
      ok: true,
      ...credentialsManager.getPublicStatus(),
    });
  });

  app.post('/api/credentials', async (req, res) => {
    try {
      const status = await credentialsManager.updateCredentials(req.body || {});
      broadcast('state', {
        state: stateManager.getState(),
        models: registry.listWithStats(),
        utilization: registry.getTierUtilization(),
        verificationSummary: engine.getVerificationSummary(),
        apiUsageTimeline: engine.getApiUsageTimeline(),
      });
      res.json({ ok: true, ...status });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/credentials/google-oauth', async (req, res) => {
    try {
      const status = await credentialsManager.setGoogleOAuthSession(req.body || {});
      broadcast('state', {
        state: stateManager.getState(),
        models: registry.listWithStats(),
        utilization: registry.getTierUtilization(),
        verificationSummary: engine.getVerificationSummary(),
        apiUsageTimeline: engine.getApiUsageTimeline(),
      });
      res.json({ ok: true, ...status });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/credentials/disconnect', async (req, res) => {
    try {
      const { target, persist = true } = req.body || {};
      const status = await credentialsManager.disconnect(target, { persist });
      broadcast('state', {
        state: stateManager.getState(),
        models: registry.listWithStats(),
        utilization: registry.getTierUtilization(),
        verificationSummary: engine.getVerificationSummary(),
        apiUsageTimeline: engine.getApiUsageTimeline(),
      });
      res.json({ ok: true, ...status });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/credentials/test', async (req, res) => {
    try {
      const { provider, ...overrides } = req.body || {};
      const result = await credentialsManager.testProvider(provider, overrides);
      res.json(result);
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  app.get('/api/ollama/status', async (_req, res) => {
    try {
      const cfg = credentialsManager.getOllamaConfig();
      const discovery = await terminalManager.discoverLocalOllama(cfg.host);
      res.json({ ok: true, config: cfg, ...discovery });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/terminal/exec', async (req, res) => {
    try {
      const { command, cwdMode = 'root', timeoutMs = 30_000 } = req.body || {};
      const result = await terminalManager.runCommand(command, { cwdMode, timeoutMs });
      res.json({ ok: true, result });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.get('/api/terminal/history', (_req, res) => {
    res.json({ ok: true, history: terminalManager.history });
  });

  app.get('/api/product', async (_req, res) => {
    try {
      await ensureInitialized();
      const files = await workspaceManager.listFiles();
      const htmlFiles = files.filter((f) => f.endsWith('.html'));
      const preferredHtml =
        htmlFiles.find((f) => f === 'index.html' || f === 'public/index.html') ||
        htmlFiles[0] ||
        null;
      const entryScripts = files.filter(
        (f) =>
          f === 'src/index.js' ||
          f === 'index.js' ||
          (f.startsWith('src/') && f.endsWith('.js') && f !== 'src/config.js')
      );
      let pkg = null;
      try {
        pkg = JSON.parse(await workspaceManager.readFile('package.json'));
      } catch {
        pkg = null;
      }

      res.json({
        ok: true,
        projectDir: workspaceManager.projectDir,
        files,
        htmlFiles,
        preferredHtml,
        previewUrl: preferredHtml ? `/preview/${preferredHtml}` : null,
        entryScripts,
        scripts: pkg?.scripts || {},
        state: stateManager.getState(),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.get('/api/file', async (req, res) => {
    try {
      await ensureInitialized();
      const filePath = req.query.path;
      if (!filePath) return res.status(400).json({ ok: false, error: 'Query param `path` required' });
      const content = await workspaceManager.readFile(String(filePath));
      return res.json({ ok: true, path: filePath, content });
    } catch (err) {
      return res.status(404).json({ ok: false, error: err.message });
    }
  });

  app.get('/api/diff', async (_req, res) => {
    try {
      await ensureInitialized();
      const diffData = await workspaceManager.getWorkspaceDiffs();
      res.json({ ok: true, ...diffData });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.use((err, _req, res, _next) => {
    console.error('Unhandled server error:', err);
    res.status(500).json({ ok: false, error: err?.message || 'Internal server error' });
  });

  return { app, engine, registry, workspaceManager, stateManager, credentialsManager };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT || 3000);
  const { app, credentialsManager } = createOrchestratorServer();
  await credentialsManager.loadEnvLocal();
  app.listen(port, () => {
    console.log(`CodeCrax AI Orchestrator listening on http://localhost:${port}`);
  });
}
