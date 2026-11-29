export const GAME_STATE = { READY: 'READY', PLAYING: 'PLAYING', GAMEOVER: 'GAMEOVER' };

export class GameStateManager {
  constructor() {
    this.state = GAME_STATE.READY;
    this.score = 0;
    this.highScore = parseInt(localStorage.getItem('dino_hi') || '0', 10);
    this.speed = 0;
  }
  start(initialSpeed) {
    this.state = GAME_STATE.PLAYING;
    this.score = 0;
    this.speed = initialSpeed;
  }
  gameOver() {
    this.state = GAME_STATE.GAMEOVER;
    if (this.score > this.highScore) {
      this.highScore = Math.floor(this.score);
      localStorage.setItem('dino_hi', this.highScore.toString());
    }
  }
  updateScore(val) {
    this.score += val;
  }
  update(dt, accel, maxSpeed) {
    if (this.state === GAME_STATE.PLAYING) {
      this.speed = Math.min(maxSpeed, this.speed + accel * dt);
      this.score += (this.speed * dt) / 100;
    }
  }
}