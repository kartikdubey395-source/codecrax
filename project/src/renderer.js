import { GROUND_Y } from './engine.js';

export function drawDino(ctx, dino) {
  ctx.fillStyle = '#535353';
  const { x, y, width, height, legFrame, isJumping } = dino;
  // Body
  ctx.fillRect(x + 10, y + 10, 24, 20);
  // Head
  ctx.fillRect(x + 24, y, 16, 14);
  // Eye
  ctx.fillStyle = '#fff';
  ctx.fillRect(x + 34, y + 3, 3, 3);
  ctx.fillStyle = '#535353';
  // Tail
  ctx.fillRect(x, y + 14, 10, 10);
  // Legs
  if (isJumping) {
    ctx.fillRect(x + 12, y + 30, 6, 8);
    ctx.fillRect(x + 26, y + 30, 6, 8);
  } else {
    if (legFrame === 0) {
      ctx.fillRect(x + 12, y + 30, 6, 12);
      ctx.fillRect(x + 26, y + 30, 6, 6);
    } else {
      ctx.fillRect(x + 12, y + 30, 6, 6);
      ctx.fillRect(x + 26, y + 30, 6, 12);
    }
  }
}

export function drawObstacle(ctx, obs) {
  ctx.fillStyle = '#535353';
  ctx.fillRect(obs.x, obs.y, obs.width, obs.height);
  // Cactus details
  ctx.fillStyle = '#fff';
  ctx.fillRect(obs.x + 4, obs.y + 5, 2, obs.height - 10);
}

export function drawBackground(ctx, canvas, clouds, groundOffset) {
  // Ground line
  ctx.strokeStyle = '#535353';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, GROUND_Y);
  ctx.lineTo(canvas.width, GROUND_Y);
  ctx.stroke();
  // Ground details (dots)
  ctx.fillStyle = '#535353';
  for (let i = 0; i < 10; i++) {
    const x = (i * 100 - groundOffset % 100 + 800) % 800;
    ctx.fillRect(x, GROUND_Y + 5, 2, 2);
    ctx.fillRect(x + 30, GROUND_Y + 15, 3, 2);
  }
  // Clouds
  ctx.fillStyle = '#d3d3d3';
  clouds.forEach(c => {
    ctx.fillRect(c.x, c.y, c.width, 10);
    ctx.fillRect(c.x + 10, c.y - 5, c.width - 20, 5);
  });
}