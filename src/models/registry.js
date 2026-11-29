import { GeminiAdapter } from './gemini.js';
import { OpenAIAdapter } from './openai.js';
import { AnthropicAdapter } from './anthropic.js';
import { OllamaAdapter } from './ollama.js';

/**
 * Registry of all configured model adapters plus live execution telemetry
 * (calls, successes, failures, hallucination overrides, tokens, estimated cost).
 */
export class ModelRegistry {
  constructor({ credentialsManager = null } = {}) {
    this.credentialsManager = credentialsManager;
    this.adapters = new Map();
    this.stats = new Map();
    this.registerDefaults();
  }

  registerDefaults() {
    const defaults = [
      new OllamaAdapter({
        id: 'ollama-local',
        displayName: 'Ollama (Local / Cloud)',
        tier: 'cheap',
        role: 'Local & Cloud AI (Lower Tasks)',
        costPer1kTokens: 0,
        capabilities: ['coding', 'simple_code_edit', 'scaffolding', 'readme_update', 'local_execution'],
        credentialsManager: this.credentialsManager,
      }),
      new GeminiAdapter({
        id: 'gemini-flash',
        displayName: 'Gemini 3 Flash',
        modelName: 'gemini-3-flash-preview',
        tier: 'cheap',
        role: 'Coding AI (Cheap)',
        costPer1kTokens: 0.0002,
        capabilities: ['coding', 'simple_code_edit', 'scaffolding', 'readme_update'],
        credentialsManager: this.credentialsManager,
      }),
      new OpenAIAdapter({
        id: 'openai-gpt4o',
        displayName: 'GPT-4o',
        tier: 'medium',
        role: 'Review & Test AI (Medium)',
        costPer1kTokens: 0.0025,
        capabilities: ['coding', 'testing', 'review', 'integration'],
      }),
      new AnthropicAdapter({
        id: 'anthropic-claude',
        displayName: 'Claude Sonnet 4',
        tier: 'strong',
        role: 'Security & Escalation AI (Strong)',
        costPer1kTokens: 0.008,
        capabilities: ['coding', 'security', 'architecture', 'debugging', 'escalation_specialist'],
      }),
    ];

    for (const adapter of defaults) {
      this.register(adapter);
    }
  }

  register(adapter) {
    this.adapters.set(adapter.id, adapter);
    this.stats.set(adapter.id, {
      calls: 0,
      successes: 0,
      failures: 0,
      hallucinationsCaught: 0,
      delegationsIssued: 0,
      tokensUsed: 0,
      estimatedCostUsd: 0,
      status: 'idle',
      lastTaskId: null,
      billingBlocked: false,
      lastError: null,
    });
  }

  resetStats() {
    for (const [id] of this.adapters) {
      this.stats.set(id, {
        calls: 0,
        successes: 0,
        failures: 0,
        hallucinationsCaught: 0,
        delegationsIssued: 0,
        tokensUsed: 0,
        estimatedCostUsd: 0,
        status: 'idle',
        lastTaskId: null,
        billingBlocked: false,
        lastError: null,
      });
    }
  }

  markBillingBlocked(id, reason) {
    const st = this.stats.get(id);
    if (st) {
      st.billingBlocked = true;
      st.lastError = reason;
    }
  }

  isBillingBlocked(id) {
    return Boolean(this.stats.get(id)?.billingBlocked);
  }

  get(id) {
    return this.adapters.get(id) || null;
  }

  getNextAvailable(preferredOrder = ['gemini-flash', 'ollama-local', 'openai-gpt4o', 'anthropic-claude'], { requireLive = true } = {}) {
    for (const id of preferredOrder) {
      const adapter = this.get(id);
      if (!adapter || this.isBillingBlocked(adapter.id)) continue;
      if (!requireLive || adapter.hasLiveApiKey()) return adapter;
    }
    for (const adapter of this.adapters.values()) {
      if (!this.isBillingBlocked(adapter.id) && (!requireLive || adapter.hasLiveApiKey())) {
        return adapter;
      }
    }
    return null;
  }

