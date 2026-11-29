/**
 * Base ModelAdapter interface and structured output validator.
 * Every provider adapter (OpenAI, Gemini, Anthropic) extends this class
 * and must return strictly structured JSON rather than free-form prose.
 */

export const REQUIRED_STRUCTURED_FIELDS = [
  'status',
  'summary',
  'files_modified',
  'completed',
  'failed',
  'uncertain',
  'tests',
  'next_action',
  'confidence',
];

export class ModelAdapter {
  /**
   * @param {object} config
   * @param {string} config.id - Unique adapter ID (e.g., 'gemini-cheap', 'openai-medium', 'anthropic-strong')
   * @param {string} config.provider - 'gemini' | 'openai' | 'anthropic'
   * @param {string} config.displayName - Human-readable model name
   * @param {'cheap'|'medium'|'strong'} config.tier - Cost/capability tier
   * @param {string} config.role - Primary specialization (e.g., 'Coding AI', 'Review AI', 'Test AI')
   * @param {number} config.costPer1kTokens - Relative cost metric for routing & utilization stats
   * @param {string[]} config.capabilities - Supported capabilities
   */
  constructor(config) {
    this.id = config.id;
    this.provider = config.provider;
    this.displayName = config.displayName;
    this.tier = config.tier;
    this.role = config.role;
    this.costPer1kTokens = config.costPer1kTokens ?? 0.001;
    this.capabilities = config.capabilities ?? ['coding'];
    this.modelName = config.modelName;
  }

  /**
   * Execute a coding, review, testing, or documentation task against the shared workspace context.
   * @param {object} task
   * @param {object} context
   * @returns {Promise<object>} Structured execution result
   */
  async execute(task, context) {
    throw new Error(`${this.constructor.name}.execute(task, context) must be implemented`);
  }

  /**
   * Whether this adapter currently has a live API key configured.
   */
  hasLiveApiKey() {
    return false;
  }

  /**
   * Build the system & user prompt when calling a live LLM provider.
   */
  buildStructuredPrompt(task, context) {
    const filesSection = Object.entries(context.files || {})
      .map(([filePath, content]) => `--- FILE: ${filePath} ---\n${content}`)
      .join('\n\n');

    const previousAttemptsSection =
      context.previousAttempts && context.previousAttempts.length > 0
        ? JSON.stringify(context.previousAttempts, null, 2)
        : 'None';

    return {
      system: [
        `You are ${this.displayName} (${this.role}, tier: ${this.tier}) operating inside a multi-AI software engineering orchestrator.`,
        'You MUST respond with valid JSON ONLY (no markdown fences, no prose outside JSON).',
        'Every file edit is applied to ONE shared workspace (/project). Never assume separate repos.',
        'Required JSON schema:',
        JSON.stringify(
          {
            status: 'completed | failed | delegate',
            summary: 'Concise technical summary',
            files_modified: ['src/example.js'],
            file_changes: [{ path: 'src/example.js', content: 'full file contents...' }],
            completed: ['Sub-item finished'],
            failed: [],
            uncertain: ['Any caveats or edge cases'],
            tests: { passed: 0, failed: 0 },
            next_action: 'Recommended next step',
            confidence: 0.9,
            delegate: null,
          },
          null,
          2
        ),
        'Include ONLY files you actually created or edited in `file_changes` (never echo unchanged files). Keep code concise and clean so your JSON never truncates.',
        'Use Node.js ESM syntax (`import`/`export`) compatible with `node --test` (`node:test` and `node:assert/strict`).',
        'For web apps or browser games, include a polished self-contained `index.html` (responsive styling, smooth delta-time `requestAnimationFrame` loop, crisp custom canvas artwork/sprites/animations rather than plain boxes, HUD, keyboard + pointer controls, and `localStorage` persistence) importing modular logic from `src/` plus thorough unit tests in `tests/*.test.js`.',
        'IMPORTANT ENGINEERING RULES: (1) Never hardcode or listen on port 3000 (port 3000 is reserved by the orchestrator); use `localStorage` for client state or port `0` in tests. (2) Keep exported names, enum strings (e.g. obstacle types), and coordinate signs (upward jump vs canvas Y) 100% consistent between `src/` and `index.html`. (3) Every ES module imported in `index.html` MUST exist with matching named/default exports. (4) Keep functions O(1)/O(n) without redundant loops or memory leaks.',
        'If a large repetitive cleanup is needed after your main fix, you may include `delegate: { action: "delegate", task: "...", required_capability: "simple_code_edit", suggested_model: "cheap" }`.',
      ].join('\n'),
      user: [
        `ORIGINAL GOAL: ${context.state?.goal || 'N/A'}`,
        `ARCHITECTURE: ${JSON.stringify(context.state?.architecture || {})}`,
        `PROJECT RULES: ${JSON.stringify(context.state?.rules || [])}`,
        `CURRENT TASK: ${JSON.stringify(task, null, 2)}`,
        `PREVIOUS ATTEMPTS & ERRORS: ${previousAttemptsSection}`,
        `FAILED TEST OUTPUT: ${context.lastTestOutput || 'None'}`,
        `DEVELOPER FEEDBACK: ${context.developerFeedback || 'None'}`,
        `SHARED WORKSPACE FILES:\n${filesSection || '(empty)'}`,
      ].join('\n\n'),
    };
  }
}

/**
 * Validate and normalize a model response into the strict orchestrator contract.
 * Rejects unstructured prose so the orchestrator can always reason deterministically.
 */
export function validateStructuredResult(raw, meta = {}) {
  let parsed = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      const firstBrace = trimmed.indexOf('{');
      const lastBrace = trimmed.lastIndexOf('}');
      if (firstBrace !== -1 && lastBrace > firstBrace) {
        try {
          parsed = JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
        } catch {
          throw new Error(
            `Unstructured model output rejected (${meta.modelId || 'unknown'}): expected JSON object`
          );
        }
      } else {
        throw new Error(
          `Unstructured model output rejected (${meta.modelId || 'unknown'}): expected JSON object`
        );
      }
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Model response must be a JSON object');
  }

  const normalized = {
    status: ['completed', 'failed', 'delegate'].includes(parsed.status)
      ? parsed.status
      : 'failed',
    summary: typeof parsed.summary === 'string' && parsed.summary.trim()
      ? parsed.summary.trim()
      : 'No summary provided',
    files_modified: Array.isArray(parsed.files_modified) ? parsed.files_modified : [],
    file_changes: Array.isArray(parsed.file_changes) ? parsed.file_changes : [],
    completed: Array.isArray(parsed.completed) ? parsed.completed : [],
    failed: Array.isArray(parsed.failed) ? parsed.failed : [],
    uncertain: Array.isArray(parsed.uncertain) ? parsed.uncertain : [],
    tests: {
      passed: Number(parsed.tests?.passed ?? 0),
      failed: Number(parsed.tests?.failed ?? 0),
    },
    next_action: typeof parsed.next_action === 'string' ? parsed.next_action : 'Verify changes',
    confidence: Math.max(0, Math.min(1, Number(parsed.confidence ?? 0.5))),
    delegate: parsed.delegate && parsed.delegate.action === 'delegate' ? parsed.delegate : null,
    tokensUsed: Number(parsed.tokensUsed ?? meta.tokensUsed ?? 850),
    mode: parsed.mode || meta.mode || 'sandbox',
  };

  // Ensure files_modified stays consistent with file_changes
  if (normalized.file_changes.length > 0 && normalized.files_modified.length === 0) {
    normalized.files_modified = normalized.file_changes.map((c) => c.path);
  }

  return normalized;
}
