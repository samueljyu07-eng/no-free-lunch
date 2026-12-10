import { deriveSeed, nextInt } from "../prng";
import { MAX_TICKS } from "../types";
import type { BaseState, GameEngine } from "../types";

/**
 * Wriggle: steer a worm around a round arena, eat pellets and grow. Touching
 * the arena edge or another worm's body ends the run. Rival worms are driven
 * by a deterministic AI from the window seed, so every player meets the same
 * rivals in the same places. A rival that runs into your body dies and leaves
 * its mass behind as pellets. Score = pellet value eaten.
 *
 * Integer-only: positions are whole units, directions come from a 64-step
 * lookup table (no Math.sin/cos at runtime), distances are squared integers.
 */
export const WRIGGLE = {
  arenaRadius: 30_000,
  /** Units per tick; boosting doubles it. */
  speed: 60,
  boostSpeed: 120,
  /** Turn one heading step every this many ticks (64 steps = full circle). */
  turnEvery: 2,
  /** Worm body circle radius; heads collide with bodies within 2 * 0.8 of this. */
  radius: 400,
  /** A body point is laid every this many units travelled. */
  segment: 360,
  startLength: 10,
  /** Body length = startLength + floor(mass / massPerSegment). */
  massPerSegment: 2,
  /** Boosting burns 1 mass every this many ticks and drops it as a pellet. */
  boostBurnEvery: 8,
  basePellets: 260,
  maxPellets: 500,
  /** Pellets within this distance of a head are eaten. */
  eatRadius: 520,
  /** Rivals at the start; +1 every rivalEvery ticks, up to maxRivals. */
  startRivals: 4,
  rivalEvery: 30 * 60,
  maxRivals: 9,
  rivalRespawnTicks: 120,
  /** Rival steering is re-decided every this many ticks. */
  aiEvery: 4,
  /** The client sends at most one aim every this many ticks (15/s). */
  aimEvery: 4,
} as const;

/** cos(2πk/64) * 1024, rounded. sin[k] = cos[k - 16]. Heading 0 = +x, increasing clockwise on screen (y down). */
const COS = [
  1024, 1019, 1004, 980, 946, 903, 851, 792, 724, 650, 569, 483, 392, 297, 200, 100, 0, -100, -200, -297, -392,
  -483, -569, -650, -724, -792, -851, -903, -946, -980, -1004, -1019, -1024, -1019, -1004, -980, -946, -903, -851,
  -792, -724, -650, -569, -483, -392, -297, -200, -100, 0, 100, 200, 297, 392, 483, 569, 650, 724, 792, 851, 903,
  946, 980, 1004, 1019,
] as const;

export const HEADINGS = 64;
export const cosOf = (h: number): number => COS[h & 63]!;
export const sinOf = (h: number): number => COS[(h + 48) & 63]!;

export type WriggleAction = `aim${number}` | "boost" | "coast";
const AIM_ACTIONS = Array.from({ length: HEADINGS }, (_, k) => `aim${k}` as WriggleAction);

export interface Worm {
  x: number;
  y: number;
  heading: number;
  target: number;
  /** Body points, newest first, as a flat [x0, y0, x1, y1, ...] list. */
  body: number[];
  /** Units travelled since the last body point. */
  travel: number;
  mass: number;
  alive: boolean;
  /** Rivals only: tick when a dead rival comes back. */
  respawnAt: number;
  /** Colour index for rendering. */
  hue: number;
}

export interface Pellet {
  x: number;
  y: number;
  /** Score value. */
  v: number;
  hue: number;
  /** Base pellets respawn when eaten; dropped ones do not. */
  base: boolean;
}

export interface WriggleState extends BaseState {
  rng: number;
  /** worms[0] is the player. */
  worms: Worm[];
  pellets: Pellet[];
  boostWanted: boolean;
  /** Tick of the last aim input, so the client can space them out. */
  aimAt: number;
  cause: null | "wall" | "crash" | "time";
}

export function wormLength(w: Worm): number {
  return WRIGGLE.startLength + Math.floor(w.mass / WRIGGLE.massPerSegment);
}

