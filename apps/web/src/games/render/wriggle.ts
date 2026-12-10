import { WRIGGLE, cosOf, sinOf, type WriggleState, type Worm } from "@nfl/engine";

const SIZE = 640;
/** World units visible across the canvas. */
const VIEW = 17_000;
const K = SIZE / VIEW;
const R = WRIGGLE.arenaRadius;

/** Original palette: player is warm amber, rivals cycle through cool tones. */
const WORM_COLORS = ["#fbbf24", "#38bdf8", "#a78bfa", "#34d399", "#f472b6", "#22d3ee", "#c084fc", "#2dd4bf", "#818cf8", "#fb7185"];
const PELLET_HUES = [48, 190, 265, 150, 330, 20, 210, 95, 280, 170, 0, 240];

export function renderWriggle(ctx: CanvasRenderingContext2D, s: WriggleState): void {
  const me = s.worms[0]!;
  // Camera centred on the player's head.
  const sx = (x: number) => SIZE / 2 + (x - me.x) * K;
  const sy = (y: number) => SIZE / 2 + (y - me.y) * K;

  // Outside the arena.
  ctx.fillStyle = "#2a0f14";
  ctx.fillRect(0, 0, SIZE, SIZE);

  // Arena floor with a dot grid that scrolls with the camera.
  ctx.save();
  ctx.beginPath();
  ctx.arc(sx(0), sy(0), R * K, 0, Math.PI * 2);
  ctx.fillStyle = "#0d1322";
  ctx.fill();
  ctx.clip();
  const GRID = 1200;
  ctx.fillStyle = "#1b2540";
  const x0 = Math.floor((me.x - VIEW / 2) / GRID) * GRID;
  const y0 = Math.floor((me.y - VIEW / 2) / GRID) * GRID;
  for (let gx = x0; gx < me.x + VIEW / 2 + GRID; gx += GRID)
    for (let gy = y0; gy < me.y + VIEW / 2 + GRID; gy += GRID) ctx.fillRect(sx(gx) - 1.5, sy(gy) - 1.5, 3, 3);
  ctx.restore();

  // Arena edge.
  ctx.strokeStyle = "#ef4444";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(sx(0), sy(0), R * K, 0, Math.PI * 2);
  ctx.stroke();

  // Pellets, with a tick-driven twinkle (identical in replays).
  for (let i = 0; i < s.pellets.length; i++) {
    const p = s.pellets[i]!;
    const px = sx(p.x), py = sy(p.y);
    if (px < -10 || py < -10 || px > SIZE + 10 || py > SIZE + 10) continue;
    const r = (p.v > 1 ? 6 : 4) + Math.sin((s.tick + i * 7) / 9);
    ctx.fillStyle = `hsl(${PELLET_HUES[p.hue % 12]} 90% 65%)`;
    ctx.shadowColor = ctx.fillStyle;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.shadowBlur = 0;

  // Rivals first, player on top.
  for (let i = s.worms.length - 1; i >= 0; i--) {
    const w = s.worms[i]!;
    if (w.alive) drawWorm(ctx, w, WORM_COLORS[w.hue % WORM_COLORS.length]!, sx, sy, i === 0 && s.over);
  }

  drawMinimap(ctx, s);

  // HUD
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.font = "800 28px ui-sans-serif, system-ui";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText(String(s.score), 18, 14);
  ctx.font = "500 13px ui-sans-serif, system-ui";
  ctx.fillStyle = "rgba(255,255,255,0.55)";
  ctx.fillText(`length ${WRIGGLE.startLength + Math.floor(me.mass / WRIGGLE.massPerSegment)}${s.boostWanted && me.mass >= WRIGGLE.massPerSegment ? " · boosting" : ""}`, 18, 46);
}

function drawWorm(
  ctx: CanvasRenderingContext2D,
  w: Worm,
  color: string,
  sx: (x: number) => number,
  sy: (y: number) => number,
  dead: boolean,
) {
  const r = WRIGGLE.radius * K;
  const pts = w.body;
  ctx.fillStyle = dead ? "#ef4444" : color;
  // Tail to head; every other point slightly darker for a banded look.
  for (let i = pts.length - 2; i >= 0; i -= 2) {
    ctx.globalAlpha = (i / 2) % 3 === 0 ? 0.78 : 1;
    ctx.beginPath();
    ctx.arc(sx(pts[i]!), sy(pts[i + 1]!), r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  const hx = sx(w.x), hy = sy(w.y);
  ctx.beginPath();
  ctx.arc(hx, hy, r * 1.08, 0, Math.PI * 2);
  ctx.fill();

  // Eyes
  const fx = cosOf(w.heading) / 1024, fy = sinOf(w.heading) / 1024;
  for (const side of [-1, 1]) {
    const ex = hx + fx * r * 0.45 - fy * side * r * 0.5;
    const ey = hy + fy * r * 0.45 + fx * side * r * 0.5;
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(ex, ey, r * 0.34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#0b1020";
    ctx.beginPath();
    ctx.arc(ex + fx * r * 0.14, ey + fy * r * 0.14, r * 0.17, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawMinimap(ctx: CanvasRenderingContext2D, s: WriggleState) {
  const cx = SIZE - 62, cy = SIZE - 62, mr = 48;
  const m = mr / R;
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.strokeStyle = "rgba(255,255,255,0.25)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, mr, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  for (let i = s.worms.length - 1; i >= 0; i--) {
    const w = s.worms[i]!;
    if (!w.alive) continue;
    ctx.fillStyle = i === 0 ? "#fbbf24" : "rgba(255,255,255,0.5)";
    ctx.beginPath();
    ctx.arc(cx + w.x * m, cy + w.y * m, i === 0 ? 3.5 : 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
}
