import test from 'node:test';
import assert from 'node:assert/strict';
import { Dino, Obstacle, checkCollision, GROUND_Y } from '../src/engine.js';

test('Dino physics: gravity pulls dino down', () => {
  const dino = new Dino();
  dino.y = 50;
  dino.update();
  assert.ok(dino.y > 50);
});

test('Dino physics: dino stops at ground', () => {
  const dino = new Dino();
  dino.y = GROUND_Y + 100;
  dino.update();
  assert.strictEqual(dino.y, GROUND_Y - dino.height);
  assert.strictEqual(dino.isJumping, false);
});

test('Collision detection: detects overlap', () => {
  const dino = new Dino();
  const obs = new Obstacle(dino.x, 0);
  obs.y = dino.y;
  assert.strictEqual(checkCollision(dino, obs), true);
});

test('Collision detection: detects no overlap', () => {
  const dino = new Dino();
  const obs = new Obstacle(dino.x + 100, 0);
  assert.strictEqual(checkCollision(dino, obs), false);
});