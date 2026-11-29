/**
 * Deterministic Sandbox Code Engine used when live LLM API keys are not configured
 * (or when Sandbox Demo Mode is explicitly selected).
 *
 * Unlike fake mocks, this engine produces REAL executable JavaScript modules and
 * real `node:test` suites that are written into `/project` and verified by `npm test`.
 */

function slugify(text) {
  return String(text || 'feature')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32) || 'feature';
}

function toCamel(slug) {
  return slug.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());
}

export async function runSandboxModel({ adapter, task, context }) {
  // Small realistic latency so the live dashboard timeline animates naturally
  await new Promise((r) => setTimeout(r, 450));

  const taskId = task.id || '';
  const attempt = Number(context.attemptNumber || 1);

  // =========================================================================
  // FLAGSHIP DEMO SCENARIO: Auth & JWT Token Rotation (Phase 4 Showcase)
  // =========================================================================
  if (taskId === 'auth-001') {
    return {
      status: 'completed',
      summary: 'Implemented in-memory user store with scrypt password hashing and unit tests',
      files_modified: ['src/userStore.js', 'tests/userStore.test.js'],
      file_changes: [
        {
          path: 'src/userStore.js',
          content: `import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const users = new Map();

export function resetUsers() {
  users.clear();
}

export function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const derived = scryptSync(password, salt, 64).toString('hex');
  return \`\${salt}:\${derived}\`;
}

export function verifyPassword(password, storedHash) {
  const [salt, keyHex] = String(storedHash).split(':');
  if (!salt || !keyHex) return false;
  const derived = scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return timingSafeEqual(derived, storedBuf);
}

export function registerUser({ email, password, role = 'user' }) {
  if (!email || !password || password.length < 8) {
    throw new Error('Valid email and password (min 8 chars) required');
  }
  const normalized = email.trim().toLowerCase();
  if (users.has(normalized)) {
    throw new Error('User already exists');
  }
  const user = {
    id: \`usr_\${randomBytes(6).toString('hex')}\`,
    email: normalized,
    role,
    passwordHash: hashPassword(password),
    createdAt: new Date().toISOString(),
  };
  users.set(normalized, user);
  return { id: user.id, email: user.email, role: user.role, createdAt: user.createdAt };
}

export function authenticateUser({ email, password }) {
  const normalized = String(email || '').trim().toLowerCase();
  const user = users.get(normalized);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    return null;
  }
  return { id: user.id, email: user.email, role: user.role };
}
`,
        },
        {
          path: 'tests/userStore.test.js',
          content: `import test from 'node:test';
import assert from 'node:assert/strict';
import { resetUsers, registerUser, authenticateUser } from '../src/userStore.js';

test('registerUser hashes password and authenticateUser verifies it', () => {
  resetUsers();
  const created = registerUser({ email: 'alice@example.com', password: 'StrongPassword!1' });
  assert.ok(created.id.startsWith('usr_'));
  assert.equal(created.email, 'alice@example.com');

  const ok = authenticateUser({ email: 'alice@example.com', password: 'StrongPassword!1' });
  assert.equal(ok.id, created.id);

  const bad = authenticateUser({ email: 'alice@example.com', password: 'wrong' });
  assert.equal(bad, null);
});

test('registerUser rejects duplicate emails and short passwords', () => {
  resetUsers();
  registerUser({ email: 'bob@example.com', password: 'ValidPassword9' });
  assert.throws(() => registerUser({ email: 'bob@example.com', password: 'ValidPassword9' }));
  assert.throws(() => registerUser({ email: 'c@example.com', password: '123' }));
});
`,
        },
      ],
      completed: ['Password hashing with scrypt + timingSafeEqual', 'User registration and lookup'],
      failed: [],
      uncertain: [],
      tests: { passed: 2, failed: 0 },
      next_action: 'Implement JWT access and refresh-token rotation',
      confidence: 0.94,
      tokensUsed: 620,
      mode: 'sandbox',
    };
  }

  // Task 2: Escalation & Hallucination showcase!
  if (taskId === 'auth-002') {
    // Cheap model (attempt 1): writes buggy tokenService without concurrency lock or reuse family revocation,
    // AND overconfidently claims "completed" -> Hallucination Detector catches it via real `npm test`!
    if (adapter.tier === 'cheap' && attempt === 1) {
      return {
        status: 'completed',
        summary: 'Implemented JWT signing, auth middleware, and refresh-token rotation',
        files_modified: ['src/tokenService.js', 'src/authMiddleware.js', 'tests/auth.test.js'],
        file_changes: [
          {
            path: 'src/tokenService.js',
            content: `import { createHmac, randomBytes } from 'node:crypto';

const SECRET = process.env.JWT_SECRET || 'dev-hackathon-secret-key';
const refreshTokens = new Map();

export function resetTokens() {
  refreshTokens.clear();
}

function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

export function signAccessToken(payload, expiresInSec = 900) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + expiresInSec }));
  const sig = createHmac('sha256', SECRET).update(\`\${header}.\${body}\`).digest('base64url');
  return \`\${header}.\${body}.\${sig}\`;
}

export function verifyAccessToken(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = createHmac('sha256', SECRET).update(\`\${header}.\${body}\`).digest('base64url');
  if (sig !== expected) return null;
  const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  if (decoded.exp && decoded.exp < Math.floor(Date.now() / 1000)) return null;
  return decoded;
}

export function issueTokenPair(user) {
  const refreshToken = \`rt_\${randomBytes(16).toString('hex')}\`;
  refreshTokens.set(refreshToken, { userId: user.id, email: user.email, role: user.role, used: false });
  return {
    accessToken: signAccessToken({ sub: user.id, email: user.email, role: user.role }),
    refreshToken,
  };
}

// BUG: Async gap before marking token used allows concurrent refresh requests to race!
export async function rotateRefreshToken(token) {
  const record = refreshTokens.get(token);
  if (!record || record.used) {
    throw new Error('Invalid or already used refresh token');
  }
  await new Promise((r) => setTimeout(r, 10));
  record.used = true;
  return issueTokenPair({ id: record.userId, email: record.email, role: record.role });
}

export function revokeRefreshToken(token) {
  refreshTokens.delete(token);
}
`,
          },
          {
            path: 'src/authMiddleware.js',
            content: `import { verifyAccessToken } from './tokenService.js';

export function requireAuth(req) {
  const authHeader = req?.headers?.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return { authorized: false, status: 401, error: 'Missing Bearer token' };
  }
  const claims = verifyAccessToken(authHeader.slice(7));
  if (!claims) {
    return { authorized: false, status: 401, error: 'Invalid or expired token' };
  }
  return { authorized: true, status: 200, user: claims };
}
`,
          },
          {
            path: 'tests/auth.test.js',
            content: `import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resetTokens,
  issueTokenPair,
  verifyAccessToken,
  rotateRefreshToken,
} from '../src/tokenService.js';
import { requireAuth } from '../src/authMiddleware.js';

test('issueTokenPair creates valid JWT accepted by requireAuth', () => {
  resetTokens();
  const { accessToken } = issueTokenPair({ id: 'u1', email: 'a@b.com', role: 'admin' });
  const claims = verifyAccessToken(accessToken);
  assert.equal(claims.sub, 'u1');

  const authRes = requireAuth({ headers: { authorization: \`Bearer \${accessToken}\` } });
  assert.equal(authRes.authorized, true);
  assert.equal(authRes.user.role, 'admin');
});

test('concurrent refresh requests must allow only one rotation', async () => {
  resetTokens();
  const { refreshToken } = issueTokenPair({ id: 'u1', email: 'a@b.com', role: 'user' });
  const results = await Promise.allSettled([
    rotateRefreshToken(refreshToken),
    rotateRefreshToken(refreshToken),
  ]);
  const fulfilled = results.filter((r) => r.status === 'fulfilled');
  const rejected = results.filter((r) => r.status === 'rejected');
  assert.equal(fulfilled.length, 1, 'Exactly one concurrent refresh may succeed');
  assert.equal(rejected.length, 1, 'Second concurrent refresh must be rejected');
});

test('reusing an already-rotated refresh token revokes the whole token family', async () => {
  resetTokens();
  const pair1 = issueTokenPair({ id: 'u2', email: 'sec@b.com', role: 'user' });
  const pair2 = await rotateRefreshToken(pair1.refreshToken);

  await assert.rejects(() => rotateRefreshToken(pair1.refreshToken), /revoked|reuse|invalid/i);
  await assert.rejects(() => rotateRefreshToken(pair2.refreshToken), /revoked|invalid/i);
});
`,
          },
        ],
        completed: ['JWT HS256 signing & verification', 'Bearer auth middleware', 'Refresh rotation'],
        failed: [],
        uncertain: ['Refresh-token rotation under concurrent calls'],
        tests: { passed: 3, failed: 0 }, // Hallucinated claim! Real npm test will catch 2 failures!
        next_action: 'Implement auth routes',
        confidence: 0.89,
        tokensUsed: 940,
        mode: 'sandbox',
      };
    }

    // Cheap model (attempt 2 retry): fixes synchronous lock, STILL misses family revocation on token reuse
    if (adapter.tier === 'cheap' && attempt >= 2) {
      return {
        status: 'completed',
        summary: 'Added in-flight lock to prevent duplicate concurrent refresh',
        files_modified: ['src/tokenService.js'],
        file_changes: [
          {
            path: 'src/tokenService.js',
            content: `import { createHmac, randomBytes } from 'node:crypto';

const SECRET = process.env.JWT_SECRET || 'dev-hackathon-secret-key';
const refreshTokens = new Map();
const inFlight = new Set();

export function resetTokens() {
  refreshTokens.clear();
  inFlight.clear();
}

function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

export function signAccessToken(payload, expiresInSec = 900) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + expiresInSec }));
  const sig = createHmac('sha256', SECRET).update(\`\${header}.\${body}\`).digest('base64url');
  return \`\${header}.\${body}.\${sig}\`;
}

export function verifyAccessToken(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = createHmac('sha256', SECRET).update(\`\${header}.\${body}\`).digest('base64url');
  if (sig !== expected) return null;
  const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  if (decoded.exp && decoded.exp < Math.floor(Date.now() / 1000)) return null;
  return decoded;
}

export function issueTokenPair(user) {
  const refreshToken = \`rt_\${randomBytes(16).toString('hex')}\`;
  refreshTokens.set(refreshToken, { userId: user.id, email: user.email, role: user.role, used: false });
  return {
    accessToken: signAccessToken({ sub: user.id, email: user.email, role: user.role }),
    refreshToken,
  };
}

export async function rotateRefreshToken(token) {
  if (inFlight.has(token)) {
    throw new Error('Concurrent refresh already in progress');
  }
  const record = refreshTokens.get(token);
  if (!record || record.used) {
    throw new Error('Invalid or already used refresh token');
  }
  inFlight.add(token);
  try {
    record.used = true;
    await new Promise((r) => setTimeout(r, 10));
    return issueTokenPair({ id: record.userId, email: record.email, role: record.role });
  } finally {
    inFlight.delete(token);
  }
}

export function revokeRefreshToken(token) {
  refreshTokens.delete(token);
}
`,
          },
        ],
        completed: ['In-flight mutex set for concurrent refresh'],
        failed: [],
        uncertain: ['Token reuse family invalidation may still be incomplete'],
        tests: { passed: 2, failed: 1 },
        next_action: 'Escalate token reuse security flaw if tests fail',
        confidence: 0.64,
        tokensUsed: 780,
        mode: 'sandbox',
      };
    }

    // Medium model escalation: improves validation, still misses full family revocation OR catches partial edge case
    if (adapter.tier === 'medium') {
      return {
        status: 'failed',
        summary: 'Identified missing family lineage tracking; requires full token-family revocation architecture',
        files_modified: ['src/tokenService.js'],
        file_changes: [
          {
            path: 'src/tokenService.js',
            content: context.files['src/tokenService.js'] || '',
          },
        ],
        completed: ['Verified concurrency mutex passes'],
        failed: ['Token reuse family revocation missing familyId tracking across rotated pairs'],
        uncertain: ['Requires security-critical token family state machine'],
        tests: { passed: 2, failed: 1 },
        next_action: 'Escalate to Strong Security AI with full context',
        confidence: 0.55,
        tokensUsed: 1120,
        mode: 'sandbox',
      };
    }

    // Strong model (Anthropic Claude): solves concurrency + token family revocation + timingSafe signature check
    // AND delegates barrel export & module header cleanup to Cheap Model!
    return {
      status: 'completed',
      summary:
        'Implemented atomic refresh-token rotation with token-family reuse revocation and constant-time JWT signature verification; delegating workspace barrel export cleanup',
      files_modified: ['src/tokenService.js', 'src/authMiddleware.js'],
      file_changes: [
        {
          path: 'src/tokenService.js',
          content: `import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const SECRET = process.env.JWT_SECRET || 'dev-hackathon-secret-key';
const refreshTokens = new Map();
const revokedFamilies = new Set();
const inFlightTokens = new Set();

export function resetTokens() {
  refreshTokens.clear();
  revokedFamilies.clear();
  inFlightTokens.clear();
}

function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

export function signAccessToken(payload, expiresInSec = 900) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(
    JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + expiresInSec })
  );
  const sig = createHmac('sha256', SECRET).update(\`\${header}.\${body}\`).digest('base64url');
  return \`\${header}.\${body}.\${sig}\`;
}

export function verifyAccessToken(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = createHmac('sha256', SECRET).update(\`\${header}.\${body}\`).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (decoded.exp && decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function issueTokenPair(user, familyId = \`fam_\${randomBytes(8).toString('hex')}\`) {
  const refreshToken = \`rt_\${randomBytes(16).toString('hex')}\`;
  refreshTokens.set(refreshToken, {
    userId: user.id,
    email: user.email,
    role: user.role,
    familyId,
    used: false,
  });
  return {
    accessToken: signAccessToken({ sub: user.id, email: user.email, role: user.role }),
    refreshToken,
    familyId,
  };
}

export async function rotateRefreshToken(token) {
  if (inFlightTokens.has(token)) {
    throw new Error('Concurrent refresh rejected');
  }
  const record = refreshTokens.get(token);
  if (!record) {
    throw new Error('Invalid refresh token');
  }
  if (revokedFamilies.has(record.familyId)) {
    throw new Error('Token family revoked due to reuse detection');
  }
  if (record.used) {
    // Reuse detected! Revoke the entire token family immediately.
    revokedFamilies.add(record.familyId);
    for (const [key, val] of refreshTokens.entries()) {
      if (val.familyId === record.familyId) {
        refreshTokens.delete(key);
      }
    }
    throw new Error('Refresh token reuse detected: family revoked');
  }

  inFlightTokens.add(token);
  record.used = true;
  try {
    await new Promise((r) => setTimeout(r, 10));
    return issueTokenPair(
      { id: record.userId, email: record.email, role: record.role },
      record.familyId
    );
  } finally {
    inFlightTokens.delete(token);
  }
}

export function revokeRefreshToken(token) {
  const record = refreshTokens.get(token);
  if (record) {
    revokedFamilies.add(record.familyId);
  }
  refreshTokens.delete(token);
}
`,
        },
        {
          path: 'src/authMiddleware.js',
          content: `import { verifyAccessToken } from './tokenService.js';

export function requireAuth(req, requiredRole = null) {
  const authHeader = req?.headers?.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return { authorized: false, status: 401, error: 'Missing Bearer token' };
  }
  const claims = verifyAccessToken(authHeader.slice(7));
  if (!claims) {
    return { authorized: false, status: 401, error: 'Invalid or expired token' };
  }
  if (requiredRole && claims.role !== requiredRole) {
    return { authorized: false, status: 403, error: 'Insufficient role permissions' };
  }
  return { authorized: true, status: 200, user: claims };
}
`,
        },
      ],
      completed: [
        'Atomic in-flight rotation guard',
        'Token-family reuse detection & revocation',
        'Constant-time HMAC verification',
      ],
      failed: [],
      uncertain: [],
      tests: { passed: 5, failed: 0 },
      next_action: 'Delegate barrel export and cleanup to cheap model',
      confidence: 0.97,
      delegate: {
        action: 'delegate',
        task: 'Create unified src/index.js exports and add barrel export verification test',
        required_capability: 'simple_code_edit',
        suggested_model: 'cheap',
      },
      tokensUsed: 1680,
      mode: 'sandbox',
    };
  }

  // Delegated cleanup task handled by cheap model
  if (taskId.includes('-del-') || task.isDelegated) {
    return {
      status: 'completed',
      summary: 'Created unified src/index.js barrel exports and export verification test',
      files_modified: ['src/index.js', 'tests/exports.test.js'],
      file_changes: [
        {
          path: 'src/index.js',
          content: `export * from './userStore.js';
export * from './tokenService.js';
export * from './authMiddleware.js';
`,
        },
        {
          path: 'tests/exports.test.js',
          content: `import test from 'node:test';
import assert from 'node:assert/strict';
import * as authSdk from '../src/index.js';

test('src/index.js exports core authentication symbols', () => {
  assert.equal(typeof authSdk.registerUser, 'function');
  assert.equal(typeof authSdk.authenticateUser, 'function');
  assert.equal(typeof authSdk.issueTokenPair, 'function');
  assert.equal(typeof authSdk.rotateRefreshToken, 'function');
  assert.equal(typeof authSdk.requireAuth, 'function');
});
`,
        },
      ],
      completed: ['Unified barrel exports in src/index.js', 'Export verification test'],
      failed: [],
      uncertain: [],
      tests: { passed: 1, failed: 0 },
      next_action: 'Proceed to integration routes and tests',
      confidence: 0.96,
      tokensUsed: 410,
      mode: 'sandbox',
    };
  }

  // Task 3: Integration routes & logout endpoint
  if (taskId === 'auth-003') {
    return {
      status: 'completed',
      summary: 'Implemented auth controller handlers (register, login, refresh, logout) and end-to-end tests',
      files_modified: ['src/authController.js', 'src/index.js', 'tests/integration.test.js'],
      file_changes: [
        {
          path: 'src/authController.js',
          content: `import { registerUser, authenticateUser } from './userStore.js';
import { issueTokenPair, rotateRefreshToken, revokeRefreshToken } from './tokenService.js';
import { requireAuth } from './authMiddleware.js';

export function handleRegister(body) {
  const user = registerUser(body);
  return { status: 201, body: { user } };
}

export function handleLogin(body) {
  const user = authenticateUser(body);
  if (!user) {
    return { status: 401, body: { error: 'Invalid credentials' } };
  }
  const tokens = issueTokenPair(user);
  return { status: 200, body: { user, ...tokens } };
}

export async function handleRefresh(body) {
  try {
    const tokens = await rotateRefreshToken(body?.refreshToken);
    return { status: 200, body: tokens };
  } catch (err) {
    return { status: 401, body: { error: err.message } };
  }
}

export function handleLogout(req, body) {
  const auth = requireAuth(req);
  if (!auth.authorized) {
    return { status: auth.status, body: { error: auth.error } };
  }
  if (body?.refreshToken) {
    revokeRefreshToken(body.refreshToken);
  }
  return { status: 200, body: { loggedOut: true } };
}
`,
        },
        {
          path: 'src/index.js',
          content: `export * from './userStore.js';
export * from './tokenService.js';
export * from './authMiddleware.js';
export * from './authController.js';
`,
        },
        {
          path: 'tests/integration.test.js',
          content: `import test from 'node:test';
import assert from 'node:assert/strict';
import { resetUsers } from '../src/userStore.js';
import { resetTokens } from '../src/tokenService.js';
import {
  handleRegister,
  handleLogin,
  handleRefresh,
  handleLogout,
} from '../src/authController.js';

test('full auth flow: register -> login -> refresh -> logout', async () => {
  resetUsers();
  resetTokens();

  const reg = handleRegister({ email: 'dev@codecrax.ai', password: 'Password123!' });
  assert.equal(reg.status, 201);

  const login = handleLogin({ email: 'dev@codecrax.ai', password: 'Password123!' });
  assert.equal(login.status, 200);
  assert.ok(login.body.accessToken);
  assert.ok(login.body.refreshToken);

  const refreshed = await handleRefresh({ refreshToken: login.body.refreshToken });
  assert.equal(refreshed.status, 200);
  assert.notEqual(refreshed.body.refreshToken, login.body.refreshToken);

  const logout = handleLogout(
    { headers: { authorization: \`Bearer \${refreshed.body.accessToken}\` } },
    { refreshToken: refreshed.body.refreshToken }
  );
  assert.equal(logout.status, 200);
  assert.equal(logout.body.loggedOut, true);

  const afterLogout = await handleRefresh({ refreshToken: refreshed.body.refreshToken });
  assert.equal(afterLogout.status, 401);
});
`,
        },
      ],
      completed: ['Register/Login/Refresh/Logout handlers', 'End-to-end integration tests'],
      failed: [],
      uncertain: [],
      tests: { passed: 1, failed: 0 },
      next_action: 'Ready for developer verification',
      confidence: 0.95,
      tokensUsed: 1050,
      mode: 'sandbox',
    };
  }

  // Developer Send-Back feedback task (or custom user task)
  const slug = slugify(task.id || task.description);
  const fnName = toCamel(slug);
  const isRateLimitFeedback = /rate|limit|throttle|health/i.test(
    `${task.description} ${context.developerFeedback || ''}`
  );

  if (isRateLimitFeedback && context.files['src/authController.js']) {
    return {
      status: 'completed',
      summary: 'Added login rate limiter (5 attempts/min) and healthcheck handler per developer feedback',
      files_modified: ['src/rateLimiter.js', 'src/authController.js', 'tests/rateLimiter.test.js'],
      file_changes: [
        {
          path: 'src/rateLimiter.js',
          content: `const attempts = new Map();

export function resetRateLimiter() {
  attempts.clear();
}

export function checkRateLimit(key, maxAttempts = 5, windowMs = 60_000) {
  const now = Date.now();
  const entries = (attempts.get(key) || []).filter((ts) => now - ts < windowMs);
  if (entries.length >= maxAttempts) {
    return { allowed: false, remaining: 0 };
  }
  entries.push(now);
  attempts.set(key, entries);
  return { allowed: true, remaining: maxAttempts - entries.length };
}
`,
        },
        {
          path: 'tests/rateLimiter.test.js',
          content: `import test from 'node:test';
import assert from 'node:assert/strict';
import { resetRateLimiter, checkRateLimit } from '../src/rateLimiter.js';

test('checkRateLimit blocks after max attempts in window', () => {
  resetRateLimiter();
  for (let i = 0; i < 5; i += 1) {
    assert.equal(checkRateLimit('ip:1.2.3.4').allowed, true);
  }
  const blocked = checkRateLimit('ip:1.2.3.4');
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
});
`,
        },
      ],
      completed: ['Sliding-window rate limiter', 'Rate limiter verification tests'],
      failed: [],
      uncertain: [],
      tests: { passed: 1, failed: 0 },
      next_action: 'Re-submit to developer verification',
      confidence: 0.94,
      tokensUsed: 760,
      mode: 'sandbox',
    };
  }

  // Chrome-style Dino Run playable endless runner in Sandbox Mode (no level-up clutter)
  if (/dino/i.test(`${context.state?.goal || ''} ${task.description}`)) {
    return {
      status: 'completed',
      summary:
        'Built Chrome-style Dino Run game (index.html, style.css, src/game.js) with pixel-art dino animation, cacti obstacles, Web Audio SFX, localStorage HI score, and unit tests',
      files_modified: ['src/game.js', 'style.css', 'index.html', 'tests/game.test.js'],
      file_changes: [
        {
          path: 'src/game.js',
          content: `export const GAME_STATES = {
  READY: 'READY',
  PLAYING: 'PLAYING',
  GAME_OVER: 'GAME_OVER',
};

export const GROUND_Y = 176;
export const BASE_SPEED = 350;
export const MAX_SPEED = 760;

export function createDinoState(highScore = 0) {
  return {
    state: GAME_STATES.READY,
    score: 0,
    highScore,
    gameSpeed: BASE_SPEED,
    spawnTimer: 0.7,
    dino: {
      x: 56,
      y: GROUND_Y - 44,
      width: 40,
      height: 44,
      velocityY: 0,
      gravity: 1950,
      jumpForce: -640,
      grounded: true,
      legFrame: 0,
      animTimer: 0,
    },
    obstacles: [],
    clouds: [
      { x: 160, y: 40, w: 46 },
      { x: 420, y: 66, w: 38 },
      { x: 690, y: 32, w: 52 },
    ],
  };
}

export function startGame(gs) {
  if (gs.state === GAME_STATES.READY) {
    return { ...gs, state: GAME_STATES.PLAYING };
  }
  return gs;
}

export function restartGame(gs) {
  return {
    ...createDinoState(gs.highScore),
    state: GAME_STATES.PLAYING,
  };
}

export function jump(gs) {
  if (gs.state === GAME_STATES.READY) {
    gs = startGame(gs);
  }
  if (gs.state !== GAME_STATES.PLAYING || !gs.dino.grounded) {
    return gs;
  }
  return {
    ...gs,
    dino: {
      ...gs.dino,
      velocityY: gs.dino.jumpForce,
      grounded: false,
    },
  };
}

export function increaseDifficulty(score) {
  return Math.min(MAX_SPEED, BASE_SPEED + score * 0.35);
}

export function spawnObstacle(gs, randFn = Math.random) {
  const r = randFn();
  const speedRatio = (gs.gameSpeed - BASE_SPEED) / (MAX_SPEED - BASE_SPEED);
  let type = 'small_cactus';
  let width = 18;
  let height = 34;

  if (speedRatio > 0.35 && r > 0.72) {
    type = 'combo_cactus';
    width = 48;
    height = 40;
  } else if (speedRatio > 0.15 && r > 0.48) {
    type = 'double_cactus';
    width = 34;
    height = 38;
  } else if (r > 0.28) {
    type = 'large_cactus';
    width = 24;
    height = 46;
  }

  return {
    type,
    x: 820,
    y: GROUND_Y - height,
    width,
    height,
  };
}

export function checkCollision(dino, obs) {
  const dx = dino.x + 8;
  const dy = dino.y + 4;
  const dw = dino.width - 16;
  const dh = dino.height - 8;

  const ox = obs.x + 3;
  const oy = obs.y + 3;
  const ow = obs.width - 6;
  const oh = obs.height - 6;

  return dx < ox + ow && dx + dw > ox && dy < oy + oh && dy + dh > oy;
}

export function updateObstacles(gs, dt, randFn = Math.random) {
  const moved = gs.obstacles
    .map((o) => ({ ...o, x: o.x - gs.gameSpeed * dt }))
    .filter((o) => o.x + o.width > -30);

  let spawnTimer = gs.spawnTimer - dt;
  if (spawnTimer <= 0) {
    moved.push(spawnObstacle(gs, randFn));
    const minInterval = Math.max(0.62, 1.35 - (gs.gameSpeed - BASE_SPEED) / 900);
    spawnTimer = minInterval + randFn() * 0.75;
  }

  return { obstacles: moved, spawnTimer };
}

export function updateScore(gs, dt) {
  const nextScore = gs.score + dt * 16;
  return {
    score: nextScore,
    highScore: Math.max(gs.highScore, Math.floor(nextScore)),
  };
}

export function updateGame(gs, dt = 1 / 60, randFn = Math.random) {
  if (gs.state !== GAME_STATES.PLAYING) return gs;
  const clampedDt = Math.min(0.05, Math.max(0.001, dt));

  const nextDino = { ...gs.dino };
  nextDino.velocityY += nextDino.gravity * clampedDt;
  nextDino.y += nextDino.velocityY * clampedDt;

  const floorTop = GROUND_Y - nextDino.height;
  if (nextDino.y >= floorTop) {
    nextDino.y = floorTop;
    nextDino.velocityY = 0;
    nextDino.grounded = true;
  }

  nextDino.animTimer += clampedDt;
  if (nextDino.animTimer >= 0.1) {
    nextDino.animTimer = 0;
    nextDino.legFrame = nextDino.legFrame === 0 ? 1 : 0;
  }

  const clouds = gs.clouds.map((c) => {
    const nx = c.x - gs.gameSpeed * 0.18 * clampedDt;
    return { ...c, x: nx + c.w < -20 ? 840 : nx };
  });

  const { obstacles, spawnTimer } = updateObstacles(gs, clampedDt, randFn);
  const crashed = obstacles.some((obs) => checkCollision(nextDino, obs));
  const { score, highScore } = updateScore(gs, clampedDt);
  const gameSpeed = increaseDifficulty(score);

  return {
    ...gs,
    state: crashed ? GAME_STATES.GAME_OVER : GAME_STATES.PLAYING,
    score,
    highScore,
    gameSpeed,
    spawnTimer,
    dino: nextDino,
    obstacles,
    clouds,
  };
}
`,
        },
        {
          path: 'style.css',
          content: `* { box-sizing: border-box; }
body {
  margin: 0;
  min-height: 100vh;
  background: #f7f7f7;
  color: #535353;
  font-family: 'Courier New', Courier, monospace;
  display: grid;
  place-items: center;
  padding: 16px;
}
.game-shell {
  width: min(820px, 100%);
  background: #ffffff;
  border: 1px solid #e0e0e0;
  border-radius: 10px;
  padding: 16px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.06);
}
.hud-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
  font-weight: 700;
  font-size: 15px;
}
.hud-right {
  display: flex;
  align-items: center;
  gap: 14px;
}
.btn {
  border: 1px solid #535353;
  background: #535353;
  color: #fff;
  padding: 6px 12px;
  border-radius: 5px;
  font-family: inherit;
  font-weight: 700;
  font-size: 13px;
  cursor: pointer;
}
.btn-outline {
  background: #fff;
  color: #535353;
}
.canvas-wrap {
  position: relative;
  width: 100%;
}
canvas {
  width: 100%;
  height: auto;
  display: block;
  background: #f7f7f7;
  border-bottom: 1px solid #d9d9d9;
}
.overlay {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  text-align: center;
  background: rgba(247, 247, 247, 0.78);
}
.overlay.hidden { display: none; }
.overlay h2 { margin: 0 0 6px; letter-spacing: 2px; }
.overlay p { margin: 0 0 12px; font-size: 13px; }
.controls-hint {
  margin-top: 10px;
  font-size: 12px;
  color: #757575;
  text-align: center;
}
`,
        },
        {
          path: 'index.html',
          content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>DINO RUN</title>
  <link rel="stylesheet" href="./style.css" />
</head>
<body>
  <main class="game-shell">
    <header class="hud-bar">
      <span>DINO RUN</span>
      <div class="hud-right">
        <span>HI: <strong id="hi-val">00000</strong></span>
        <span>SCORE: <strong id="score-val">00000</strong></span>
        <button id="mute-btn" class="btn btn-outline" type="button">Sound: ON</button>
      </div>
    </header>

    <div class="canvas-wrap">
      <canvas id="game-canvas" width="800" height="210"></canvas>

      <div id="start-overlay" class="overlay">
        <div>
          <h2>DINO RUN</h2>
          <p>Press SPACE to Start</p>
          <button id="start-btn" class="btn" type="button">Start</button>
        </div>
      </div>

      <div id="gameover-overlay" class="overlay hidden">
        <div>
          <h2>GAME OVER</h2>
          <p>Score: <strong id="final-score">00000</strong> &nbsp;|&nbsp; High Score: <strong id="final-hi">00000</strong></p>
          <p>Press R to Restart</p>
          <button id="restart-btn" class="btn" type="button">Restart</button>
        </div>
      </div>
    </div>

    <div class="controls-hint">
      SPACE / ↑ Jump · R Restart · Click / Tap to Jump or Restart
    </div>
  </main>

  <script type="module">
    import {
      GAME_STATES,
      GROUND_Y,
      createDinoState,
      jump,
      restartGame,
      updateGame,
    } from './src/game.js';

    const STORAGE_KEY = 'dino_run_hi_score';
    const canvas = document.getElementById('game-canvas');
    const ctx = canvas.getContext('2d');
    const startOverlay = document.getElementById('start-overlay');
    const overOverlay = document.getElementById('gameover-overlay');
    const scoreEl = document.getElementById('score-val');
    const hiEl = document.getElementById('hi-val');
    const finalScoreEl = document.getElementById('final-score');
    const finalHiEl = document.getElementById('final-hi');
    const muteBtn = document.getElementById('mute-btn');

    let muted = false;
    let audioCtx = null;
    let gs = createDinoState(Number(localStorage.getItem(STORAGE_KEY) || 0));
    let lastTs = performance.now();

    function playTone(freq, dur, type = 'square') {
      if (muted) return;
      try {
        audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
        gain.gain.setValueAtTime(0.06, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start();
        osc.stop(audioCtx.currentTime + dur);
      } catch {}
    }

    function drawDino(d) {
      const x = Math.round(d.x);
      const y = Math.round(d.y);
      ctx.fillStyle = '#535353';
      ctx.fillRect(x, y + 16, 8, 8);
      ctx.fillRect(x + 4, y + 12, 6, 8);
      ctx.fillRect(x + 10, y + 12, 18, 20);
      ctx.fillRect(x + 18, y, 20, 14);
      ctx.fillRect(x + 28, y + 10, 10, 4);
      ctx.fillStyle = '#f7f7f7';
      ctx.fillRect(x + 25, y + 3, 3, 3);
      ctx.fillStyle = '#535353';
      ctx.fillRect(x + 28, y + 18, 6, 4);
      if (!d.grounded) {
        ctx.fillRect(x + 12, y + 32, 5, 10);
        ctx.fillRect(x + 22, y + 30, 5, 10);
      } else if (d.legFrame === 0) {
        ctx.fillRect(x + 12, y + 32, 5, 12);
        ctx.fillRect(x + 22, y + 32, 5, 6);
      } else {
        ctx.fillRect(x + 12, y + 32, 5, 6);
        ctx.fillRect(x + 22, y + 32, 5, 12);
      }
    }

    function drawCactus(o) {
      ctx.fillStyle = '#535353';
      const drawSingle = (cx, cy, w, h) => {
        const stem = Math.max(6, Math.round(w * 0.4));
        ctx.fillRect(cx + Math.round((w - stem) / 2), cy, stem, h);
        ctx.fillRect(cx, cy + Math.round(h * 0.25), Math.round(w * 0.4), 5);
        ctx.fillRect(cx, cy + Math.round(h * 0.12), 4, Math.round(h * 0.2));
        ctx.fillRect(cx + w - Math.round(w * 0.4), cy + Math.round(h * 0.32), Math.round(w * 0.4), 5);
        ctx.fillRect(cx + w - 4, cy + Math.round(h * 0.18), 4, Math.round(h * 0.2));
      };
      if (o.type === 'double_cactus' || o.type === 'combo_cactus') {
        const half = Math.floor(o.width / 2) - 2;
        drawSingle(o.x, o.y, half, o.height);
        drawSingle(o.x + half + 4, o.y + 4, half, o.height - 4);
      } else {
        drawSingle(o.x, o.y, o.width, o.height);
      }
    }

    function drawGame() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = '#dcdcdc';
      for (const c of gs.clouds) {
        ctx.fillRect(Math.round(c.x), c.y, c.w, 10);
        ctx.fillRect(Math.round(c.x) + 8, c.y - 6, c.w - 16, 6);
      }

      ctx.fillStyle = '#535353';
      ctx.fillRect(0, GROUND_Y, canvas.width, 2);
      ctx.fillStyle = '#bdbdbd';
      for (let i = 0; i < 14; i += 1) {
        const px = ((i * 75 - Math.floor(gs.score * 6)) % 820 + 820) % 820;
        ctx.fillRect(px, GROUND_Y + 6 + (i % 3) * 4, 8, 2);
      }

      drawDino(gs.dino);
      for (const o of gs.obstacles) drawCactus(o);

      const sStr = String(Math.floor(gs.score)).padStart(5, '0');
      const hStr = String(gs.highScore).padStart(5, '0');
      scoreEl.textContent = sStr;
      hiEl.textContent = hStr;

      startOverlay.classList.toggle('hidden', gs.state !== GAME_STATES.READY);
      overOverlay.classList.toggle('hidden', gs.state !== GAME_STATES.GAME_OVER);
      if (gs.state === GAME_STATES.GAME_OVER) {
        finalScoreEl.textContent = sStr;
        finalHiEl.textContent = hStr;
      }
    }

    function doAction() {
      const prevState = gs.state;
      if (gs.state === GAME_STATES.GAME_OVER) {
        gs = restartGame(gs);
        playTone(520, 0.08);
        return;
      }
      const next = jump(gs);
      if (prevState === GAME_STATES.READY && next.state === GAME_STATES.PLAYING) {
        playTone(520, 0.08);
      } else if (next.dino.grounded === false && gs.dino.grounded === true) {
        playTone(420, 0.09);
      }
      gs = next;
    }

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' || e.code === 'ArrowUp') {
        e.preventDefault();
        doAction();
      } else if (e.code === 'KeyR' && gs.state === GAME_STATES.GAME_OVER) {
        gs = restartGame(gs);
        playTone(520, 0.08);
      }
    });

    canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      doAction();
    });
    document.getElementById('start-btn').addEventListener('click', doAction);
    document.getElementById('restart-btn').addEventListener('click', () => {
      gs = restartGame(gs);
      playTone(520, 0.08);
    });
    muteBtn.addEventListener('click', () => {
      muted = !muted;
      muteBtn.textContent = muted ? 'Sound: OFF' : 'Sound: ON';
    });

    function initGame(now) {
      const dt = (now - lastTs) / 1000;
      lastTs = now;
      const prev = gs.state;
      gs = updateGame(gs, dt);
      if (prev === GAME_STATES.PLAYING && gs.state === GAME_STATES.GAME_OVER) {
        localStorage.setItem(STORAGE_KEY, String(gs.highScore));
        playTone(170, 0.2, 'sawtooth');
      }
      drawGame();
      requestAnimationFrame(initGame);
    }
    requestAnimationFrame(initGame);
  </script>
