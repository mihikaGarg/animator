// The canvas animation loop. The renderer is kept out of React: render.ts computes
// the full curve of every path once (whenever the code or `shapeSlider` changes) and
// App pushes it here via `setDrawing`. A single requestAnimationFrame loop owns the
// clock and, each frame, reveals a growing prefix of the precomputed points straight
// to the 2D context. So per frame there is no geometry work and no re-rendering —
// just canvas strokes — which is what lets many paths animate at high frames per
// second.
//
// Drawing Memory: each time setDrawing replaces the live drawing, the previous one
// is kept as a translucent "ghost" layer behind it.

import type { RenderPath } from "./render";

interface CanvasPath {
  readonly pts: Float64Array; // [x0, y0, x1, y1, ...]
  readonly thickness: number;
  readonly color: string;
  readonly start: number;
  readonly end: number;
}

interface HistoryLayer {
  readonly paths: CanvasPath[];
  frozen: boolean;
}

let canvas: HTMLCanvasElement | null = null;
let ctx: CanvasRenderingContext2D | null = null;
let drawing: { paths: CanvasPath[]; endClock: number } = {
  paths: [],
  endClock: Infinity,
};
let history: HistoryLayer[] = [];
let maxHistory = 5;
let fadeStrength = 0.55; // higher = older ghosts fade more
let rate = 1; // a multiple of normal speed; negative plays the drawing backward
let clock = 0; // the drawing's time, in tenths of a second, in [0, endClock]
let lastTs = 0;
let running = false;
let framesWithoutCanvas = 0;

const TENTHS_PER_SECOND = 10;
// How many frames (about 10 seconds' worth) to wait for the canvas to appear
// before reporting that it hasn't.
const MAX_FRAMES_WITHOUT_CANVAS = 600;

function toCanvasPaths(renderPaths: ReadonlyArray<RenderPath>): CanvasPath[] {
  return renderPaths.map((p) => ({
    pts: new Float64Array(p.points.flatMap((q) => [q.x, q.y])),
    thickness: p.thickness,
    color: p.color,
    start: p.start,
    end: p.end,
  }));
}

function trimHistory() {
  // Drop oldest unfrozen layers until we're within the limit.
  while (history.length > maxHistory) {
    const idx = history.findIndex((layer) => !layer.frozen);
    if (idx < 0) break;
    history.splice(idx, 1);
  }
}

/**
 * Replace the drawing being animated in the page's
 * `<canvas id="animation-canvas">` element. If that element doesn't appear within
 * about 10 seconds, this logs an error to the browser console. This keeps the
 * current time, so a drawing that replaces a finished one appears complete. To
 * animate it from the start, also call resetClock.
 *
 * The previous non-empty drawing is pushed onto the ghost-history stack.
 */
export function setDrawing(renderPaths: ReadonlyArray<RenderPath>) {
  const paths = toCanvasPaths(renderPaths);
  // Archive the previous drawing only when the new one actually differs, so
  // identical re-evals (e.g. unused slider moves) don't spam ghost layers.
  if (drawing.paths.length > 0 && !samePaths(drawing.paths, paths)) {
    history.push({ paths: drawing.paths, frozen: false });
    trimHistory();
  }
  // Keep the current clock across drawing swaps: dragging the shape slider on an
  // already-finished drawing shows the new shape complete, rather than restarting.
  // `endClock` is the moment the last path finishes drawing, past which the frame
  // loop holds time still (see frame).
  drawing = { paths, endClock: drawingEndClock(paths) };
  if (!running) {
    running = true;
    lastTs = performance.now();
    requestAnimationFrame(frame);
  }
}

function samePaths(a: ReadonlyArray<CanvasPath>, b: ReadonlyArray<CanvasPath>) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const p = a[i]!;
    const q = b[i]!;
    if (
      p.thickness !== q.thickness ||
      p.start !== q.start ||
      p.end !== q.end ||
      p.color !== q.color ||
      p.pts.length !== q.pts.length
    ) {
      return false;
    }
    for (let j = 0; j < p.pts.length; j++) {
      if (p.pts[j] !== q.pts[j]) return false;
    }
  }
  return true;
}

// The clock at which every path has fully drawn — the largest per-path finish
// time (u = 1). A path finishes at its `end` time, or right at `start` when it
// has no positive duration (end ≤ start, an instant path). An empty drawing
// has nothing to finish, so time runs on unbounded (Infinity).
function drawingEndClock(paths: ReadonlyArray<CanvasPath>): number {
  let end = Infinity;
  for (const p of paths) {
    const finish = Math.max(p.start, p.end);
    end = end === Infinity ? finish : Math.max(end, finish);
  }
  return end;
}

/**
 * Set the animation's speed, as a multiple of its normal speed: 1 is normal and is
 * where it starts, 0 pauses, and a negative rate plays it backward. Time stops at
 * the start of the drawing and when its last path finishes, so playing a finished
 * drawing again takes a call to resetClock.
 */
export function setSpeed(r: number) {
  rate = r;
}

/** Jump the animation back to its start, where the canvas is empty. */
export function resetClock() {
  clock = 0;
}

/** How strongly older ghosts fade (0 = all equally visible, 1 = oldest nearly gone). */
export function setHistoryFade(strength: number) {
  fadeStrength = clamp(strength, 0, 1);
}

