import test from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../src/config.js';

test('workspace config loads cleanly', () => {
  assert.ok(config.serviceName);
});