/** Rivals allowed at a given tick (the difficulty ramp). */
export function rivalCap(tick: number): number {
  return Math.min(WRIGGLE.maxRivals, WRIGGLE.startRivals + Math.floor(tick / WRIGGLE.rivalEvery));
}

/** The heading (0..63) closest to the direction (dx, dy). Integer-only. */
export function headingTo(dx: number, dy: number): number {
  let best = 0;
  let bestDot = -Infinity;
  for (let k = 0; k < HEADINGS; k++) {
    const d = dx * cosOf(k) + dy * sinOf(k);
    if (d > bestDot) {
      bestDot = d;
      best = k;
    }
  }
  return best;
}

/** floor(sqrt(n)) for non-negative integers, by binary search (no floating-point sqrt). */
export function isqrt(n: number): number {
  let lo = 0, hi = Math.min(n, 94_906_265) + 1;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (mid * mid <= n) lo = mid;
    else hi = mid;
  }
  return lo;
}

const dist2 = (ax: number, ay: number, bx: number, by: number) => (ax - bx) ** 2 + (ay - by) ** 2;

function randomPellet(rng: number): [Pellet, number] {
  // Uniform-ish in the disc: pick a heading and a radius from sqrt-shaped buckets.
  let r: number, a: number, h: number;
  [a, rng] = nextInt(rng, HEADINGS * 16);
  [r, rng] = nextInt(rng, 1000);
  [h, rng] = nextInt(rng, 12);
  // sqrt(r / 1000) of the usable radius, in integers.
  const radius = Math.floor((isqrt(r * 1_000_000) * (WRIGGLE.arenaRadius - 1500)) / 31_623);
  const k = a >> 4;
  const x = Math.trunc((cosOf(k) * radius) / 1024) + ((a & 15) - 8) * 40;
  const y = Math.trunc((sinOf(k) * radius) / 1024) + ((a & 15) - 8) * 40;
  return [{ x, y, v: 1, hue: h, base: true }, rng];
}

function newWorm(x: number, y: number, heading: number, mass: number, hue: number): Worm {
  const body: number[] = [];
  const len = WRIGGLE.startLength + Math.floor(mass / WRIGGLE.massPerSegment);
  // Lay the body out straight behind the head.
  for (let i = 0; i < len; i++) {
    body.push(
      x - Math.trunc((cosOf(heading) * WRIGGLE.segment * i) / 1024),
      y - Math.trunc((sinOf(heading) * WRIGGLE.segment * i) / 1024),
    );
  }
  return { x, y, heading, target: heading, body, travel: 0, mass, alive: true, respawnAt: -1, hue };
}

function spawnRival(rng: number, player: Worm, hue: number): [Worm, number] {
  let a: number, m: number, off: number;
  [a, rng] = nextInt(rng, HEADINGS);
  [m, rng] = nextInt(rng, 20);
  [off, rng] = nextInt(rng, 17);
  const r = Math.floor(WRIGGLE.arenaRadius * 0.7);
  let x = 0, y = 0;
  // Try a few spots around the rim; keep away from the player's head.
  for (let tries = 0; tries < 4; tries++) {
    const k = (a + tries * 16) & 63;
    x = Math.trunc((cosOf(k) * r) / 1024);
    y = Math.trunc((sinOf(k) * r) / 1024);
    if (dist2(x, y, player.x, player.y) > 8000 ** 2) break;
  }
  // Head roughly toward the centre.
  const heading = (headingTo(-x, -y) + off - 8) & 63;
  return [newWorm(x, y, heading, m, hue), rng];
}

function createGame(seed: number): WriggleState {
  let rng = deriveSeed(seed, 4);
  const player = newWorm(0, 0, 0, 0, 0);
  const worms = [player];
  for (let i = 0; i < WRIGGLE.startRivals; i++) {
    let w: Worm;
    [w, rng] = spawnRival(rng, player, i + 1);
    worms.push(w);
  }
  const pellets: Pellet[] = [];
  for (let i = 0; i < WRIGGLE.basePellets; i++) {
    let p: Pellet;
    [p, rng] = randomPellet(rng);
    pellets.push(p);
  }
  return { tick: 0, over: false, score: 0, rng, worms, pellets, boostWanted: false, aimAt: -1, cause: null };
}

