import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';

const execFileAsync = promisify(execFile);

/**
 * Evidence-first Verification Engine.
 * Never trusts an AI model's claim ("Done! Tests passed") at face value.
 * Executes real syntax checks and `npm test` inside `/project` and overrides
 * hallucinated success claims when tests actually fail.
 */
export class Verifier {
  constructor(projectDir) {
    this.projectDir = path.resolve(projectDir);
  }

  async runSyntaxCheck() {
    const srcFiles = await this.collectJsFiles(path.join(this.projectDir, 'src'));
    const testFiles = await this.collectJsFiles(path.join(this.projectDir, 'tests'));
    const allFiles = [...srcFiles, ...testFiles];

    for (const file of allFiles) {
      try {
        await execFileAsync(process.execPath, ['--check', file], {
          cwd: this.projectDir,
          timeout: 10_000,
        });
      } catch (err) {
        return {
          passed: false,
          error: `Syntax check failed in ${path.relative(this.projectDir, file)}: ${err.stderr || err.message}`,
        };
      }
    }
    return { passed: true, checkedFiles: allFiles.length };
  }

  async collectJsFiles(dir) {
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      const results = [];
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          results.push(...(await this.collectJsFiles(full)));
        } else if (entry.name.endsWith('.js') || entry.name.endsWith('.mjs')) {
          results.push(full);
        }
      }
      return results;
    } catch {
      return [];
    }
  }

  async runTests() {
    const testFiles = await this.collectJsFiles(path.join(this.projectDir, 'tests'));
    if (testFiles.length === 0) {
      return {
        passed: true,
        total: 0,
        passedCount: 0,
        failedCount: 0,
        output: 'No test files present yet.',
        failingTests: [],
      };
    }

    // Run `node --test` directly on test files (stripping NODE_TEST_CONTEXT so nested test runs work)
    const childEnv = { ...process.env, NODE_NO_WARNINGS: '1', NODE_ENV: 'test' };
    delete childEnv.NODE_TEST_CONTEXT;

    try {
      const { stdout, stderr } = await execFileAsync(
        process.execPath,
        ['--test', ...testFiles],
        {
          cwd: this.projectDir,
          timeout: 20_000,
          env: childEnv,
        }
      );
      const output = `${stdout}\n${stderr}`.trim();
      const parsed = this.parseNodeTestOutput(output);
      return {
        passed: true,
        ...parsed,
        output,
        failingTests: [],
      };
    } catch (err) {
      const output = `${err.stdout || ''}\n${err.stderr || ''}\n${err.message || ''}`.trim();
      const parsed = this.parseNodeTestOutput(output);
      if (parsed.failedCount === 0) parsed.failedCount = 1;
      return {
        passed: false,
        ...parsed,
        output,
        failingTests: this.extractFailingTestNames(output),
      };
    }
  }

  parseNodeTestOutput(output) {
    const passMatch = output.match(/pass\s+(\d+)/i);
    const failMatch = output.match(/fail\s+(\d+)/i);
    const testsMatch = output.match(/tests\s+(\d+)/i);

    const passedCount = passMatch ? Number(passMatch[1]) : 0;
    const failedCount = failMatch ? Number(failMatch[1]) : 0;
    const total = testsMatch ? Number(testsMatch[1]) : passedCount + failedCount;

    return { total, passedCount, failedCount };
  }

  extractFailingTestNames(output) {
    const lines = output.split('\n');
    const failures = new Set();
    for (const line of lines) {
      const m = line.match(/(?:✖|not ok \d+ -)\s*(.+)/);
      if (m) {
        const name = m[1].trim().replace(/\s*\([\d.]+m?s\)$/, '');
        if (name && !/^failing tests:?$/i.test(name)) {
          failures.add(name);
        }
      }
    }
    return [...failures];
  }

  async verifyHtmlContracts() {
    const htmlFiles = [];
    try {
      const entries = await fs.readdir(this.projectDir, { withFileTypes: true });
      for (const e of entries) {
        if (e.isFile() && e.name.endsWith('.html')) {
          htmlFiles.push(path.join(this.projectDir, e.name));
        }
      }
    } catch {
      return { passed: true };
    }

    for (const htmlPath of htmlFiles) {
      const html = await fs.readFile(htmlPath, 'utf8');
      if (/https?:\/\/localhost:3000/i.test(html)) {
        return {
          passed: false,
          error: `${path.relative(this.projectDir, htmlPath)} references reserved orchestrator port localhost:3000`,
        };
      }
      // Verify relative ES module imports in inline <script type="module"> resolve to real files
      const importRegex = /import\s+(?:[^'"]+\s+from\s+)?['"](\.[^'"]+)['"]/g;
      let match;
      while ((match = importRegex.exec(html)) !== null) {
        const relImport = match[1];
        const target = path.resolve(path.dirname(htmlPath), relImport);
        try {
          await fs.access(target);
        } catch {
          return {
            passed: false,
            error: `Broken import in ${path.relative(this.projectDir, htmlPath)}: "${relImport}" does not exist`,
          };
        }
      }
    }
    return { passed: true };
  }

  /**
   * Verify model output against real workspace syntax & tests.
   * Detects hallucinations when model claims success but real tests fail.
   */
  async verifyModelResult(modelResult) {
    const syntax = await this.runSyntaxCheck();
    if (!syntax.passed) {
      const hallucinated = modelResult.status === 'completed';
      return {
        verified: false,
        hallucinated,
        reason: syntax.error,
        tests: { passed: 0, failed: 1, total: 1 },
        output: syntax.error,
        failingTests: ['syntax-check'],
      };
    }

    const htmlCheck = await this.verifyHtmlContracts();
    if (!htmlCheck.passed) {
      const hallucinated = modelResult.status === 'completed';
      return {
        verified: false,
        hallucinated,
        reason: htmlCheck.error,
        tests: { passed: 0, failed: 1, total: 1 },
        output: htmlCheck.error,
        failingTests: ['html-contract-check'],
      };
    }

    const testRes = await this.runTests();
    const modelClaimedSuccess = modelResult.status === 'completed';
    const hallucinated = modelClaimedSuccess && !testRes.passed;
    const modelFailedReason =
      modelResult.status === 'failed'
        ? modelResult.failed?.[0] || modelResult.summary || 'Model execution failed'
        : null;

    return {
      verified: testRes.passed && modelResult.status !== 'failed',
      hallucinated,
      reason: modelFailedReason
        ? modelFailedReason
        : testRes.passed
          ? `All ${testRes.passedCount} tests verified passing`
          : hallucinated
            ? `HALLUCINATION DETECTED: Model claimed "${modelResult.status}" (${modelResult.tests?.passed ?? 0} passed), but real npm test failed (${testRes.failedCount}/${testRes.total} failed: ${testRes.failingTests.join(', ') || 'see stderr'})`
            : `Tests failed (${testRes.failedCount}/${testRes.total}): ${testRes.failingTests.join(', ') || 'see test output'}`,
      tests: {
        passed: testRes.passedCount,
        failed: testRes.failedCount,
        total: testRes.total,
      },
      output: testRes.output,
      failingTests: testRes.failingTests,
    };
  }
}
