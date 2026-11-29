/**
 * Task Planner: breaks down a user coding objective into structured tasks
 * with complexity, securityRisk, and reasoning metadata for the Model Router.
 */
export class TaskPlanner {
  planForGoal(goal, options = {}) {
    const normalized = String(goal || '').toLowerCase();

    // Flagship Hackathon Demo Preset: only trigger when goal matches auth/JWT or is empty
    const isAuthGoal = /auth|jwt|refresh[- ]?token|login/.test(normalized);
    if (isAuthGoal || (options.preset === 'auth-demo' && !normalized.trim())) {
      return [
        {
          id: 'auth-001',
          description: 'Implement user store with scrypt password hashing and unit tests',
          complexity: 'low',
          securityRisk: 'low',
          requiredReasoning: 'standard',
          simulateEscalation: false,
        },
        {
          id: 'auth-002',
          description: 'Implement JWT access & refresh-token rotation with concurrency safety',
          complexity: 'low', // Starts on cheap model to showcase failure detection -> escalation
          securityRisk: 'medium',
          requiredReasoning: 'standard',
          simulateEscalation: true,
        },
        {
          id: 'auth-003',
          description: 'Implement auth controller endpoints (register, login, refresh, logout) & integration tests',
          complexity: 'medium',
          securityRisk: 'medium',
          requiredReasoning: 'integration',
          simulateEscalation: false,
        },
      ];
    }

    const cleanGoal = String(goal || 'Build modular backend service').trim();
    const isFrontendOrGame = /\b(game|dino|runner|canvas|arcade|ui|frontend|html|website|landing|calculator|todo)\b/i.test(
      cleanGoal
    );

    if (isFrontendOrGame) {
      return [
        {
          id: 'app-001',
          description: `Design core state machine, physics/logic engine, and unit tests for: ${cleanGoal}`,
          complexity: 'low',
          securityRisk: 'low',
          requiredReasoning: 'standard',
          simulateEscalation: false,
        },
        {
          id: 'app-002',
          description: `Build polished interactive index.html UI/canvas, progressive difficulty/objects, and localStorage persistence (no backend server needed) for: ${cleanGoal}`,
          complexity: 'medium',
          securityRisk: 'low',
          requiredReasoning: 'deep',
          simulateEscalation: Boolean(options.demonstrateEscalation),
        },
        {
          id: 'app-003',
          description: `Verify contract consistency between index.html and src/ modules plus edge-case tests for: ${cleanGoal}`,
          complexity: 'medium',
          securityRisk: 'low',
          requiredReasoning: 'integration',
          simulateEscalation: false,
        },
      ];
    }

    // Generic backend/library breakdown for non-UI objectives
    return [
      {
        id: 'task-001',
        description: `Scaffold core data model and validation for: ${cleanGoal}`,
        complexity: 'low',
        securityRisk: 'low',
        requiredReasoning: 'standard',
        simulateEscalation: false,
      },
      {
        id: 'task-002',
        description: `Implement primary business logic and edge-case handling for: ${cleanGoal}`,
        complexity: 'low',
        securityRisk: /auth|pay|crypto|secret|token|admin/i.test(cleanGoal) ? 'high' : 'medium',
        requiredReasoning: 'deep',
        simulateEscalation: Boolean(options.demonstrateEscalation),
      },
      {
        id: 'task-003',
        description: `Add integration tests and verify API contracts for: ${cleanGoal}`,
        complexity: 'medium',
        securityRisk: 'low',
        requiredReasoning: 'integration',
        simulateEscalation: false,
      },
    ];
  }
}
