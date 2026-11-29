import { createOrchestratorServer } from '../src/server.js';

const { app, credentialsManager } = createOrchestratorServer();
await credentialsManager.loadEnvLocal();

export default app;