/** Max number of ghost layers to keep (frozen layers still count toward the cap). */
export function setHistoryLimit(limit: number) {
  maxHistory = Math.max(0, Math.floor(limit));
  trimHistory();
}

/** Freeze a snapshot of the current drawing so it stays visible in history. */
export function freezeCurrentDrawing() {
  if (drawing.paths.length === 0) return;
  history.push({ paths: drawing.paths, frozen: true });
  trimHistory();
}

/** Remove every historical layer (including frozen ones). */
export function clearHistory() {
  history = [];
}

function frame(ts: number) {
  // Cap dt so a backgrounded/paused tab can't jump the clock far ahead.
  const dt = Math.min((ts - lastTs) / 1000, 0.1);
  lastTs = ts;
  // The clock runs forward, each path drawing in over its window and then
  // staying; there is no loop back to an empty canvas. It is bounded at both
  // ends: reverse rewinds only as far as the start (0), and forward stops the
  // instant the last path has fully drawn (endClock), so time never runs on past
  // a finished drawing.
  clock += dt * rate * TENTHS_PER_SECOND;
  clock = clamp(clock, 0, drawing.endClock);
  render();
  requestAnimationFrame(frame);
}

// Match the backing store to the element's CSS size (× device pixel ratio) so
// the drawing stays crisp; only touched when the size actually changes.
function ensureSize(canvas: HTMLCanvasElement) {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(canvas.clientWidth * dpr);
  const h = Math.round(canvas.clientHeight * dpr);
  if (w > 0 && h > 0 && (canvas.width !== w || canvas.height !== h)) {
    canvas.width = w;
    canvas.height = h;
  }
}

// Find the page's canvas, which React can add to the page after the first drawing
// arrives. Returns whether it is there.
function findCanvas(): boolean {
  const el = document.getElementById("animation-canvas");
  if (!(el instanceof HTMLCanvasElement)) {
    framesWithoutCanvas += 1;
    if (framesWithoutCanvas === MAX_FRAMES_WITHOUT_CANVAS) {
      console.error(
        'The page has no <canvas id="animation-canvas"> element to draw on.',
      );
    }
    return false;
  }
  if (el !== canvas) {
    canvas = el;
    ctx = canvas.getContext("2d");
  }
  return true;
}

function render() {
  if (!findCanvas() || !canvas || !ctx) return;
  ensureSize(canvas);
  const w = canvas.width;
  const h = canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  // Draw functions work in a 0..1000 world centred on the origin: scale it to
  // fill the canvas and translate (0, 0) to the middle, so positive coordinates
  // run toward the bottom-right corner.
  ctx.setTransform(w / 1000, 0, 0, h / 1000, w / 2, h / 2);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Ghosts first (oldest → newest), fully drawn and translucent.
  const n = history.length;
  for (let i = 0; i < n; i++) {
    const age = n - i; // 1 = newest ghost, n = oldest
    const alpha = history[i]!.frozen
      ? 0.45
      : Math.max(0.08, 0.65 * Math.pow(1 - fadeStrength * 0.85, age));
    ctx.globalAlpha = alpha;
    for (const p of history[i]!.paths) {
      drawUpToU(ctx, p, 1);
    }
  }

  // Live drawing on top at full opacity.
  ctx.globalAlpha = 1;
  for (const p of drawing.paths) {
    // Each path is revealed by a parameter u ∈ [0, 1] that advances at a steady
    // rate. A path is complete once u reaches 1.
    const u = penU(p);
    // `u` clamps to 0 both before a path starts and at the very instant it
    // does, so it can't tell "not yet" from "just begun". Gate on the start
    // time instead, so a just-begun path is shown at rest at u = 0
    // rather than staying hidden until the clock advances.
    if (clock >= p.start) {
      drawUpToU(ctx, p, u);
    }
  }
}

// How much of a path is revealed now: its parameter u ∈ [0, 1], advancing
// linearly from its start time to its end time — 0 before it starts, 1 once
// done. A path with no positive duration (end ≤ start) appears complete the
// moment it starts.
function penU(p: CanvasPath): number {
  const duration = p.end - p.start;
  if (duration <= 0) return clock >= p.start ? 1 : 0;
  const u = (clock - p.start) / duration;
  return u < 0 ? 0 : u > 1 ? 1 : u;
}

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

// Stroke the first `u` fraction of a path's polyline, interpolating the final
// partial segment so the curve reveals smoothly rather than a vertex at a time.
function drawUpToU(ctx: CanvasRenderingContext2D, p: CanvasPath, u: number) {
  const pts = p.pts;
  const count = pts.length / 2;
  if (count < 2) return;
  const segs = count - 1;
  const f = u * segs;
  const k = Math.min(segs, Math.floor(f));
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 1; i <= k; i++) ctx.lineTo(pts[2 * i], pts[2 * i + 1]);
  const frac = f - k;
  if (k < segs && frac > 0) {
    const ax = pts[2 * k];
    const ay = pts[2 * k + 1];
    const bx = pts[2 * k + 2];
    const by = pts[2 * k + 3];
    ctx.lineTo(ax + (bx - ax) * frac, ay + (by - ay) * frac);
  }
  ctx.lineWidth = p.thickness;
  ctx.strokeStyle = p.color;
  ctx.stroke();
}