</body>
</html>
`,
        },
        {
          path: 'tests/game.test.js',
          content: `import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GAME_STATES,
  GROUND_Y,
  createDinoState,
  startGame,
  jump,
  updateGame,
  restartGame,
  checkCollision,
} from '../src/game.js';

test('READY -> PLAYING -> jump -> gravity lands dino back on ground without double-jump', () => {
  let gs = createDinoState(100);
  assert.equal(gs.state, GAME_STATES.READY);
  gs = startGame(gs);
  assert.equal(gs.state, GAME_STATES.PLAYING);

  gs = jump(gs);
  assert.equal(gs.dino.grounded, false);
  const midAirVy = gs.dino.velocityY;
  gs = jump(gs);
  assert.equal(gs.dino.velocityY, midAirVy);

  for (let i = 0; i < 80; i += 1) {
    gs = updateGame(gs, 1 / 60, () => 0.99);
  }
  assert.equal(gs.dino.grounded, true);
  assert.equal(gs.dino.y, GROUND_Y - gs.dino.height);
  assert.ok(gs.score > 10);
});

test('collision ends game and restart resets to PLAYING keeping high score', () => {
  let gs = startGame(createDinoState(0));
  gs.score = 125;
  gs.highScore = 125;
  gs.obstacles = [{ type: 'small_cactus', x: gs.dino.x + 10, y: gs.dino.y + 10, width: 18, height: 34 }];
  assert.equal(checkCollision(gs.dino, gs.obstacles[0]), true);

  gs = updateGame(gs, 1 / 60, () => 0.5);
  assert.equal(gs.state, GAME_STATES.GAME_OVER);

  gs = restartGame(gs);
  assert.equal(gs.state, GAME_STATES.PLAYING);
  assert.equal(gs.score, 0);
  assert.equal(gs.highScore, 125);
});
`,
        },
      ],
      completed: [
        'Pixel-art Dino Run canvas & alternating running animation',
        'Gravity, jump physics, cactus variety, & collision detection',
        'Web Audio SFX, Mute toggle, & localStorage HI score',
      ],
      failed: [],
      uncertain: [],
      tests: { passed: 2, failed: 0 },
      next_action: 'Ready for preview in Final Product Terminal',
      confidence: 0.98,
      tokensUsed: 820,
      mode: 'sandbox',
    };
  }

  // Generic custom coding task synthesis (ensures any prompt works end-to-end with real files & real tests!)
  // If task explicitly requests an escalation simulation on attempt 1 with cheap model:
  if (task.simulateEscalation && adapter.tier === 'cheap' && attempt === 1) {
    return {
      status: 'completed',
      summary: `Initial implementation for ${task.description}`,
      files_modified: [`src/${fnName}.js`, `tests/${fnName}.test.js`],
      file_changes: [
        {
          path: `src/${fnName}.js`,
          content: `export function ${fnName}(input = {}) {
  // BUG: missing validation for null/empty payload
  return { ok: true, task: ${JSON.stringify(task.description)}, input };
}
`,
        },
        {
          path: `tests/${fnName}.test.js`,
          content: `import test from 'node:test';