  getByTier(tier) {
    if (tier === 'cheap') {
      const ollama = this.get('ollama-local');
      if (ollama && ollama.hasLiveApiKey() && !this.isBillingBlocked(ollama.id)) {
        return ollama;
      }
      const gemini = this.get('gemini-flash');
      if (gemini && !this.isBillingBlocked(gemini.id)) return gemini;
      return this.getNextAvailable(['ollama-local', 'gemini-flash', 'openai-gpt4o', 'anthropic-claude'], {
        requireLive: this.hasAnyLiveKey(),
      });
    }
    if (tier === 'medium') {
      const openai = this.get('openai-gpt4o');
      if (openai && !this.isBillingBlocked(openai.id) && (openai.hasLiveApiKey() || !this.hasAnyLiveKey())) {
        return openai;
      }
      const availableLive = this.getNextAvailable(['gemini-flash', 'ollama-local', 'anthropic-claude'], { requireLive: true });
      if (availableLive) return availableLive;
    }
    if (tier === 'strong') {
      const anthropic = this.get('anthropic-claude');
      if (anthropic && !this.isBillingBlocked(anthropic.id) && (anthropic.hasLiveApiKey() || !this.hasAnyLiveKey())) {
        return anthropic;
      }
      const availableLive = this.getNextAvailable(['openai-gpt4o', 'gemini-flash', 'ollama-local'], { requireLive: true });
      if (availableLive) return availableLive;
    }
    for (const adapter of this.adapters.values()) {
      if (adapter.tier === tier && !this.isBillingBlocked(adapter.id)) return adapter;
    }
    const fallback = this.getNextAvailable(undefined, { requireLive: true });
    if (fallback) return fallback;

    return this.getNextAvailable(undefined, { requireLive: false });
  }

  hasAnyLiveKey() {
    return [...this.adapters.values()].some((a) => a.hasLiveApiKey() && !this.isBillingBlocked(a.id));
  }

  getStrongest() {
    const strong = this.get('anthropic-claude');
    if (strong && !this.isBillingBlocked(strong.id)) return strong;
    const nonBlockedLive = this.getNextAvailable(['openai-gpt4o', 'gemini-flash', 'ollama-local'], { requireLive: true });
    if (nonBlockedLive) return nonBlockedLive;
    const nonBlocked = [...this.adapters.values()].reverse().find((a) => !this.isBillingBlocked(a.id));
    return nonBlocked || null;
  }

  getCheapest() {
    const ollama = this.get('ollama-local');
    if (ollama && ollama.hasLiveApiKey()) {
      return ollama;
    }
    return this.get('gemini-flash') || [...this.adapters.values()][0];
  }

  setStatus(id, status, lastTaskId = null) {
    const st = this.stats.get(id);
    if (st) {
      st.status = status;
      if (lastTaskId) st.lastTaskId = lastTaskId;
    }
  }

  recordExecution(id, { success, hallucinated = false, delegated = false, tokensUsed = 0 }) {
    const adapter = this.adapters.get(id);
    const st = this.stats.get(id);
    if (!adapter || !st) return;

    st.calls += 1;
    if (success) st.successes += 1;
    else st.failures += 1;
    if (hallucinated) st.hallucinationsCaught += 1;
    if (delegated) st.delegationsIssued += 1;
    st.tokensUsed += tokensUsed;
    st.estimatedCostUsd = Number(
      (st.estimatedCostUsd + (tokensUsed / 1000) * adapter.costPer1kTokens).toFixed(5)
    );
    st.status = 'idle';
  }

  listWithStats() {
    return [...this.adapters.values()].map((adapter) => {
      const st = this.stats.get(adapter.id) || {};
      const successRate = st.calls > 0 ? Math.round((st.successes / st.calls) * 100) : 100;
      return {
        id: adapter.id,
        provider: adapter.provider,
        displayName: adapter.displayName,
        modelName: adapter.modelName,
        tier: adapter.tier,
        role: adapter.role,
        costPer1kTokens: adapter.costPer1kTokens,
        capabilities: adapter.capabilities,
        liveApiConfigured: adapter.hasLiveApiKey(),
        stats: {
          ...st,
          successRate,
        },
      };
    });
  }

  getTierUtilization() {
    const tiers = {
      cheap: { calls: 0, tokens: 0, successes: 0, failures: 0 },
      medium: { calls: 0, tokens: 0, successes: 0, failures: 0 },
      strong: { calls: 0, tokens: 0, successes: 0, failures: 0 },
    };
    let totalCalls = 0;

    for (const adapter of this.adapters.values()) {
      const st = this.stats.get(adapter.id);
      if (!st) continue;
      tiers[adapter.tier].calls += st.calls;
      tiers[adapter.tier].tokens += st.tokensUsed;
      tiers[adapter.tier].successes += st.successes;
      tiers[adapter.tier].failures += st.failures;
      totalCalls += st.calls;
    }

    for (const tier of Object.keys(tiers)) {
      tiers[tier].percent =
        totalCalls > 0 ? Math.round((tiers[tier].calls / totalCalls) * 100) : 0;
    }

    return { totalCalls, tiers };
  }
}