/** Turn one step toward target along the shorter way. */
function turnToward(heading: number, target: number): number {
  const diff = (target - heading + HEADINGS) & 63;
  if (diff === 0) return heading;
  return diff <= 32 ? (heading + 1) & 63 : (heading + HEADINGS - 1) & 63;
}

function moveWorm(w: Worm, speed: number, tick: number): Worm {
  const heading = tick % WRIGGLE.turnEvery === 0 ? turnToward(w.heading, w.target) : w.heading;
  const x = w.x + Math.trunc((cosOf(heading) * speed) / 1024);
  const y = w.y + Math.trunc((sinOf(heading) * speed) / 1024);
  let travel = w.travel + speed;
  let body = w.body;
  if (travel >= WRIGGLE.segment) {
    body = [x, y, ...body];
    travel -= WRIGGLE.segment;
  }
  const len = wormLength(w) * 2;
  if (body.length > len) body = body.slice(0, len);
  return { ...w, x, y, heading, travel, body };
}

/** True if (x, y) is within collision range of worm b's head or body. */
function touches(x: number, y: number, b: Worm): boolean {
  const lim = (WRIGGLE.radius * 2 * 8) / 10;
  const lim2 = lim * lim;
  if (dist2(x, y, b.x, b.y) < lim2) return true;
  const pts = b.body;
  for (let i = 0; i < pts.length; i += 2) {
    if (dist2(x, y, pts[i]!, pts[i + 1]!) < lim2) return true;
  }
  return false;
}

