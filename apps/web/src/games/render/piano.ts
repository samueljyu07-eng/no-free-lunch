import { PIANO, laneAt, rowBottom, scrollSpeed, type PianoState } from "@nfl/engine";

const W = 480;
const H = 640;
const LANE = W / PIANO.lanes;
const ROW_PX = H / PIANO.visibleRows;
const K = ROW_PX / PIANO.rowHeight; // px per unit
const LETTERS = ["D", "F", "J", "K"];

export function renderPiano(ctx: CanvasRenderingContext2D, s: PianoState, alpha: number): void {
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(0, 0, W, H);

  // Smooth scrolling between ticks.
  const moving = s.started && !s.over;
  const view: PianoState = moving ? { ...s, scroll: s.scroll + scrollSpeed(s.score) * alpha } : s;

  // Lane key letters, faint, at the bottom of each lane.
  ctx.font = "600 44px ui-sans-serif, system-ui";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#e2e8f0";
  for (let l = 0; l < PIANO.lanes; l++) ctx.fillText(LETTERS[l]!, (l + 0.5) * LANE, H - ROW_PX / 2);

  // Rows around the visible window.
  const first = Math.max(0, Math.floor(view.scroll / PIANO.rowHeight) - 1);
  for (let r = first; r < first + PIANO.visibleRows + 2; r++) {
    const bottom = rowBottom(view, r);
    const y = H - (bottom + PIANO.rowHeight) * K;
    if (y > H || y + ROW_PX < 0) continue;
    const lane = laneAt(s.laneSeed, r);
    const hit = r < s.next;
    const isNext = r === s.next;
    let color = hit ? "#cbd5e1" : "#0f172a";
    if (s.over && isNext && s.cause === "miss") color = blink(s.tick) ? "#ef4444" : "#0f172a";
    ctx.fillStyle = color;
    ctx.fillRect(lane * LANE + 1, y + 1, LANE - 2, ROW_PX - 2);

    if (isNext && !s.over) {
      ctx.fillStyle = "#94a3b8";
      ctx.font = "700 30px ui-sans-serif, system-ui";
      ctx.fillText(LETTERS[lane]!, (lane + 0.5) * LANE, y + ROW_PX / 2);
      if (!s.started) {
        ctx.font = "600 16px ui-sans-serif, system-ui";
        ctx.fillText("START", (lane + 0.5) * LANE, y + ROW_PX / 2 + 32);
      }
    }
    if (s.over && isNext && s.cause === "wrong") {
      ctx.fillStyle = blink(s.tick) ? "#ef4444" : "#fca5a5";
      ctx.fillRect(s.wrongLane * LANE + 1, y + 1, LANE - 2, ROW_PX - 2);
    }
  }

  // Lane dividers
  ctx.fillStyle = "#cbd5e1";
  for (let l = 1; l < PIANO.lanes; l++) ctx.fillRect(l * LANE - 0.5, 0, 1, H);

  // Score
  ctx.font = "800 56px ui-sans-serif, system-ui";
  ctx.fillStyle = "#ef4444";
  ctx.fillText(String(s.score), W / 2, 52);
}

function blink(tick: number) {
  return Math.floor(tick / 8) % 2 === 0;
}
