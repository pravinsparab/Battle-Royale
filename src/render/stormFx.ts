import type { StormState } from '../sim/types';

const TWO_PI = Math.PI * 2;
const GRADE_RANGE = 120;

/** Wavy storm boundary: radius r + 6·sin(8θ + 1.7t) + 3·sin(13θ − 2.3t). */
export function stormEdgePoints(
  cx: number,
  cy: number,
  r: number,
  timeSec: number,
  segments: number,
): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i < segments; i++) {
    const th = (i / segments) * TWO_PI;
    const rr = r + 6 * Math.sin(8 * th + 1.7 * timeSec) + 3 * Math.sin(13 * th - 2.3 * timeSec);
    pts.push({ x: cx + Math.cos(th) * rr, y: cy + Math.sin(th) * rr });
  }
  return pts;
}

export function stormSegmentsFor(r: number): number {
  return Math.min(720, Math.max(48, Math.round((TWO_PI * r) / 24)));
}

/** 0 inside the active circle, ramping linearly to 1 at 120 u outside. */
export function outsideStormAmount(p: { x: number; y: number }, storm: StormState): number {
  const d = Math.hypot(p.x - storm.activeX, p.y - storm.activeY) - storm.activeR;
  if (d <= 0) return 0;
  return Math.min(1, d / GRADE_RANGE);
}