/** Deterministic rival steering: food-seeking with wall and body avoidance. */
function steerRival(s: WriggleState, idx: number, w: Worm, rng: number): [number, number] {
  const R = WRIGGLE.arenaRadius;
  if (dist2(w.x, w.y, 0, 0) > (R - 3000) ** 2) return [headingTo(-w.x, -w.y), rng];

  // Danger ahead? Swerve.
  const ax = w.x + Math.trunc((cosOf(w.heading) * 1500) / 1024);
  const ay = w.y + Math.trunc((sinOf(w.heading) * 1500) / 1024);
  for (let j = 0; j < s.worms.length; j++) {
    const o = s.worms[j]!;
    if (j === idx || !o.alive) continue;
    if (touches(ax, ay, o)) return [(w.heading + 16) & 63, rng];
  }

  // Nearest pellet within reach.
  let best = -1;
  let bestD = 9000 ** 2;
  for (let i = 0; i < s.pellets.length; i++) {
    const p = s.pellets[i]!;
    const d = dist2(w.x, w.y, p.x, p.y);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  if (best >= 0) {
    const p = s.pellets[best]!;
    return [headingTo(p.x - w.x, p.y - w.y), rng];
  }
  // Wander.
  let r: number;
  [r, rng] = nextInt(rng, 9);
  return [(w.heading + r - 4) & 63, rng];
}

function dropBody(pellets: Pellet[], w: Worm): Pellet[] {
  const out = [...pellets];
  for (let i = 0; i < w.body.length && out.length < WRIGGLE.maxPellets; i += 4) {
    out.push({ x: w.body[i]!, y: w.body[i + 1]!, v: 2, hue: w.hue % 12, base: false });
  }
  return out;
}

function step(s: WriggleState, input: WriggleAction | null): WriggleState {
  if (s.over) return s;
  const tick = s.tick + 1;
  let { rng, boostWanted, aimAt } = s;
  let worms = s.worms.slice();
  let pellets = s.pellets;
  let score = s.score;

  // 1. Player input.
  let player = worms[0]!;
  if (input === "boost") boostWanted = true;
  else if (input === "coast") boostWanted = false;
  else if (input !== null) {
    const k = Number(input.slice(3));
    player = { ...player, target: k & 63 };
    aimAt = s.tick;
  }

  // 2. Rival steering, every aiEvery ticks (staggered per rival).
  for (let i = 1; i < worms.length; i++) {
    const w = worms[i]!;
    if (!w.alive || (s.tick + i) % WRIGGLE.aiEvery !== 0) continue;
    let target: number;
    [target, rng] = steerRival(s, i, w, rng);
    worms[i] = { ...w, target };
  }

  // 3. Movement. Boosting burns mass and drops it behind as a pellet.
  const boosting = boostWanted && player.mass >= WRIGGLE.massPerSegment;
  player = moveWorm(player, boosting ? WRIGGLE.boostSpeed : WRIGGLE.speed, tick);
  if (boosting && tick % WRIGGLE.boostBurnEvery === 0) {
    player = { ...player, mass: player.mass - 1 };
    const n = player.body.length;
    if (pellets.length < WRIGGLE.maxPellets && n >= 2) {
      pellets = [...pellets, { x: player.body[n - 2]!, y: player.body[n - 1]!, v: 1, hue: 0, base: false }];
    }
  }
  worms[0] = player;
  for (let i = 1; i < worms.length; i++) {
    if (worms[i]!.alive) worms[i] = moveWorm(worms[i]!, WRIGGLE.speed, tick);
  }

  // 4. Collisions, decided simultaneously from the moved positions.
  const R2 = WRIGGLE.arenaRadius ** 2;
  if (dist2(player.x, player.y, 0, 0) > R2) {
    return { ...s, tick, rng, worms, pellets, score, boostWanted, aimAt, over: true, cause: "wall" };
  }
  const dead = new Array<boolean>(worms.length).fill(false);
  for (let i = 0; i < worms.length; i++) {
    const a = worms[i]!;
    if (!a.alive) continue;
    if (i > 0 && dist2(a.x, a.y, 0, 0) > R2) {
      dead[i] = true;
      continue;
    }
    for (let j = 0; j < worms.length; j++) {
      if (j === i || !worms[j]!.alive) continue;
      if (touches(a.x, a.y, worms[j]!)) {
        dead[i] = true;
        break;
      }
    }
  }
  if (dead[0]) {
    return { ...s, tick, rng, worms, pellets, score, boostWanted, aimAt, over: true, cause: "crash" };
  }
  for (let i = 1; i < worms.length; i++) {
    if (!dead[i]) continue;
    pellets = dropBody(pellets, worms[i]!);
    worms[i] = { ...worms[i]!, alive: false, body: [], respawnAt: tick + WRIGGLE.rivalRespawnTicks };
  }

  // 5. Eating. The player eats first, then rivals in order.
  const eat2 = WRIGGLE.eatRadius ** 2;
  for (let i = 0; i < worms.length; i++) {
    const w = worms[i]!;
    if (!w.alive) continue;
    let gained = 0;
    let next: Pellet[] | null = null;
    for (let p = 0; p < pellets.length; p++) {
      const pe = pellets[p]!;
      if (dist2(w.x, w.y, pe.x, pe.y) >= eat2) {
        next?.push(pe);
        continue;
      }
      if (!next) next = pellets.slice(0, p);
      gained += pe.v;
      if (pe.base) {
        let np: Pellet;
        [np, rng] = randomPellet(rng);
        next.push(np);
      }
    }
    if (next) {
      pellets = next;
      worms[i] = { ...w, mass: w.mass + gained };
      if (i === 0) score += gained;
    }
  }

  // 6. Rivals: respawn the dead and add more on the ramp schedule.
  const cap = rivalCap(tick);
  for (let i = 1; i < worms.length; i++) {
    const w = worms[i]!;
    if (!w.alive && w.respawnAt <= tick) {
      let nw: Worm;
      [nw, rng] = spawnRival(rng, worms[0]!, w.hue);
      worms[i] = nw;
    }
  }
  while (worms.length - 1 < cap) {
    let nw: Worm;
    [nw, rng] = spawnRival(rng, worms[0]!, worms.length);
    worms = [...worms, nw];
  }

  if (tick >= MAX_TICKS) {
    return { ...s, tick, rng, worms, pellets, score, boostWanted, aimAt, over: true, cause: "time" };
  }
  return { ...s, tick, rng, worms, pellets, score, boostWanted, aimAt };
}

export const wriggle: GameEngine<WriggleState, WriggleAction> = {
  id: "wriggle",
  name: "Wriggle",
  actions: [...AIM_ACTIONS, "boost", "coast"],
  maxActionsPerSecond: 30,
  createGame,
  step,
  getScore: (s) => s.score,
  isOver: (s) => s.over,
};
