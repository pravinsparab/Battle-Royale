import type { BridgeRect, LandZone, MapData, WaterZone } from './types';

export function isPointInBridge(x: number, y: number, bridges: readonly BridgeRect[]): boolean {
  for (const b of bridges) {
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
      return true;
    }
  }
  return false;
}

export function isPointInLandZone(x: number, y: number, zone: LandZone): boolean {
  if (zone.shape === 'circle') {
    const r = zone.r ?? 0;
    const dx = x - zone.x;
    const dy = y - zone.y;
    return dx * dx + dy * dy <= r * r;
  }
  const w = zone.w ?? 0;
  const h = zone.h ?? 0;
  return x >= zone.x && x <= zone.x + w && y >= zone.y && y <= zone.y + h;
}

export function isPointInWaterZone(x: number, y: number, zone: WaterZone): boolean {
  if (zone.shape === 'circle') {
    const dx = x - zone.x;
    const dy = y - zone.y;
    return dx * dx + dy * dy <= zone.r * zone.r;
  }
  const x2 = zone.x2 ?? zone.x;
  const y2 = zone.y2 ?? zone.y;
  return distSqToSegment(x, y, zone.x, zone.y, x2, y2) <= zone.r * zone.r;
}

export function isPointInWaterFromParts(
  x: number,
  y: number,
  baseTerrain: 'land' | 'water',
  landZones: readonly LandZone[],
  waterZones: readonly WaterZone[],
  bridges: readonly BridgeRect[],
): boolean {
  if (isPointInBridge(x, y, bridges)) return false;

  if (baseTerrain === 'water') {
    let onLand = false;
    for (const lz of landZones) {
      if (isPointInLandZone(x, y, lz)) {
        onLand = true;
        break;
      }
    }
    if (!onLand) return true;
  }

  for (const wz of waterZones) {
    if (isPointInWaterZone(x, y, wz)) return true;
  }

  return false;
}

export function isPointInWater(x: number, y: number, map: MapData): boolean {
  return isPointInWaterFromParts(x, y, map.baseTerrain, map.landZones, map.waterZones, map.bridges);
}

/**
 * Finds the nearest dry bridge or land point for AI bots escaping water.
 */
export function findNearestDryPoint(x: number, y: number, map: MapData): { x: number; y: number } {
  let best: { x: number; y: number; d2: number } | null = null;

  for (const b of map.bridges) {
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    const d2 = (cx - x) ** 2 + (cy - y) ** 2;
    if (!best || d2 < best.d2) best = { x: cx, y: cy, d2 };
  }

  for (const poi of map.pois) {
    if (isPointInWater(poi.x, poi.y, map)) continue;
    const d2 = (poi.x - x) ** 2 + (poi.y - y) ** 2;
    if (!best || d2 < best.d2) best = { x: poi.x, y: poi.y, d2 };
  }

  if (best) return { x: best.x, y: best.y };

  // Fallback radial search
  for (let r = 80; r <= 640; r += 80) {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const px = Math.max(40, Math.min(3160, x + Math.cos(a) * r));
      const py = Math.max(40, Math.min(3160, y + Math.sin(a) * r));
      if (!isPointInWater(px, py, map)) return { x: px, y: py };
    }
  }

  return { x: 1600, y: 1600 };
}

function distSqToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return (px - x1) ** 2 + (py - y1) ** 2;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return (px - projX) ** 2 + (py - projY) ** 2;
}
