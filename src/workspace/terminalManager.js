import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';

const execAsync = promisify(exec);

/**
 * Provides a workspace-scoped terminal command bridge so developers can
 * interact with their local shell, run `ollama list` / `ollama pull` / `ollama serve`,
 * inspect `/project`, or run tests directly from the dashboard.
 */
export class TerminalManager {
  constructor({ rootDir, projectDir }) {
    this.rootDir = path.resolve(rootDir);
    this.projectDir = path.resolve(projectDir);
    this.history = [];
  }

  async runCommand(command, { cwdMode = 'root', timeoutMs = 30_000 } = {}) {
    const cleanCmd = String(command || '').trim();
    if (!cleanCmd) {
      throw new Error('Command cannot be empty');
    }

    const cwd = cwdMode === 'project' ? this.projectDir : this.rootDir;
    const startedAt = new Date().toISOString();

    try {
      const { stdout, stderr } = await execAsync(cleanCmd, {
        cwd,
        timeout: timeoutMs,
        maxBuffer: 1024 * 1024,
        env: { ...process.env },
      });

      const entry = {
        command: cleanCmd,
        cwd: cwdMode === 'project' ? '/project' : '/',
        exitCode: 0,
        stdout: stdout || '',
        stderr: stderr || '',
        timestamp: startedAt,
      };
      this.history.push(entry);
      if (this.history.length > 50) this.history.shift();
      return entry;
    } catch (err) {
      const entry = {
        command: cleanCmd,
        cwd: cwdMode === 'project' ? '/project' : '/',
        exitCode: typeof err.code === 'number' ? err.code : 1,
        stdout: err.stdout || '',
        stderr: err.stderr || err.message || 'Command failed',
        timestamp: startedAt,
      };
      this.history.push(entry);
      if (this.history.length > 50) this.history.shift();
      return entry;
    }
  }

  /**
   * Probes local Ollama HTTP daemon (`http://127.0.0.1:11434/api/tags`) and
   * falls back to `ollama list` CLI if available on PATH.
   */
  async discoverLocalOllama(host = 'http://127.0.0.1:11434') {
    const base = String(host || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    let daemonRunning = false;
    let models = [];
    let cliInstalled = false;

    try {
      const res = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(2500) });
      if (res.ok) {
        const data = await res.json();
        daemonRunning = true;
        models = (data.models || []).map((m) => ({
          name: m.name,
          size: m.size,
          modifiedAt: m.modified_at,
        }));
      }
    } catch {
      daemonRunning = false;
    }

    const ver = await this.runCommand('which ollama && ollama --version', { timeoutMs: 4000 });
    cliInstalled = ver.exitCode === 0;

    if (!daemonRunning && cliInstalled) {
      const listRes = await this.runCommand('ollama list', { timeoutMs: 4000 });
      if (listRes.exitCode === 0 && listRes.stdout) {
        const lines = listRes.stdout.split('\n').slice(1).filter(Boolean);
        models = lines.map((line) => ({
          name: line.trim().split(/\s+/)[0],
        }));
      }
    }

    return {
      host: base,
      daemonRunning,
      cliInstalled,
      models,
    };
  }
}
