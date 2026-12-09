import { SNAKE, type SnakeState } from "@nfl/engine";

const SIZE = 600;
const CELL = SIZE / SNAKE.width;

export function renderSnake(ctx: CanvasRenderingContext2D, s: SnakeState): void {
  // Board
  ctx.fillStyle = "#0b1410";
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.fillStyle = "#0f1c16";
  for (let y = 0; y < SNAKE.height; y++)
    for (let x = (y % 2); x < SNAKE.width; x += 2) ctx.fillRect(x * CELL, y * CELL, CELL, CELL);

  // Food, with a pulse driven by the simulation tick (so replays look identical).
  if (s.food >= 0) {
    const fx = (s.food % SNAKE.width + 0.5) * CELL;
    const fy = (Math.floor(s.food / SNAKE.width) + 0.5) * CELL;
    const pulse = 1 + 0.08 * Math.sin(s.tick / 6);
    ctx.save();
    ctx.shadowColor = "#f43f5e";
    ctx.shadowBlur = 18;
    ctx.fillStyle = "#fb7185";
    ctx.beginPath();
    ctx.arc(fx, fy, CELL * 0.32 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Body, tail to head so the head draws on top.
  const n = s.body.length;
  for (let i = n - 1; i >= 0; i--) {
    const c = s.body[i]!;
    const x = (c % SNAKE.width) * CELL;
    const y = Math.floor(c / SNAKE.width) * CELL;
    const t = n === 1 ? 0 : i / (n - 1);
    const light = 62 - t * 22;
    ctx.fillStyle = s.over && s.cause !== "time" && s.cause !== "full" ? `hsl(0 70% ${light}%)` : `hsl(142 70% ${light}%)`;
    const pad = i === 0 ? 1.5 : 3;
    roundRect(ctx, x + pad, y + pad, CELL - pad * 2, CELL - pad * 2, i === 0 ? 9 : 6);
  }

  // Eyes
  const head = s.body[0]!;
  const hx = (head % SNAKE.width + 0.5) * CELL;
  const hy = (Math.floor(head / SNAKE.width) + 0.5) * CELL;
  const fwd = [[0, -1], [1, 0], [0, 1], [-1, 0]][s.dir]!;
  const side = [-fwd[1]!, fwd[0]!];
  ctx.fillStyle = "#06140c";
  for (const k of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(hx + fwd[0]! * 5 + side[0]! * k * 6, hy + fwd[1]! * 5 + side[1]! * k * 6, 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}
