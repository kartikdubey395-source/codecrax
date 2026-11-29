# CodeCrax — AI Software-Development Orchestration Platform (MVP)

An event-driven, multi-model AI orchestration platform where multiple AI tiers (`Gemini Flash`, `GPT-4o`, `Claude Sonnet 4`) collaborate inside **one shared `/project` repository**, governed by structured JSON contracts, evidence-first verification (`npm test`), hallucination detection, automatic escalation with full context handoff, hierarchical delegation, and a final developer verification gate.

## Quick Start

```bash
npm install
npm start
```

Open **http://localhost:3000** in your browser and click **▶ Run Orchestrator**.

Run automated integration tests:

```bash
npm test
```

## Optional Live LLM API Keys

By default, the platform runs with the built-in **Deterministic Sandbox Code Engine** (writing real `.js` modules and `node:test` suites into `/project` and running real `node --test` verification). To enable live LLM calls for any adapter, set:

- `GEMINI_API_KEY`
- `OPENAI_API_KEY`
- `ANTHROPIC_API_KEY`

## Architecture & Key Modules

- `src/server.js` — Express server (`POST /api/project`, `POST /api/tasks`, `POST /api/execute`, `POST /api/verify`, `GET /api/state`, `GET /api/logs`, `GET /api/models`, `GET /api/file`, `GET /api/diff`, `GET /api/events`)
- `src/orchestrator/engine.js` — Main orchestration loop, escalation, context handoff, delegation, developer send-back
- `src/orchestrator/planner.js` — Task planner
- `src/orchestrator/router.js` — Rule + live-metric model router
- `src/orchestrator/verifier.js` — Real syntax + `node --test` verifier and hallucination override detector
- `src/models/` — Unified `ModelAdapter` interface (`base.js`, `gemini.js`, `openai.js`, `anthropic.js`, `registry.js`)
- `src/state/` — `StateManager` (`PROJECT_STATE.json`) & `ReadmeManager` (`README.md`)
- `src/workspace/workspaceManager.js` — Single shared `/project` workspace manager and diff tracker
- `public/` — Live SSE orchestration dashboard & final developer verification UI
