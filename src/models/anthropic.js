import { ModelAdapter, validateStructuredResult } from './base.js';
import { runSandboxModel } from './sandboxCodeEngine.js';

export class AnthropicAdapter extends ModelAdapter {
  constructor(options = {}) {
    super({
      id: options.id || 'anthropic-claude',
      provider: 'anthropic',
      displayName: options.displayName || 'Claude Sonnet 4',
      modelName: options.modelName || 'claude-sonnet-4-20250514',
      tier: options.tier || 'strong',
      role: options.role || 'Security & Architecture AI',
      costPer1kTokens: options.costPer1kTokens ?? 0.008,
      capabilities: options.capabilities || [
        'coding',
        'security',
        'architecture',
        'debugging',
        'review',
        'escalation_specialist',
      ],
    });
  }

  hasLiveApiKey() {
    return Boolean(process.env.ANTHROPIC_API_KEY);
  }

  async execute(task, context) {
    if (this.hasLiveApiKey() && context.forceSandbox !== true) {
      const prompt = this.buildStructuredPrompt(task, context);
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal: AbortSignal.timeout(45_000),
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': process.env.ANTHROPIC_API_KEY,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: this.modelName,
          max_tokens: 4096,
          temperature: 0.2,
          system: prompt.system,
          messages: [{ role: 'user', content: prompt.user }],
        }),
      });
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Anthropic API error (${res.status}): ${errText}`);
      }
      const data = await res.json();
      const rawText = data?.content?.[0]?.text;
      const tokensUsed =
        (data?.usage?.input_tokens || 0) + (data?.usage?.output_tokens || 0) || 1600;
      return validateStructuredResult(rawText, { modelId: this.id, tokensUsed, mode: 'live' });
    }

    const sandboxRaw = await runSandboxModel({ adapter: this, task, context });
    return validateStructuredResult(sandboxRaw, { modelId: this.id, mode: 'sandbox' });
  }
}
