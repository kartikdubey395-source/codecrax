import { Dino, Obstacle, Cloud, checkCollision, INITIAL_SPEED, MAX_SPEED, SPEED_ACCEL } from './engine.js';
import { GameStateManager, GAME_STATE } from './state.js';
import { drawDino, drawObstacle, drawBackground } from './renderer.js';
import { audio } from './audio.js';

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlayMsg = document.getElementById('overlay-msg');
const scoreEl = document.getElementById('current-score');
const hiScoreEl = document.getElementById('hi-score');
const muteBtn = document.getElementById('mute-btn');
const startBtn = document.getElementById('start-btn');

const state = new GameStateManager();
let dino = new Dino();
let obstacles = [];
let clouds = [];
let lastTime = 0;
let spawnTimer = 0;
let groundOffset = 0;

function resize() {
  const container = document.getElementById('game-container');
  canvas.width = container.clientWidth;
  canvas.height = container.clientHeight;
}
window.addEventListener('resize', resize);
resize();

function init() {
  state.start(INITIAL_SPEED);
  dino = new Dino();
  obstacles = [];
  clouds = [new Cloud(canvas.width), new Cloud(canvas.width + 300)];
  spawnTimer = 0;
  overlay.classList.add('hidden');
  audio.init();
  audio.playStart();
}

function loop(timestamp) {
  const dt = timestamp - lastTime || 0;
  lastTime = timestamp;

  if (state.state === GAME_STATE.PLAYING) {
    state.update(dt, SPEED_ACCEL, MAX_SPEED);
    dino.update(dt, state.speed);
    
    groundOffset += state.speed * (dt / 16.6);
    
    spawnTimer += dt;
    const spawnInterval = Math.max(600, 1500 - (state.speed * 50));
    if (spawnTimer > spawnInterval) {
      obstacles.push(new Obstacle(canvas.width, state.speed));
      spawnTimer = 0;
    }

    obstacles.forEach((obs, i) => {
      obs.update(dt);
      if (checkCollision(dino, obs)) {
        state.gameOver();
        audio.playHit();
        showGameOver();
      }
      if (obs.isOffscreen()) obstacles.splice(i, 1);
    });

    clouds.forEach((c, i) => {
      c.update(dt);
      if (c.x + c.width < 0) clouds[i] = new Cloud(canvas.width);
    });

    scoreEl.textContent = Math.floor(state.score).toString().padStart(5, '0');
    hiScoreEl.textContent = `HI ${state.highScore.toString().padStart(5, '0')}`;
  }

  draw();
  requestAnimationFrame(loop);
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawBackground(ctx, canvas, clouds, groundOffset);
  obstacles.forEach(obs => drawObstacle(ctx, obs));
  drawDino(ctx, dino);
}

function showGameOver() {
  overlayTitle.textContent = 'GAME OVER';
  overlayMsg.textContent = `Score: ${Math.floor(state.score)} - Press R to Restart`;
  overlay.classList.remove('hidden');
}

function handleInput() {
  if (state.state === GAME_STATE.PLAYING) {
    dino.jump();
    audio.playJump();
  } else {
    init();
  }
}

window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' || e.code === 'ArrowUp') {
    e.preventDefault();
    handleInput();
  }
  if (e.code === 'KeyR' && state.state === GAME_STATE.GAMEOVER) init();
});

canvas.addEventListener('touchstart', (e) => {
  e.preventDefault();
  handleInput();
}, { passive: false });

startBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  init();
});

muteBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const isMuted = audio.toggleMute();
  muteBtn.textContent = isMuted ? '🔇' : '🔊';
});

requestAnimationFrame(loop);