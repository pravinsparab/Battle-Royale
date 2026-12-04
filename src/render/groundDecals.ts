import { WORLD_SIZE, type MapId } from '../sim/constants';
import { SeededRng } from '../sim/rng';
import type { MapData, RockCircle } from '../sim/types';
import { isPointInWater } from '../sim/water';

export type GroundDecalKind = 'grass' | 'flower' | 'crack' | 'pebble' | 'ripple' | 'leaf';

export interface GroundDecal {
  kind: GroundDecalKind;
  x: number;
  y: number;
  size: number;
  rot: number;
  /** 0..1 colour variation. */
  tint: number;
}
export interface PoiPad {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface DirtPath {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
}
export interface Canopy {
  x: number;
  y: number;
  r: number;
}
export interface GroundDetail {
  decals: GroundDecal[];
  pads: PoiPad[];
  paths: DirtPath[];
  canopies: Canopy[];
}

const DECAL_COUNT = 900;
const CANOPY_COUNT = 40;
const PATH_WIDTH = 34;
const PAD_WALL_RANGE = 260;
const PAD_PADDING = 40;
const PAD_MIN = 160;
const CANOPY_POI_CLEARANCE = 60;
const EDGE_MARGIN = 24;

const BIOME_KINDS: Record<MapId, readonly GroundDecalKind[]> = {
  river: ['grass', 'flower', 'pebble'],
  desert: ['crack', 'pebble', 'ripple'],
  plantation: ['grass', 'leaf', 'flower'],
  islands: ['grass', 'pebble', 'ripple'],
};

function nearWater(x: number, y: number, map: MapData): boolean {
  const d = 36;
  return (
    isPointInWater(x + d, y, map) ||
    isPointInWater(x - d, y, map) ||
    isPointInWater(x, y + d, map) ||
    isPointInWater(x, y - d, map)
  );
}

function generatePads(map: MapData): PoiPad[] {
  return map.pois.map((poi) => {
    let x0 = poi.x;
    let y0 = poi.y;
    let x1 = poi.x;
    let y1 = poi.y;
    for (const w of map.walls) {
      const cx = w.x + w.w / 2;
      const cy = w.y + w.h / 2;
      if (Math.hypot(cx - poi.x, cy - poi.y) > PAD_WALL_RANGE) continue;
      x0 = Math.min(x0, w.x);
      y0 = Math.min(y0, w.y);
      x1 = Math.max(x1, w.x + w.w);
      y1 = Math.max(y1, w.y + w.h);
    }
    x0 -= PAD_PADDING;
    y0 -= PAD_PADDING;
    x1 += PAD_PADDING;
    y1 += PAD_PADDING;
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const w = Math.max(PAD_MIN, x1 - x0);
    const h = Math.max(PAD_MIN, y1 - y0);
    return { x: cx - w / 2, y: cy - h / 2, w, h };
  });
}

/** Prim's minimum spanning tree over POI centres. */
function generatePaths(map: MapData): DirtPath[] {
  const pois = map.pois;
  const paths: DirtPath[] = [];
  if (pois.length < 2) return paths;
  const inTree = new Array<boolean>(pois.length).fill(false);
  inTree[0] = true;
  for (let n = 1; n < pois.length; n++) {
    let best = Infinity;
    let bi = -1;
    let bj = -1;
    for (let i = 0; i < pois.length; i++) {
      if (!inTree[i]) continue;
      for (let j = 0; j < pois.length; j++) {
        if (inTree[j]) continue;
        const d = Math.hypot(pois[i].x - pois[j].x, pois[i].y - pois[j].y);
        if (d < best) {
          best = d;
          bi = i;
          bj = j;
        }
      }
    }
    inTree[bj] = true;
    paths.push({ x1: pois[bi].x, y1: pois[bi].y, x2: pois[bj].x, y2: pois[bj].y, width: PATH_WIDTH });
  }
  return paths;
}

function circleHitsRect(cx: number, cy: number, r: number, x: number, y: number, w: number, h: number): boolean {
  const nx = Math.max(x, Math.min(cx, x + w));
  const ny = Math.max(y, Math.min(cy, y + h));
  return Math.hypot(cx - nx, cy - ny) < r;
}

function generateCanopies(map: MapData, rng: SeededRng): Canopy[] {
  const out: Canopy[] = [];
  if (map.mapId === 'desert') return out;
  for (let attempt = 0; attempt < CANOPY_COUNT * 20 && out.length < CANOPY_COUNT; attempt++) {
    const r = rng.range(34, 62);
    const x = rng.range(EDGE_MARGIN, WORLD_SIZE - EDGE_MARGIN);
    const y = rng.range(EDGE_MARGIN, WORLD_SIZE - EDGE_MARGIN);
    if (map.pois.some((p) => Math.hypot(p.x - x, p.y - y) < CANOPY_POI_CLEARANCE + r * 0.5)) continue;
    if (map.walls.some((w) => circleHitsRect(x, y, r, w.x, w.y, w.w, w.h))) continue;
    if (isPointInWater(x, y, map) || nearWater(x, y, map)) continue;
    if (
      isPointInWater(x + r, y, map) ||
      isPointInWater(x - r, y, map) ||
      isPointInWater(x, y + r, map) ||
      isPointInWater(x, y - r, map)
    ) {
      continue;
    }
    out.push({ x, y, r });
  }
  return out;
}

/** Purely cosmetic, render-only: uses its own RNG and never touches sim state. */
export function generateGroundDetail(map: MapData): GroundDetail {
  const rng = new SeededRng((map.seed ^ 0x5eed) >>> 0);
  const kinds = BIOME_KINDS[map.mapId];
  const decals: GroundDecal[] = [];
  for (let attempt = 0; attempt < DECAL_COUNT * 6 && decals.length < DECAL_COUNT; attempt++) {
    const x = rng.range(EDGE_MARGIN, WORLD_SIZE - EDGE_MARGIN);
    const y = rng.range(EDGE_MARGIN, WORLD_SIZE - EDGE_MARGIN);
    let kind = kinds[Math.floor(rng.next() * kinds.length)];
    const size = rng.range(5, 12);
    const rot = rng.range(0, Math.PI * 2);
    const tint = rng.next();
    if (isPointInWater(x, y, map)) continue;
    if (map.mapId === 'islands' && kind === 'ripple' && !nearWater(x, y, map)) kind = 'grass';
    decals.push({ kind, x, y, size, rot, tint });
  }
  return {
    decals,
    pads: generatePads(map),
    paths: generatePaths(map),
    canopies: generateCanopies(map, rng),
  };
}

/** Faceted rock outline: 7-9 vertices, radius in [0.85r, 1.05r]. Deterministic per rock + seed. */
export function rockPolygon(rock: RockCircle, seed: number): { x: number; y: number }[] {
  const rng = new SeededRng(
    ((seed ^ Math.imul(Math.round(rock.x), 73856093) ^ Math.imul(Math.round(rock.y), 19349663)) >>> 0) || 1,
  );
  const n = 7 + Math.floor(rng.next() * 3);
  const offset = rng.range(0, Math.PI * 2);
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) {
    const a = offset + ((i + rng.range(-0.2, 0.2)) / n) * Math.PI * 2;
    const rad = rock.r * rng.range(0.85, 1.05);
    pts.push({ x: rock.x + Math.cos(a) * rad, y: rock.y + Math.sin(a) * rad });
  }
  return pts;
}
