export const GRAVITY = 0.6;
export const JUMP_FORCE = -11;
export const GROUND_Y = 170;
export const INITIAL_SPEED = 6;
export const MAX_SPEED = 15;
export const SPEED_ACCEL = 0.0005;

export class Entity {
  constructor(x, y, width, height) {
    this.x = x;
    this.y = y;
    this.width = width;
    this.height = height;
  }
  getBounds() {
    const padding = 4;
    return {
      left: this.x + padding,
      right: this.x + this.width - padding,
      top: this.y + padding,
      bottom: this.y + this.height - padding
    };
  }
}

export class Dino extends Entity {
  constructor() {
    super(50, GROUND_Y - 44, 44, 44);
    this.vy = 0;
    this.isJumping = false;
    this.legFrame = 0;
    this.animTimer = 0;
  }
  jump() {
    if (!this.isJumping) {
      this.vy = JUMP_FORCE;
      this.isJumping = true;
    }
  }
  update(dt, speed) {
    this.vy += GRAVITY;
    this.y += this.vy;
    if (this.y > GROUND_Y - this.height) {
      this.y = GROUND_Y - this.height;
      this.vy = 0;
      this.isJumping = false;
    }
    this.animTimer += dt * (speed * 0.02);
    if (this.animTimer > 1) {
      this.legFrame = (this.legFrame + 1) % 2;
      this.animTimer = 0;
    }
  }
}

export class Obstacle extends Entity {
  constructor(canvasWidth, speed) {
    const types = [
      { w: 20, h: 40, name: 'small' },
      { w: 40, h: 45, name: 'large' },
      { w: 50, h: 35, name: 'double' }
    ];
    const type = types[Math.floor(Math.random() * types.length)];
    super(canvasWidth, GROUND_Y - type.h, type.w, type.h);
    this.type = type.name;
    this.speed = speed;
  }
  update(dt) {
    this.x -= this.speed * (dt / 16.6);
  }
  isOffscreen() { return this.x + this.width < -50; }
}

export class Cloud {
  constructor(canvasWidth) {
    this.x = canvasWidth + Math.random() * 200;
    this.y = 30 + Math.random() * 50;
    this.speed = 0.5 + Math.random() * 1;
    this.width = 40 + Math.random() * 30;
  }
  update(dt) {
    this.x -= this.speed * (dt / 16.6);
  }
}

export function checkCollision(dino, obs) {
  const a = dino.getBounds();
  const b = obs.getBounds();
  return !(a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom);
}