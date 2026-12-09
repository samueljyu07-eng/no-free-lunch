import { STACK, movingSlab, slideSpeed, type Slab, type StackState } from "@nfl/engine";

const W = 480;
const H = 640;
const K = 0.165; // px per world unit
const COS = Math.cos(Math.PI / 6);
const SIN = Math.sin(Math.PI / 6);
const SLAB = STACK.slabHeight;
const BASE_HUE = 200;

/** Isometric projection of world (x, y up, z) relative to the camera height. */
function project(x: number, y: number, z: number, camY: number): [number, number] {
  return [W / 2 + (x - z) * COS * K, H * 0.58 + (x + z) * SIN * K - (y - camY) * K];
}

function hue(seedHue: number, level: number) {
  return (seedHue + level * 9) % 360;
}

function drawBox(ctx: CanvasRenderingContext2D, b: Slab, y0: number, y1: number, camY: number, h: number, alpha = 1) {
  const p = (x: number, y: number, z: number) => project(x, y, z, camY);
  const poly = (pts: [number, number][], fill: string) => {
    ctx.beginPath();
    ctx.moveTo(pts[0]![0], pts[0]![1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]![0], pts[i]![1]);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  const { x, z, w, d } = b;
  ctx.globalAlpha = alpha;
  // +z face (lower left)
  poly([p(x, y1, z + d), p(x + w, y1, z + d), p(x + w, y0, z + d), p(x, y0, z + d)], `hsl(${h} 55% 42%)`);
  // +x face (lower right)
  poly([p(x + w, y1, z), p(x + w, y1, z + d), p(x + w, y0, z + d), p(x + w, y0, z)], `hsl(${h} 60% 52%)`);
  // top
  poly([p(x, y1, z), p(x + w, y1, z), p(x + w, y1, z + d), p(x, y1, z + d)], `hsl(${h} 70% 66%)`);
  ctx.globalAlpha = 1;
}

export function renderStack(ctx: CanvasRenderingContext2D, s: StackState, alpha: number): void {
  const seedHue = BASE_HUE;
  const level = s.slabs.length;
  const bgH = hue(seedHue, level);
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, `hsl(${(bgH + 40) % 360} 45% 22%)`);
  grad.addColorStop(1, `hsl(${bgH} 50% 10%)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Camera eases up one slab after each drop (tick-driven: identical in replays).
  const since = s.droppedAt < 0 ? 99 : s.tick - s.droppedAt;
  const ease = Math.min(1, since / 12);
  const camY = (level - 1 - (1 - ease)) * SLAB;

  const top = s.slabs[level - 1]!;
  const topSum = top.x + top.z + (top.w + top.d) / 2;
  const cuts = s.cuts.filter((c) => s.tick - c.tick < 80);
  const drawCut = (c: (typeof cuts)[number]) => {
    const t = s.tick - c.tick;
    const fall = 1.6 * t * t;
    const y1 = (c.level + 1) * SLAB - fall;
    drawBox(ctx, c, y1 - SLAB, y1, camY, hue(seedHue, c.level), Math.max(0, 1 - t / 80));
  };
  // Pieces behind the tower first, the rest after.
  cuts.filter((c) => c.x + c.z + (c.w + c.d) / 2 < topSum).forEach(drawCut);

  // Tower: the base slab is a tall pedestal.
  const firstVisible = Math.max(0, level - 18);
  for (let i = firstVisible; i < level; i++) {
    const y0 = i === 0 ? -SLAB * 12 : i * SLAB;
    drawBox(ctx, s.slabs[i]!, y0, (i + 1) * SLAB, camY, hue(seedHue, i));
  }

  // Perfect-drop ring on the top slab.
  if (s.perfect && since < 24) {
    const r = 1 + since * 0.012;
    const cx = top.x + top.w / 2, cz = top.z + top.d / 2;
    const corner = (dx: number, dz: number) => project(cx + dx * top.w * r / 2, level * SLAB, cz + dz * top.d * r / 2, camY);
    ctx.strokeStyle = `rgba(255,255,255,${1 - since / 24})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    const pts = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
    ctx.moveTo(...pts[0]!);
    pts.slice(1).forEach((p) => ctx.lineTo(...p));
    ctx.closePath();
    ctx.stroke();
  }

  // The moving slab (not shown once the run is over).
  if (!s.over) {
    const view = { ...s, offset: s.offset + s.dir * slideSpeed(s.score) * alpha };
    drawBox(ctx, movingSlab(view), level * SLAB, (level + 1) * SLAB, camY, hue(seedHue, level));
  }

  cuts.filter((c) => c.x + c.z + (c.w + c.d) / 2 >= topSum).forEach(drawCut);

  // Score
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.font = "800 64px ui-sans-serif, system-ui";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(s.score), W / 2, 70);
  if (s.combo >= 2 && !s.over) {
    ctx.font = "600 16px ui-sans-serif, system-ui";
    ctx.fillText(`PERFECT x${s.combo}`, W / 2, 112);
  }
}
