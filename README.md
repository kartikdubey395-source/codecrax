# ModelMESH (CodeCrax) — AI Software-Development Orchestration Platform

A Liquid Glass multi-model AI software-development orchestration platform where multiple AI tiers (`Ollama Local/Cloud`, `Gemini 3 Flash`, `GPT-4o`, `Claude Sonnet 4`) collaborate inside **one shared `/project` repository**, governed by structured JSON output contracts, evidence-first verification (`node --test`), hallucination detection, automatic API failover & escalation with full context handoff, hierarchical delegation, and a final developer review gate.

## Quick Start

```bash
npm install
npm start
```

Open **http://localhost:3000** in your browser, connect optional API keys / Ollama / Google OAuth via **Connect Models**, or run directly in **Sandbox Mode**.

Run automated integration tests:

```bash
npm test
```

## Deploy via GitHub

Because ModelMESH runs an Express backend, Server-Sent Events (`/api/events`), a shared `/project` filesystem workspace, and `node --test` verification child processes, deploy it to any GitHub-connected Node/Docker host (static-only hosts like GitHub Pages cannot run the backend).

### Option 1: One-Click Deploy on Render (via `render.yaml`)
1. Push this repo to GitHub (`https://github.com/kartikdubey395-source/codecrax`).
2. Open: **https://render.com/deploy?repo=https://github.com/kartikdubey395-source/codecrax** (or in Render Dashboard: **New → Blueprint** → select `kartikdubey395-source/codecrax`).
3. Render reads [`render.yaml`](./render.yaml), runs `npm install` + `npm start`, and deploys automatically on every push to `main`.
4. Optionally add `GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, or `OLLAMA_API_KEY` in Render Environment Variables (or connect them live in the UI via **Connect Models**).

### Option 2: Railway / Fly.io / Any Docker Host (via `Dockerfile`)
- **Railway**: **New Project → Deploy from GitHub Repo** → select `kartikdubey395-source/codecrax` (auto-detects `Dockerfile` / `package.json`).
- **Docker**:
  ```bash
  docker build -t modelmesh .
  docker run -p 3000:3000 modelmesh
  ```

## Optional Environment Variables (`.env.example`)
- `GEMINI_API_KEY`
- `OPENAI_API_KEY`
- `ANTHROPIC_API_KEY`
- `OLLAMA_API_KEY` / `OLLAMA_HOST` / `OLLAMA_MODEL`
- `GOOGLE_OAUTH_CLIENT_ID`

## Architecture & Key Modules

- `src/server.js` — Express server + SSE stream + `/preview` static product server
- `src/orchestrator/engine.js` — Orchestration loop, escalation, context handoff, delegation, API key failover, pause/resume/stop, developer send-back
- `src/orchestrator/planner.js` — Domain-aware task planner
- `src/orchestrator/router.js` — Rule + live-metric model router
- `src/orchestrator/verifier.js` — Syntax, HTML contract, and `node --test` verifier + hallucination detector
- `src/models/` — `ModelAdapter` interface (`base.js`, `ollama.js`, `gemini.js`, `openai.js`, `anthropic.js`, `registry.js`, `credentialsManager.js`)
- `src/state/` — `StateManager` (`PROJECT_STATE.json`) & `ReadmeManager` (`README.md`)
- `src/workspace/` — Single shared `/project` workspace manager, diff generator, and terminal bridge
- `public/` — ModelMESH Liquid Glass dashboard, live SVG API Key Graph, and Final Product Terminal
