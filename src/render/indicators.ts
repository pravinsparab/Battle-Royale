import type { WeaponSpec } from '../sim/constants';

const GAP_MIN = 4;
const GAP_MAX = 80;
const RECOIL_GAP_PX = 6;

/** Crosshair tick gap in screen px reflecting the weapon's actual cone at `distPx` from the player. */
export function crosshairGapPx(spec: WeaponSpec, moving: boolean, recoil01: number, distPx: number): number {
  const deg = spec.baseSpreadDeg + (moving ? spec.moveBloomDeg : 0);
  const gap = distPx * Math.tan((deg * Math.PI) / 180 / 2) + RECOIL_GAP_PX * recoil01;
  return Math.min(GAP_MAX, Math.max(GAP_MIN, gap));
}

/**
 * Off-screen indicator placement: null when (sx, sy) is on-screen, else the point where the ray from the
 * view centre toward it meets the view rect inset by `margin`.
 */
export function edgeIndicator(
  sx: number,
  sy: number,
  viewW: number,
  viewH: number,
  margin: number,
): { x: number; y: number; angle: number } | null {
  if (sx >= 0 && sx <= viewW && sy >= 0 && sy <= viewH) return null;
  const cx = viewW / 2;
  const cy = viewH / 2;
  const dx = sx - cx;
  const dy = sy - cy;
  const halfW = Math.max(1, cx - margin);
  const halfH = Math.max(1, cy - margin);
  const t = Math.min(dx !== 0 ? halfW / Math.abs(dx) : Infinity, dy !== 0 ? halfH / Math.abs(dy) : Infinity);
  return { x: cx + dx * t, y: cy + dy * t, angle: Math.atan2(dy, dx) };
}

/** Filled arrow chevron pointing along `angle`. */
export function drawChevron(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  color: string,
  alpha: number,
): void {
  if (alpha <= 0) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.fillStyle = color;
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.8)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(12, 0);
  ctx.lineTo(-6, -9);
  ctx.lineTo(-2, 0);
  ctx.lineTo(-6, 9);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}
