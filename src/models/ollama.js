import { ModelAdapter, validateStructuredResult } from './base.js';
import { runSandboxModel } from './sandboxCodeEngine.js';

/**
 * Ollama Adapter supporting both:
 * 1) Local Ollama models via user's terminal (`http://127.0.0.1:11434/api/chat`)
 * 2) Ollama Cloud models (`https://ollama.com/api/chat` with `OLLAMA_API_KEY`)
 *
 * Assigned to the `cheap` / local-first tier for lower-complexity tasks,
 * scaffolding, simple edits, README maintenance, and delegated cleanup.
 */
export class OllamaAdapter extends ModelAdapter {
  constructor(options = {}) {
    super({
      id: options.id || 'ollama-local',
      provider: 'ollama',
      displayName: options.displayName || 'Ollama (Local / Cloud)',
      modelName: options.modelName || process.env.OLLAMA_MODEL || 'qwen2.5-coder:7b',
      tier: options.tier || 'cheap',
      role: options.role || 'Local / Ollama Cloud (Lower Tasks)',
      costPer1kTokens: options.costPer1kTokens ?? 0,
      capabilities: options.capabilities || [
        'coding',
        'simple_code_edit',
        'scaffolding',
        'readme_update',
        'local_execution',
      ],
    });
    this.credentialsManager = options.credentialsManager || null;
  }

  getConfig() {
    if (this.credentialsManager) {
      return this.credentialsManager.getOllamaConfig();
    }
    return {
      enabled: Boolean(process.env.OLLAMA_API_KEY || process.env.OLLAMA_ENABLED === 'true'),
      mode: process.env.OLLAMA_MODE || (process.env.OLLAMA_API_KEY ? 'cloud' : 'local'),
      host: process.env.OLLAMA_HOST || 'http://127.0.0.1:11434',
      model: process.env.OLLAMA_MODEL || this.modelName,
      apiKey: process.env.OLLAMA_API_KEY || '',
    };
  }

  hasLiveApiKey() {
    const cfg = this.getConfig();
    if (cfg.mode === 'cloud') {
      return Boolean(cfg.apiKey);
    }
    return Boolean(cfg.enabled);
  }

  async execute(task, context) {
    const cfg = this.getConfig();
    const activeModel = cfg.model || this.modelName;
    this.modelName = activeModel;

    if (this.hasLiveApiKey() && context.forceSandbox !== true) {
      const prompt = this.buildStructuredPrompt(task, context);
      const isCloud = cfg.mode === 'cloud';
      const baseHost = isCloud
        ? 'https://ollama.com'
        : String(cfg.host || 'http://127.0.0.1:11434').replace(/\/+$/, '');
      const url = `${baseHost}/api/chat`;

      const headers = { 'Content-Type': 'application/json' };
      if (isCloud && cfg.apiKey) {
        headers.Authorization = `Bearer ${cfg.apiKey}`;
      }

      const res = await fetch(url, {
        method: 'POST',
        signal: AbortSignal.timeout(45_000),
        headers,
        body: JSON.stringify({
          model: activeModel,
          stream: false,
          format: 'json',
          options: { temperature: 0.2 },
          messages: [
            { role: 'system', content: prompt.system },
            { role: 'user', content: prompt.user },
          ],
        }),
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Ollama (${cfg.mode}) error (${res.status}): ${errText}`);
      }

      const data = await res.json();
      const rawText = data?.message?.content;
      const tokensUsed = (data?.prompt_eval_count || 0) + (data?.eval_count || 0) || 650;
      return validateStructuredResult(rawText, {
        modelId: this.id,
        tokensUsed,
        mode: isCloud ? 'ollama-cloud' : 'ollama-local',
      });
    }

    const sandboxRaw = await runSandboxModel({ adapter: this, task, context });
    return validateStructuredResult(sandboxRaw, { modelId: this.id, mode: 'sandbox' });
  }
}
