import test from 'node:test';
import assert from 'node:assert/strict';
import { GameStateManager, GAME_STATE } from '../src/state.js';

// Mock localStorage for Node environment
global.localStorage = {
  store: {},
  getItem(key) { return this.store[key] || null; },
  setItem(key, value) { this.store[key] = value; }
};

test('GameStateManager: transitions correctly', () => {
  const sm = new GameStateManager();
  assert.strictEqual(sm.state, GAME_STATE.READY);
  sm.start(1);
  assert.strictEqual(sm.state, GAME_STATE.PLAYING);
  sm.gameOver();
  assert.strictEqual(sm.state, GAME_STATE.GAMEOVER);
});

test('GameStateManager: score updates', () => {
  const sm = new GameStateManager();
  sm.start(1);
  sm.updateScore(100);
  assert.ok(sm.score > 0);
});