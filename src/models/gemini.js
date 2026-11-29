import { ModelAdapter, validateStructuredResult } from './base.js';
import { runSandboxModel } from './sandboxCodeEngine.js';

export class GeminiAdapter extends ModelAdapter {
  constructor(options = {}) {
    super({
      id: options.id || 'gemini-flash',
      provider: 'gemini',
      displayName: options.displayName || 'Gemini 3 Flash',
      modelName: options.modelName || 'gemini-3-flash-preview',
      tier: options.tier || 'cheap',
      role: options.role || 'Coding AI & README Manager',
      costPer1kTokens: options.costPer1kTokens ?? 0.0002,
      capabilities: options.capabilities || ['coding', 'simple_code_edit', 'readme_update', 'scaffolding'],
    });
    this.credentialsManager = options.credentialsManager || null;
  }

  getAuth() {
    if (this.credentialsManager) {
      return this.credentialsManager.getGeminiAuth();
    }
    if (process.env.GEMINI_API_KEY) {
      return { type: 'apiKey', token: process.env.GEMINI_API_KEY };
    }
    return null;
  }

  hasLiveApiKey() {
    return Boolean(this.getAuth());
  }

  async execute(task, context) {
    const auth = this.getAuth();
    if (auth && context.forceSandbox !== true) {
      const prompt = this.buildStructuredPrompt(task, context);
      const candidates = [
        this.modelName,
        'gemini-3-flash-preview',
        'gemini-3.1-flash-lite-preview',
        'gemini-flash-latest',
      ].filter((v, i, arr) => v && arr.indexOf(v) === i);

      let lastErr = null;
      for (const candidateModel of candidates) {
        const url =
          auth.type === 'apiKey'
            ? `https://generativelanguage.googleapis.com/v1beta/models/${candidateModel}:generateContent?key=${auth.token}`
            : `https://generativelanguage.googleapis.com/v1beta/models/${candidateModel}:generateContent`;
        const headers = { 'Content-Type': 'application/json' };
        if (auth.type === 'oauth') {
          headers.Authorization = `Bearer ${auth.token}`;
        }

        const res = await fetch(url, {
          method: 'POST',
          headers,
          signal: AbortSignal.timeout(45_000),
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: prompt.system }] },
            contents: [{ role: 'user', parts: [{ text: prompt.user }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.2,
              maxOutputTokens: 8192,
            },
          }),
        });
        if (res.ok) {
          this.modelName = candidateModel;
          const data = await res.json();
          const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          const tokensUsed = data?.usageMetadata?.totalTokenCount || 900;
          return validateStructuredResult(rawText, { modelId: this.id, tokensUsed, mode: 'live' });
        }

        const errText = await res.text();
        lastErr = new Error(`Gemini API error (${res.status}): ${errText}`);
        if (res.status !== 404 && res.status !== 503 && res.status !== 429) {
          throw lastErr;
        }
      }
      throw lastErr;
    }

    const sandboxRaw = await runSandboxModel({ adapter: this, task, context });
    return validateStructuredResult(sandboxRaw, { modelId: this.id, mode: 'sandbox' });
  }
}
