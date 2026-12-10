import { describe, expect, it } from "vitest";
import {
  HEADINGS,
  WRIGGLE,
  cosOf,
  headingTo,
  isqrt,
  rivalCap,
  sinOf,
  wormLength,
  wriggle,
  type WriggleState,
} from "../src";

const run = (s: WriggleState, n: number, input: Parameters<typeof wriggle.step>[1] = null) => {
  for (let i = 0; i < n && !s.over; i++) s = wriggle.step(s, i === 0 ? input : null);
  return s;
};

describe("Wriggle", () => {
  it("heading table: sin is cos shifted a quarter turn, headingTo inverts it", () => {
    expect(cosOf(0)).toBe(1024);
    expect(sinOf(16)).toBe(1024);
    for (let k = 0; k < HEADINGS; k++) expect(headingTo(cosOf(k), sinOf(k))).toBe(k);
  });

  it("isqrt is exact floor(sqrt(n))", () => {
    for (const n of [0, 1, 2, 3, 4, 15, 16, 17, 999_999, 1_000_000, 999_000_000]) {
      const r = isqrt(n);
      expect(r * r).toBeLessThanOrEqual(n);
      expect((r + 1) * (r + 1)).toBeGreaterThan(n);
    }
  });

  it("starts with the player in the centre, rivals away from it, and the base pellets", () => {
    const s = wriggle.createGame(1);
    expect(s.worms[0]).toMatchObject({ x: 0, y: 0, alive: true });
    expect(s.worms).toHaveLength(1 + WRIGGLE.startRivals);
    expect(s.pellets).toHaveLength(WRIGGLE.basePellets);
    for (const p of s.pellets) expect(p.x * p.x + p.y * p.y).toBeLessThan(WRIGGLE.arenaRadius ** 2);
  });

  it("turns toward the aim one step every turnEvery ticks", () => {
    const s = wriggle.step(wriggle.createGame(1), "aim8");
    expect(s.worms[0]!.target).toBe(8);
    expect(run(s, 8 * WRIGGLE.turnEvery).worms[0]!.heading).toBe(8);
    expect(run(s, 4 * WRIGGLE.turnEvery - 2).worms[0]!.heading).toBeLessThan(8);
    // The short way round: aiming at 60 from 0 turns left (down through 63).
    const left = run(wriggle.step(wriggle.createGame(1), "aim60"), WRIGGLE.turnEvery * 2);
    expect(left.worms[0]!.heading).toBeGreaterThan(58);
  });

  it("ends the run at the arena edge", () => {
    // Remove the rivals so nothing else can end the run first.
    const s0 = { ...wriggle.createGame(1), worms: [wriggle.createGame(1).worms[0]!] };
    const s = run(s0, 10_000);
    expect(s.cause).toBe("wall");
  });

  it("running into a rival's body ends the run", () => {
    const base = wriggle.createGame(1);
    const me = base.worms[0]!;
    const wall = { ...base.worms[1]!, x: 900, y: -2000, body: [900, -1000, 900, 0, 900, 1000], heading: 16, target: 16 };
    const s = run({ ...base, worms: [me, wall], pellets: [] }, 20);
    expect(s).toMatchObject({ over: true, cause: "crash" });
  });

  it("a rival that hits your body dies, drops pellets, and respawns later", () => {
    const base = wriggle.createGame(1);
    // Player heading +y from (0,0) with a long body behind it along -y.
    const body: number[] = [];
    for (let i = 0; i < 12; i++) body.push(0, -i * WRIGGLE.segment);
    const me = { ...base.worms[0]!, heading: 16, target: 16, body, mass: 4 };
    // Rival heading -x straight at the player's body.
    const rival = { ...base.worms[1]!, x: 1200, y: -2000, heading: 32, target: 32, body: [1200, -2000] };
    let s: WriggleState = { ...base, worms: [me, rival], pellets: [] };
    for (let i = 0; i < 12 && s.worms[1]!.alive; i++) s = wriggle.step(s, null);
    expect(s.over).toBe(false);
    expect(s.worms[1]!.alive).toBe(false);
    expect(s.pellets.length).toBeGreaterThan(0);
    s = run(s, WRIGGLE.rivalRespawnTicks + 1);
    expect(s.worms[1]!.alive).toBe(true);
  });

  it("eating pellets scores and grows the worm", () => {
    const base = wriggle.createGame(1);
    const s = wriggle.step({ ...base, pellets: [{ x: 150, y: 0, v: 2, hue: 0, base: false }] }, null);
    expect(s.score).toBe(2);
    expect(s.worms[0]!.mass).toBe(2);
    expect(wormLength(s.worms[0]!)).toBe(WRIGGLE.startLength + 1);
  });

  it("boosting doubles speed and burns mass; without mass it does nothing", () => {
    const base = wriggle.createGame(1);
    const solo = { ...base, worms: [{ ...base.worms[0]!, mass: 10 }], pellets: [] };
    const boosted = run(solo, WRIGGLE.boostBurnEvery, "boost");
    expect(boosted.worms[0]!.x).toBe(WRIGGLE.boostSpeed * WRIGGLE.boostBurnEvery);
    expect(boosted.worms[0]!.mass).toBe(9);
    const broke = run({ ...solo, worms: [{ ...solo.worms[0]!, mass: 0 }] }, 4, "boost");
    expect(broke.worms[0]!.x).toBe(WRIGGLE.speed * 4);
  });

  it("adds rivals on a fixed schedule", () => {
    expect(rivalCap(0)).toBe(4);
    expect(rivalCap(WRIGGLE.rivalEvery)).toBe(5);
    expect(rivalCap(10 ** 9)).toBe(WRIGGLE.maxRivals);
  });
});
