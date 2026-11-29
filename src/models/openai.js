import { ModelAdapter, validateStructuredResult } from './base.js';
import { runSandboxModel } from './sandboxCodeEngine.js';

export class OpenAIAdapter extends ModelAdapter {
  constructor(options = {}) {
    super({
      id: options.id || 'openai-gpt4o',
      provider: 'openai',
      displayName: options.displayName || 'GPT-4o',
      modelName: options.modelName || 'gpt-4o',
      tier: options.tier || 'medium',
      role: options.role || 'Integration & Test AI',
      costPer1kTokens: options.costPer1kTokens ?? 0.0025,
      capabilities: options.capabilities || ['coding', 'testing', 'review', 'integration'],
    });
  }

  hasLiveApiKey() {
    return Boolean(process.env.OPENAI_API_KEY);
  }

  async execute(task, context) {
    if (this.hasLiveApiKey() && context.forceSandbox !== true) {
      const prompt = this.buildStructuredPrompt(task, context);
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        signal: AbortSignal.timeout(45_000),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: this.modelName,
          response_format: { type: 'json_object' },
          temperature: 0.2,
          messages: [
            { role: 'system', content: prompt.system },
            { role: 'user', content: prompt.user },
          ],
        }),
      });
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`OpenAI API error (${res.status}): ${errText}`);
      }
      const data = await res.json();
      const rawText = data?.choices?.[0]?.message?.content;
      const tokensUsed = data?.usage?.total_tokens || 1100;
      return validateStructuredResult(rawText, { modelId: this.id, tokensUsed, mode: 'live' });
    }

    const sandboxRaw = await runSandboxModel({ adapter: this, task, context });
    return validateStructuredResult(sandboxRaw, { modelId: this.id, mode: 'sandbox' });
  }
}