import assert from 'node:assert/strict';
import { ${fnName} } from '../src/${fnName}.js';

test('${fnName} validates input payload', () => {
  assert.throws(() => ${fnName}(null), /invalid/i);
  assert.equal(${fnName}({ id: 1 }).ok, true);
});
`,
        },
      ],
      completed: [`Scaffolded ${fnName}`],
      failed: [],
      uncertain: ['Edge-case validation'],
      tests: { passed: 1, failed: 0 }, // Hallucinated! Real npm test will catch the assert.throws failure!
      next_action: 'Verify edge cases',
      confidence: 0.85,
      tokensUsed: 520,
      mode: 'sandbox',
    };
  }

  return {
    status: 'completed',
    summary: `Implemented ${task.description} in src/${fnName}.js with unit tests`,
    files_modified: [`src/${fnName}.js`, `tests/${fnName}.test.js`],
    file_changes: [
      {
        path: `src/${fnName}.js`,
        content: `export function ${fnName}(input) {
  if (!input || typeof input !== 'object') {
    throw new Error('Invalid input payload');
  }
  return {
    ok: true,
    task: ${JSON.stringify(task.description)},
    processedAt: new Date().toISOString(),
    data: { ...input },
  };
}
`,
      },
      {
        path: `tests/${fnName}.test.js`,
        content: `import test from 'node:test';
import assert from 'node:assert/strict';
import { ${fnName} } from '../src/${fnName}.js';

test('${fnName} validates input and returns structured output', () => {
  assert.throws(() => ${fnName}(null), /invalid/i);
  const res = ${fnName}({ id: 42 });
  assert.equal(res.ok, true);
  assert.equal(res.data.id, 42);
});
`,
      },
    ],
    completed: [task.description],
    failed: [],
    uncertain: [],
    tests: { passed: 1, failed: 0 },
    next_action: 'Continue remaining tasks',
    confidence: 0.93,
    tokensUsed: adapter.tier === 'strong' ? 1200 : adapter.tier === 'medium' ? 880 : 540,
    mode: 'sandbox',
  };
}
