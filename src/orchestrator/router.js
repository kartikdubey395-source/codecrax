/**
 * Rule-based + execution-metric Model Router.
 * Deliberately deterministic and transparent (no opaque ML router needed in v1):
 * considers complexity, security risk, previous failures, attempts, required reasoning,
 * live model performance, cost, and context size.
 */
export class ModelRouter {
  constructor(modelRegistry) {
    this.registry = modelRegistry;
  }

  selectModel(task, context = {}) {
    const failedAttempts = Number(task.failedAttempts || 0);
    const attempts = Number(task.attempts || 0);
    const complexity = task.complexity || 'medium';
    const securityRisk = task.securityRisk || 'low';
    const requiredReasoning = task.requiredReasoning || 'standard';
    const contextSizeChars = Object.values(context.files || {}).join('').length;

    const reasons = [];
    let selectedTier = 'cheap';

    // Explicit escalation & high-risk override rules
    if (failedAttempts >= 2) {
      selectedTier = 'strong';
      reasons.push(`failedAttempts=${failedAttempts} (>=2) triggers strongest model escalation`);
    } else if (securityRisk === 'high' && failedAttempts >= 1) {
      selectedTier = 'strong';
      reasons.push('high securityRisk + prior failure escalates to strongest model');
    } else if (securityRisk === 'high' && complexity === 'high') {
      selectedTier = 'strong';
      reasons.push('high securityRisk + high complexity requires strongest model');
    } else if (failedAttempts === 1 && attempts >= 2) {
      selectedTier = 'medium';
      reasons.push(`retry exhausted on cheap tier (attempts=${attempts}); escalating to medium model`);
    } else if (complexity === 'high' || requiredReasoning === 'architecture') {
      selectedTier = 'strong';
      reasons.push(`complexity=${complexity} / reasoning=${requiredReasoning}`);
    } else if (complexity === 'medium' || securityRisk === 'medium' && attempts >= 2) {
      selectedTier = 'medium';
      reasons.push(`complexity=${complexity} routed to medium model`);
    } else if (contextSizeChars > 18_000) {
      selectedTier = 'medium';
      reasons.push(`large workspace context (${contextSizeChars} chars) routed to medium model`);
    } else {
      selectedTier = 'cheap';
      reasons.push(`low/initial complexity=${complexity} routed to cost-efficient model`);
    }

    // Factor in live measured model failure rate if cheap model is struggling globally
    let adapter = this.registry.getByTier(selectedTier);
    if (!adapter) {
      return {
        adapter: null,
        tier: selectedTier,
        reason: 'All configured models are billing-exhausted',
        factors: { complexity, securityRisk, failedAttempts, attempts, requiredReasoning, contextSizeChars },
      };
    }
    if (selectedTier === 'cheap' && adapter.id === 'ollama-local') {
      reasons.push(`Ollama (${adapter.modelName}) enabled -> prioritizing zero/low-cost local/cloud model`);
    }
    const models = this.registry.listWithStats();
    const chosenStats = models.find((m) => m.id === adapter.id)?.stats;
    if (chosenStats && chosenStats.calls >= 3 && chosenStats.successRate < 40 && selectedTier === 'cheap') {
      const mediumAdapter = this.registry.getByTier('medium');
      if (mediumAdapter) {
        selectedTier = mediumAdapter.tier;
        adapter = mediumAdapter;
        reasons.push(`cheap tier live successRate=${chosenStats.successRate}% -> bumped to ${mediumAdapter.displayName}`);
      }
    }

    return {
      adapter,
      tier: adapter.tier,
      reason: reasons.join('; '),
      factors: {
        complexity,
        securityRisk,
        failedAttempts,
        attempts,
        requiredReasoning,
        contextSizeChars,
        costPer1kTokens: adapter.costPer1kTokens,
        modelSuccessRate: chosenStats?.successRate ?? 100,
      },
    };
  }
}
