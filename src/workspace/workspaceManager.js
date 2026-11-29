import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Manages the single shared `/project` workspace.
 * Every model (Coding, Review, Test, Escalation, README) operates on this same directory.
 */
export class WorkspaceManager {
  constructor(projectDir) {
    this.projectDir = path.resolve(projectDir);
    this.baselineFiles = new Map();
    this.changeHistory = [];
  }

  resolveSafe(relPath) {
    const clean = String(relPath || '').replace(/^\/+/, '');
    const target = path.resolve(this.projectDir, clean);
    if (!target.startsWith(this.projectDir + path.sep) && target !== this.projectDir) {
      throw new Error(`Unsafe workspace path blocked: ${relPath}`);
    }
    return target;
  }

  async initialize({ name = 'codecrax-workspace', reset = true } = {}) {
    if (reset) {
      await fs.rm(this.projectDir, { recursive: true, force: true });
      this.baselineFiles.clear();
      this.changeHistory = [];
    }

    await fs.mkdir(path.join(this.projectDir, 'src'), { recursive: true });
    await fs.mkdir(path.join(this.projectDir, 'tests'), { recursive: true });

    const pkgPath = path.join(this.projectDir, 'package.json');
    const pkgExists = await this.exists('package.json');
    if (!pkgExists) {
      const pkg = {
        name,
        version: '0.1.0',
        type: 'module',
        scripts: {
          test: 'node --test tests/*.test.js',
          lint: 'node --check src/*.js tests/*.test.js',
        },
      };
      await fs.writeFile(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
    }

    if (!(await this.exists('src/config.js'))) {
      await fs.writeFile(
        this.resolveSafe('src/config.js'),
        `export const config = {\n  env: process.env.NODE_ENV || 'development',\n  serviceName: ${JSON.stringify(name)},\n};\n`,
        'utf8'
      );
    }

    if (!(await this.exists('tests/smoke.test.js'))) {
      await fs.writeFile(
        this.resolveSafe('tests/smoke.test.js'),
        `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { config } from '../src/config.js';\n\ntest('workspace config loads cleanly', () => {\n  assert.ok(config.serviceName);\n});\n`,
        'utf8'
      );
    }

    // Snapshot baseline files only on reset or first initialization
    if (reset || this.baselineFiles.size === 0) {
      const snapshot = await this.readAllCodeFiles();
      for (const [k, v] of Object.entries(snapshot)) {
        this.baselineFiles.set(k, v);
      }
    }
  }

  async exists(relPath) {
    try {
      await fs.access(this.resolveSafe(relPath));
      return true;
    } catch {
      return false;
    }
  }

  async readFile(relPath) {
    return fs.readFile(this.resolveSafe(relPath), 'utf8');
  }

  async writeFile(relPath, content, actor = 'orchestrator') {
    const abs = this.resolveSafe(relPath);
    await fs.mkdir(path.dirname(abs), { recursive: true });

    let previous = null;
    try {
      previous = await fs.readFile(abs, 'utf8');
    } catch {
      previous = null;
    }

    await fs.writeFile(abs, content, 'utf8');

    if (previous !== content) {
      this.changeHistory.push({
        path: relPath,
        actor,
        action: previous === null ? 'created' : 'modified',
        timestamp: new Date().toISOString(),
        linesBefore: previous ? previous.split('\n').length : 0,
        linesAfter: content.split('\n').length,
      });
    }
  }

  async applyFileChanges(fileChanges = [], actor = 'model') {
    const applied = [];
    for (const change of fileChanges) {
      if (!change?.path || typeof change.content !== 'string') continue;
      // Protect orchestrator metadata files from accidental worker overwrite
      if (change.path === 'PROJECT_STATE.json' || change.path === 'README.md') continue;
      await this.writeFile(change.path, change.content, actor);
      applied.push(change.path);
    }
    return applied;
  }

  async listFiles(dir = this.projectDir, prefix = '') {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const files = [];
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        const nested = await this.listFiles(path.join(dir, entry.name), rel);
        files.push(...nested);
      } else {
        files.push(rel);
      }
    }
    return files;
  }

  async getTreeText() {
    const files = await this.listFiles();
    return files.map((f) => `- ${f}`).join('\n');
  }

  async readAllCodeFiles() {
    const files = await this.listFiles();
    const out = {};
    for (const rel of files) {
      if (rel === 'PROJECT_STATE.json' || rel === 'README.md') continue;
      out[rel] = await this.readFile(rel);
    }
    return out;
  }

  /**
   * Generate unified-style diff records comparing current workspace against initial baseline.
   */
  async getWorkspaceDiffs() {
    const current = await this.readAllCodeFiles();
    const allPaths = new Set([...this.baselineFiles.keys(), ...Object.keys(current)]);
    const diffs = [];

    for (const filePath of [...allPaths].sort()) {
      const before = this.baselineFiles.get(filePath) ?? null;
      const after = current[filePath] ?? null;
      if (before === after) continue;

      const beforeLines = before ? before.split('\n') : [];
      const afterLines = after ? after.split('\n') : [];
      const lines = [];

      if (before === null) {
        afterLines.forEach((l) => lines.push(`+ ${l}`));
      } else if (after === null) {
        beforeLines.forEach((l) => lines.push(`- ${l}`));
      } else {
        const maxLen = Math.max(beforeLines.length, afterLines.length);
        for (let i = 0; i < maxLen; i += 1) {
          const b = beforeLines[i];
          const a = afterLines[i];
          if (b === a) {
            lines.push(`  ${a}`);
          } else {
            if (b !== undefined) lines.push(`- ${b}`);
            if (a !== undefined) lines.push(`+ ${a}`);
          }
        }
      }

      diffs.push({
        path: filePath,
        status: before === null ? 'added' : after === null ? 'deleted' : 'modified',
        patch: lines.join('\n'),
      });
    }

    return {
      diffs,
      changeHistory: this.changeHistory,
    };
  }
}
