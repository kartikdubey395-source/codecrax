import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Manages BYOK API keys (Gemini, OpenAI, Anthropic) and optional Google OAuth2
 * session tokens in memory + optional local `.env.local` persistence.
 * Never returns plaintext secrets to the frontend.
 */
export class CredentialsManager {
  constructor(rootDir) {
    this.rootDir = path.resolve(rootDir);
    this.envLocalPath = path.join(this.rootDir, '.env.local');
    this.googleSession = null; // { email, name, picture, accessToken, expiresAt }
  }

  async loadEnvLocal() {
    try {
      const content = await fs.readFile(this.envLocalPath, 'utf8');
      for (const line of content.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx === -1) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        let val = trimmed.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        if (key && val && !process.env[key]) {
          process.env[key] = val;
        }
      }
    } catch {
      // .env.local does not exist yet — ignore
    }
  }

  async persistEnvLocal() {
    const keys = [
      'GEMINI_API_KEY',
      'OPENAI_API_KEY',
      'ANTHROPIC_API_KEY',
      'GOOGLE_OAUTH_CLIENT_ID',
      'OLLAMA_ENABLED',
      'OLLAMA_MODE',
      'OLLAMA_HOST',
      'OLLAMA_MODEL',
      'OLLAMA_API_KEY',
    ];
    const lines = [
      '# Local CodeCrax credentials (auto-managed, ignored by git)',
      ...keys
        .filter((k) => Boolean(process.env[k]))
        .map((k) => `${k}=${JSON.stringify(process.env[k])}`),
    ];
    await fs.writeFile(this.envLocalPath, lines.join('\n') + '\n', 'utf8');
  }

  maskSecret(value) {
    if (!value) return '';
    const str = String(value);
    if (str.length <= 8) return '••••••••';
    return `${str.slice(0, 4)}••••${str.slice(-4)}`;
  }

  hasValidGoogleOAuth() {
    if (!this.googleSession?.accessToken) return false;
    if (this.googleSession.expiresAt && Date.now() >= this.googleSession.expiresAt) {
      return false;
    }
    return true;
  }

  getGeminiAuth() {
    if (process.env.GEMINI_API_KEY) {
      return { type: 'apiKey', token: process.env.GEMINI_API_KEY };
    }
    if (this.hasValidGoogleOAuth()) {
      return { type: 'oauth', token: this.googleSession.accessToken };
    }
    return null;
  }

  getOllamaConfig() {
    const mode =
      process.env.OLLAMA_MODE || (process.env.OLLAMA_API_KEY ? 'cloud' : 'local');
    return {
      enabled:
        process.env.OLLAMA_ENABLED === 'true' ||
        (mode === 'cloud' && Boolean(process.env.OLLAMA_API_KEY)),
      mode,
      host: process.env.OLLAMA_HOST || 'http://127.0.0.1:11434',
      model:
        process.env.OLLAMA_MODEL ||
        (mode === 'cloud' ? 'qwen3-coder:480b-cloud' : 'qwen2.5-coder:7b'),
      apiKey: process.env.OLLAMA_API_KEY || '',
    };
  }

  async updateCredentials({
    geminiApiKey,
    openaiApiKey,
    anthropicApiKey,
    googleClientId,
    ollamaEnabled,
    ollamaMode,
    ollamaHost,
    ollamaModel,
    ollamaApiKey,
    persist = true,
  }) {
    if (typeof geminiApiKey === 'string' && geminiApiKey.trim()) {
      process.env.GEMINI_API_KEY = geminiApiKey.trim();
    }
    if (typeof openaiApiKey === 'string' && openaiApiKey.trim()) {
      process.env.OPENAI_API_KEY = openaiApiKey.trim();
    }
    if (typeof anthropicApiKey === 'string' && anthropicApiKey.trim()) {
      process.env.ANTHROPIC_API_KEY = anthropicApiKey.trim();
    }
    if (typeof googleClientId === 'string' && googleClientId.trim()) {
      process.env.GOOGLE_OAUTH_CLIENT_ID = googleClientId.trim();
    }
    if (typeof ollamaEnabled === 'boolean') {
      process.env.OLLAMA_ENABLED = ollamaEnabled ? 'true' : 'false';
    }
    if (typeof ollamaMode === 'string' && ['local', 'cloud'].includes(ollamaMode)) {
      process.env.OLLAMA_MODE = ollamaMode;
    }
    if (typeof ollamaHost === 'string' && ollamaHost.trim()) {
      process.env.OLLAMA_HOST = ollamaHost.trim();
    }
    if (typeof ollamaModel === 'string' && ollamaModel.trim()) {
      process.env.OLLAMA_MODEL = ollamaModel.trim();
    }
    if (typeof ollamaApiKey === 'string' && ollamaApiKey.trim()) {
      process.env.OLLAMA_API_KEY = ollamaApiKey.trim();
      if (!ollamaMode) process.env.OLLAMA_MODE = 'cloud';
      if (ollamaEnabled === undefined) process.env.OLLAMA_ENABLED = 'true';
    }

    if (persist) {
      await this.persistEnvLocal();
    }
    return this.getPublicStatus();
  }

  async setGoogleOAuthSession({ accessToken, expiresInSec = 3600, profile = null }) {
    if (!accessToken) {
      throw new Error('Google OAuth accessToken is required');
    }

    let resolvedProfile = profile;
    if (!resolvedProfile) {
      const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) {
        throw new Error(`Failed to verify Google userinfo (${res.status})`);
      }
      resolvedProfile = await res.json();
    }

    this.googleSession = {
      email: resolvedProfile.email || 'google-user',
      name: resolvedProfile.name || resolvedProfile.email || 'Google User',
      picture: resolvedProfile.picture || null,
      accessToken,
      expiresAt: Date.now() + Number(expiresInSec) * 1000,
    };

    return this.getPublicStatus();
  }

  async disconnect(target, { persist = true } = {}) {
    if (target === 'gemini') delete process.env.GEMINI_API_KEY;
    else if (target === 'openai') delete process.env.OPENAI_API_KEY;
    else if (target === 'anthropic') delete process.env.ANTHROPIC_API_KEY;
    else if (target === 'googleClientId') delete process.env.GOOGLE_OAUTH_CLIENT_ID;
    else if (target === 'google') this.googleSession = null;
    else if (target === 'ollama') {
      delete process.env.OLLAMA_ENABLED;
      delete process.env.OLLAMA_API_KEY;
      delete process.env.OLLAMA_MODE;
    }

    if (
      persist &&
      ['gemini', 'openai', 'anthropic', 'googleClientId', 'ollama'].includes(target)
    ) {
      await this.persistEnvLocal();
    }
    return this.getPublicStatus();
  }

  getPublicStatus() {
    const geminiAuth = this.getGeminiAuth();
    const ollamaCfg = this.getOllamaConfig();
    const ollamaConfigured =
      ollamaCfg.mode === 'cloud'
        ? Boolean(ollamaCfg.apiKey && ollamaCfg.enabled)
        : Boolean(ollamaCfg.enabled);

    return {
      googleClientId: process.env.GOOGLE_OAUTH_CLIENT_ID || '',
      googleUser: this.hasValidGoogleOAuth()
        ? {
            connected: true,
            email: this.googleSession.email,
            name: this.googleSession.name,
            picture: this.googleSession.picture,
          }
        : { connected: false },
      ollama: {
        enabled: ollamaCfg.enabled,
        mode: ollamaCfg.mode,
        host: ollamaCfg.host,
        model: ollamaCfg.model,
        hasApiKey: Boolean(ollamaCfg.apiKey),
      },
      providers: {
        ollama: {
          configured: ollamaConfigured,
          authType: ollamaCfg.mode,
          masked: ollamaConfigured
            ? `${ollamaCfg.mode}: ${ollamaCfg.model}`
            : '',
        },
        gemini: {
          configured: Boolean(geminiAuth),
          authType: geminiAuth ? geminiAuth.type : null,
          masked: process.env.GEMINI_API_KEY
            ? this.maskSecret(process.env.GEMINI_API_KEY)
            : this.hasValidGoogleOAuth()
              ? `Google OAuth (${this.googleSession.email})`
              : '',
        },
        openai: {
          configured: Boolean(process.env.OPENAI_API_KEY),
          authType: process.env.OPENAI_API_KEY ? 'apiKey' : null,
          masked: this.maskSecret(process.env.OPENAI_API_KEY),
        },
        anthropic: {
          configured: Boolean(process.env.ANTHROPIC_API_KEY),
          authType: process.env.ANTHROPIC_API_KEY ? 'apiKey' : null,
          masked: this.maskSecret(process.env.ANTHROPIC_API_KEY),
        },
      },
    };
  }

  async testProvider(provider, overrides = {}) {
    try {
      if (provider === 'ollama') {
        const cfg = {
          ...this.getOllamaConfig(),
          ...(overrides.mode ? { mode: overrides.mode } : {}),
          ...(overrides.host ? { host: overrides.host } : {}),
          ...(overrides.model ? { model: overrides.model } : {}),
          ...(overrides.apiKey ? { apiKey: overrides.apiKey } : {}),
        };
        if (cfg.mode === 'cloud') {
          if (!cfg.apiKey) return { ok: false, message: 'No Ollama Cloud API key set.' };
          const res = await fetch('https://ollama.com/api/tags', {
            headers: { Authorization: `Bearer ${cfg.apiKey}` },
          });
          if (!res.ok) {
            return {
              ok: false,
              message: `Ollama Cloud check failed (${res.status}): ${await res.text()}`,
            };
          }
          return { ok: true, message: `Ollama Cloud connected (model: ${cfg.model})` };
        }

        const host = String(cfg.host || 'http://127.0.0.1:11434').replace(/\/+$/, '');
        try {
          const res = await fetch(`${host}/api/tags`, { signal: AbortSignal.timeout(3000) });
          if (!res.ok) {
            return { ok: false, message: `Local Ollama check failed (${res.status})` };
          }
          const data = await res.json();
          const names = (data.models || []).map((m) => m.name);
          return {
            ok: true,
            message: `Local Ollama daemon reachable at ${host} (${names.length} model(s): ${names.slice(0, 4).join(', ') || 'none pulled yet'})`,
          };
        } catch {
          return {
            ok: false,
            message: `Local Ollama not reachable at ${host}. Run \`ollama serve\` in the Terminal tab.`,
          };
        }
      }

      if (provider === 'gemini') {
        const inlineKey = overrides.apiKey ? String(overrides.apiKey).trim() : '';
        const auth = inlineKey ? { type: 'apiKey', token: inlineKey } : this.getGeminiAuth();
        if (!auth) return { ok: false, message: 'No Gemini API key or Google OAuth session set.' };
        const url =
          auth.type === 'apiKey'
            ? `https://generativelanguage.googleapis.com/v1beta/models?key=${auth.token}`
            : 'https://generativelanguage.googleapis.com/v1beta/models';
        const headers = auth.type === 'oauth' ? { Authorization: `Bearer ${auth.token}` } : {};
        const res = await fetch(url, { headers });
        if (!res.ok) {
          return { ok: false, message: `Gemini check failed (${res.status}): ${await res.text()}` };
        }
        return { ok: true, message: `Gemini connected via ${auth.type}` };
      }

      if (provider === 'openai') {
        const key = overrides.apiKey ? String(overrides.apiKey).trim() : process.env.OPENAI_API_KEY;
        if (!key) return { ok: false, message: 'No OpenAI API key set.' };
        const res = await fetch('https://api.openai.com/v1/models', {
          headers: { Authorization: `Bearer ${key}` },
        });
        if (!res.ok) {
          return { ok: false, message: `OpenAI check failed (${res.status}): ${await res.text()}` };
        }
        return { ok: true, message: 'OpenAI API key verified' };
      }

      if (provider === 'anthropic') {
        const key = overrides.apiKey
          ? String(overrides.apiKey).trim()
          : process.env.ANTHROPIC_API_KEY;
        if (!key) {
          return { ok: false, message: 'No Anthropic API key set.' };
        }
        const res = await fetch('https://api.anthropic.com/v1/models', {
          headers: {
            'x-api-key': key,
            'anthropic-version': '2023-06-01',
          },
        });
        if (!res.ok) {
          return {
            ok: false,
            message: `Anthropic check failed (${res.status}): ${await res.text()}`,
          };
        }
        return { ok: true, message: 'Anthropic API key verified' };
      }

      return { ok: false, message: `Unknown provider: ${provider}` };
    } catch (err) {
      const reason = err?.cause?.message || err?.message || 'Network request failed';
      return { ok: false, message: `${provider} connection error: ${reason}` };
    }
  }
}
