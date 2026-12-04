import { BUSH_REVEAL_RADIUS, WORLD_SIZE } from '../sim/constants';
import type { MapData } from '../sim/types';
import type { SnapshotPlayer, WorldSnapshot } from '../net/transport';
import { BIOME_PALETTES, PALETTE } from './palette';
import { rockPolygon, type Canopy, type GroundDecal, type GroundDetail } from './groundDecals';
import { stormEdgePoints, stormSegmentsFor } from './stormFx';
import type { AnimState } from './playerAnimator';
import type { BushCircle } from '../sim/types';

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Bounding box of a water zone including its sand bank. */
function waterZoneBounds(wz: MapData['waterZones'][number]): [number, number, number, number] {
  if (wz.shape === 'circle') {
    const r = wz.r + 14;
    return [wz.x - r, wz.y - r, wz.x + r, wz.y + r];
  }
  const x2 = wz.x2 ?? wz.x;
  const y2 = wz.y2 ?? wz.y;
  const pad = wz.r + 13;
  return [Math.min(wz.x, x2) - pad, Math.min(wz.y, y2) - pad, Math.max(wz.x, x2) + pad, Math.max(wz.y, y2) + pad];
}

function waterZoneVisible(
  wz: MapData['waterZones'][number],
  left: number,
  top: number,
  right: number,
  bottom: number,
): boolean {
  const [x0, y0, x1, y1] = waterZoneBounds(wz);
  return !(x1 < left || x0 > right || y1 < top || y0 > bottom);
}

/** Everything static in the world surface (cacheable per chunk). Bounds cull grid, water and labels. */
export function drawStaticWorld(
  ctx: Ctx2D,
  map: MapData,
  left: number,
  top: number,
  right: number,
  bottom: number,
  detail?: GroundDetail | null,
  opts: { softShadows?: boolean } = {},
): void {
  const biome = BIOME_PALETTES[map.mapId];

  // 1. Base world surface (ocean for Archipelago Islands, land for all others)
  ctx.fillStyle = map.baseTerrain === 'water' ? biome.waterDeep : biome.floorBg;
  ctx.fillRect(0, 0, WORLD_SIZE, WORLD_SIZE);

  // 2. Islands (sandy shore rim + green interior) on Archipelago
  if (map.baseTerrain === 'water') {
    for (const lz of map.landZones) {
      if (lz.shape === 'circle' && lz.r) {
        // Shallow water halo
        ctx.fillStyle = biome.waterShallow;
        ctx.globalAlpha = 0.28;
        ctx.beginPath();
        ctx.arc(lz.x, lz.y, lz.r + 22, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;

        // Sandy beach rim
        ctx.fillStyle = biome.shoreSand;
        ctx.beginPath();
        ctx.arc(lz.x, lz.y, lz.r + 6, 0, Math.PI * 2);
        ctx.fill();

        // Lush island turf
        ctx.fillStyle = biome.floorBg;
        ctx.beginPath();
        ctx.arc(lz.x, lz.y, lz.r - 16, 0, Math.PI * 2);
        ctx.fill();
      } else if (lz.w && lz.h) {
        ctx.fillStyle = biome.shoreSand;
        ctx.fillRect(lz.x - 6, lz.y - 6, lz.w + 12, lz.h + 12);
        ctx.fillStyle = biome.floorBg;
        ctx.fillRect(lz.x + 14, lz.y + 14, lz.w - 28, lz.h - 28);
      }
    }
  }

  // 3. Subtle 80px tactical grid
  const gl = Math.max(0, left);
  const gt = Math.max(0, top);
  const gr = Math.min(WORLD_SIZE, right);
  const gb = Math.min(WORLD_SIZE, bottom);
  const step = 80;
  const startX = Math.floor(gl / step) * step;
  const startY = Math.floor(gt / step) * step;

  ctx.strokeStyle = map.baseTerrain === 'water' ? 'rgba(255,255,255,0.06)' : biome.floorGrid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let gx = startX; gx <= gr; gx += step) {
    ctx.moveTo(gx, gt);
    ctx.lineTo(gx, gb);
  }
  for (let gy = startY; gy <= gb; gy += step) {
    ctx.moveTo(gl, gy);
    ctx.lineTo(gr, gy);
  }
  ctx.stroke();

  // 3b. Seeded ground detail: dirt paths, POI pads, decals (anything overlapping the bake rect)
  if (detail) drawGroundDetail(ctx, map, detail, biome.dust, left, top, right, bottom);

  // 4. Static water bands (sand bank / shallow / deep), culled
  for (const wz of map.waterZones) {
    if (!waterZoneVisible(wz, left, top, right, bottom)) continue;
    drawWaterZoneStatic(ctx, wz, biome.shoreSand, biome.waterShallow, biome.waterDeep);
  }

  // 5. Bridges drawn cleanly ABOVE water bodies
  for (const b of map.bridges) {
    ctx.fillStyle = PALETTE.shadow;
    ctx.fillRect(b.x + 6, b.y + 6, b.w, b.h);

    ctx.fillStyle = biome.bridgeDeck;
    ctx.fillRect(b.x, b.y, b.w, b.h);

    ctx.strokeStyle = biome.bridgePlank;
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (b.horizontal) {
      for (let px = b.x + 16; px < b.x + b.w - 8; px += 18) {
        ctx.moveTo(px, b.y + 10);
        ctx.lineTo(px, b.y + b.h - 10);
      }
    } else {
      for (let py = b.y + 16; py < b.y + b.h - 8; py += 18) {
        ctx.moveTo(b.x + 10, py);
        ctx.lineTo(b.x + b.w - 10, py);
      }
    }
    ctx.stroke();

    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 2;
    ctx.strokeRect(b.x, b.y, b.w, b.h);
  }

  // 6. Outer world boundary frame
  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = 4;
  ctx.strokeRect(0, 0, WORLD_SIZE, WORLD_SIZE);

  // 7. POI watermark labels
  ctx.font = '700 26px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = biome.poiLabel;
  for (const poi of map.pois) {
    if (poi.x < left - 200 || poi.x > right + 200 || poi.y < top - 80 || poi.y > bottom + 80) continue;
    ctx.fillText(poi.name.toUpperCase(), poi.x, poi.y);
  }

  // 8. Wall and rock shadows (under props and bodies); soft when ctx.filter is supported
  const soft = !!opts.softShadows && 'filter' in ctx;
  ctx.save();
  if (soft) ctx.filter = 'blur(4px)';
  ctx.fillStyle = PALETTE.shadow;
  for (const w of map.walls) {
    if (w.x + w.w < left || w.x > right || w.y + w.h < top || w.y > bottom) continue;
    ctx.fillRect(w.x + 6, w.y + 6, w.w, w.h);
  }
  for (const r of map.rocks) {
    if (r.x + r.r < left || r.x - r.r > right || r.y + r.r < top || r.y - r.r > bottom) continue;
    const poly = cachedRockPolygon(r, map.seed);
    ctx.beginPath();
    poly.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x + 5, p.y + 5) : ctx.lineTo(p.x + 5, p.y + 5)));
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

const rockPolyCache = new WeakMap<object, { seed: number; pts: { x: number; y: number }[] }>();
function cachedRockPolygon(r: MapData['rocks'][number], seed: number): { x: number; y: number }[] {
  const hit = rockPolyCache.get(r);
  if (hit && hit.seed === seed) return hit.pts;
  const pts = rockPolygon(r, seed);
  rockPolyCache.set(r, { seed, pts });
  return pts;
}

function drawDecal(ctx: Ctx2D, d: GroundDecal): void {
  ctx.save();
  ctx.translate(d.x, d.y);
  ctx.rotate(d.rot);
  const s = d.size;
  switch (d.kind) {
    case 'grass':
      ctx.strokeStyle = `rgba(${40 + d.tint * 40 | 0}, ${110 + d.tint * 60 | 0}, 60, 0.45)`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (const dx of [-0.4, 0, 0.4]) {
        ctx.moveTo(dx * s, s * 0.4);
        ctx.lineTo(dx * s * 1.6, -s * 0.5);
      }
      ctx.stroke();
      break;
    case 'flower':
      ctx.fillStyle = d.tint < 0.5 ? 'rgba(250, 204, 21, 0.7)' : 'rgba(244, 244, 245, 0.7)';
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * s * 0.3, Math.sin(a) * s * 0.3, s * 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(180, 83, 9, 0.8)';
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.14, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'crack':
      ctx.strokeStyle = 'rgba(68, 40, 12, 0.3)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-s, 0);
      ctx.lineTo(-s * 0.3, s * 0.25);
      ctx.lineTo(s * 0.2, -s * 0.2);
      ctx.lineTo(s, s * 0.1);
      ctx.stroke();
      break;
    case 'pebble':
      ctx.fillStyle = `rgba(${110 + d.tint * 50 | 0}, ${108 + d.tint * 40 | 0}, 100, 0.5)`;
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 0.4, s * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'ripple':
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.9, 0.2, Math.PI - 0.2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, s * 0.35, s * 0.5, 0.3, Math.PI - 0.3);
      ctx.stroke();
      break;
    case 'leaf':
      ctx.fillStyle = d.tint < 0.5 ? 'rgba(132, 160, 48, 0.55)' : 'rgba(180, 120, 40, 0.55)';
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 0.5, s * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
  }
  ctx.restore();
}

function drawGroundDetail(
  ctx: Ctx2D,
  map: MapData,
  detail: GroundDetail,
  dust: string,
  left: number,
  top: number,
  right: number,
  bottom: number,
): void {
  // Paths: round caps, culled by padded segment bbox so strokes cross chunk seams.
  // On ocean maps, paths and pads are clipped to the islands.
  ctx.save();
  if (map.baseTerrain === 'water') {
    ctx.beginPath();
    for (const lz of map.landZones) {
      if (lz.shape === 'circle' && lz.r) {
        ctx.moveTo(lz.x + lz.r, lz.y);
        ctx.arc(lz.x, lz.y, lz.r, 0, Math.PI * 2);
      } else if (lz.w && lz.h) {
        ctx.rect(lz.x, lz.y, lz.w, lz.h);
      }
    }
    ctx.clip();
  }
  ctx.strokeStyle = dust;
  ctx.globalAlpha = 0.55;
  ctx.lineCap = 'round';
  for (const p of detail.paths) {
    const h = p.width / 2;
    if (Math.max(p.x1, p.x2) + h < left || Math.min(p.x1, p.x2) - h > right) continue;
    if (Math.max(p.y1, p.y2) + h < top || Math.min(p.y1, p.y2) - h > bottom) continue;
    ctx.lineWidth = p.width;
    ctx.beginPath();
    ctx.moveTo(p.x1, p.y1);
    ctx.lineTo(p.x2, p.y2);
    ctx.stroke();
  }

  // POI pads: concrete with dashed painted lines.
  for (const p of detail.pads) {
    if (p.x + p.w < left || p.x > right || p.y + p.h < top || p.y > bottom) continue;
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#6b7280';
    ctx.fillRect(p.x, p.y, p.w, p.h);
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2;
    ctx.setLineDash([14, 10]);
    ctx.strokeRect(p.x + 8, p.y + 8, p.w - 16, p.h - 16);
    ctx.restore();
  }
  ctx.restore();

  for (const d of detail.decals) {
    const e = d.size * 1.2;
    if (d.x + e < left || d.x - e > right || d.y + e < top || d.y - e > bottom) continue;
    drawDecal(ctx, d);
  }
}

/** Per-frame animated water details: pond ripple rings and river current dashes. */
export function renderWaterAnimation(
  ctx: CanvasRenderingContext2D,
  map: MapData,
  left: number,
  top: number,
  right: number,
  bottom: number,
  timeSec: number,
  causticTile: CanvasImageSource | null = null,
): void {
  const pattern = causticTile ? ctx.createPattern(causticTile, 'repeat') : null;
  ctx.save();
  if (map.bridges.length > 0) {
    // Keep animation off bridge decks: even-odd clip of (big rect + bridge rects).
    const pad = 4096;
    ctx.beginPath();
    ctx.rect(left - pad, top - pad, right - left + pad * 2, bottom - top + pad * 2);
    for (const b of map.bridges) ctx.rect(b.x, b.y, b.w, b.h);
    ctx.clip('evenodd');
  }
  for (const wz of map.waterZones) {
    if (!waterZoneVisible(wz, left, top, right, bottom)) continue;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (pattern) drawCausticShimmer(ctx, wz, pattern, timeSec);
    drawFoam(ctx, wz, timeSec);
    if (wz.shape === 'circle') {
      const pulse = (timeSec * 0.4) % 1;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(wz.x, wz.y, wz.r * (0.3 + pulse * 0.45), 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.setLineDash([28, 36]);
      ctx.lineDashOffset = -timeSec * 36;
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.24)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(wz.x, wz.y);
      ctx.lineTo(wz.x2 ?? wz.x, wz.y2 ?? wz.y);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
}

/** Clip to the deep-water shape and fill with the scrolling caustic pattern. */
function drawCausticShimmer(
  ctx: CanvasRenderingContext2D,
  wz: MapData['waterZones'][number],
  pattern: CanvasPattern,
  timeSec: number,
): void {
  ctx.save();
  ctx.beginPath();
  if (wz.shape === 'circle') {
    ctx.arc(wz.x, wz.y, Math.max(8, wz.r - 12), 0, Math.PI * 2);
  } else {
    const x2 = wz.x2 ?? wz.x;
    const y2 = wz.y2 ?? wz.y;
    const hw = Math.max(16, wz.r * 2 - 22) / 2;
    const len = Math.hypot(x2 - wz.x, y2 - wz.y) || 1;
    const nx = (-(y2 - wz.y) / len) * hw;
    const ny = ((x2 - wz.x) / len) * hw;
    // Winding matches arc() so the capsule union clips as one shape.
    ctx.moveTo(wz.x - nx, wz.y - ny);
    ctx.lineTo(x2 - nx, y2 - ny);
    ctx.lineTo(x2 + nx, y2 + ny);
    ctx.lineTo(wz.x + nx, wz.y + ny);
    ctx.closePath();
    ctx.moveTo(wz.x + hw, wz.y);
    ctx.arc(wz.x, wz.y, hw, 0, Math.PI * 2);
    ctx.moveTo(x2 + hw, y2);
    ctx.arc(x2, y2, hw, 0, Math.PI * 2);
  }
  ctx.clip();
  const [x0, y0, x1, y1] = waterZoneBounds(wz);
  const ox = timeSec * 8;
  const oy = timeSec * 5;
  ctx.translate(ox, oy);
  ctx.fillStyle = pattern;
  ctx.fillRect(x0 - ox, y0 - oy, x1 - x0, y1 - y0);
  ctx.restore();
}

/** Animated dashed white foam line along the shallow edge. */
function drawFoam(ctx: CanvasRenderingContext2D, wz: MapData['waterZones'][number], timeSec: number): void {
  ctx.save();
  ctx.globalAlpha = 0.35;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 8]);
  ctx.lineDashOffset = -timeSec * 6;
  ctx.beginPath();
  if (wz.shape === 'circle') {
    ctx.arc(wz.x, wz.y, wz.r + 4, 0, Math.PI * 2);
  } else {
    const x2 = wz.x2 ?? wz.x;
    const y2 = wz.y2 ?? wz.y;
    const len = Math.hypot(x2 - wz.x, y2 - wz.y) || 1;
    const off = wz.r + 4;
    const nx = (-(y2 - wz.y) / len) * off;
    const ny = ((x2 - wz.x) / len) * off;
    ctx.moveTo(wz.x + nx, wz.y + ny);
    ctx.lineTo(x2 + nx, y2 + ny);
    ctx.moveTo(wz.x - nx, wz.y - ny);
    ctx.lineTo(x2 - nx, y2 - ny);
  }
  ctx.stroke();
  ctx.restore();
}

function drawWaterZoneStatic(
  ctx: Ctx2D,
  wz: MapData['waterZones'][number],
  shoreSand: string,
  waterShallow: string,
  waterDeep: string,
): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (wz.shape === 'circle') {
    ctx.fillStyle = shoreSand;
    ctx.beginPath();
    ctx.arc(wz.x, wz.y, wz.r + 14, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = waterShallow;
    ctx.beginPath();
    ctx.arc(wz.x, wz.y, wz.r + 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = waterDeep;
    ctx.beginPath();
    ctx.arc(wz.x, wz.y, Math.max(8, wz.r - 12), 0, Math.PI * 2);
    ctx.fill();
  } else {
    const x2 = wz.x2 ?? wz.x;
    const y2 = wz.y2 ?? wz.y;
    const bands: [string, number][] = [
      [shoreSand, wz.r * 2 + 26],
      [waterShallow, wz.r * 2 + 8],
      [waterDeep, Math.max(16, wz.r * 2 - 22)],
    ];
    for (const [color, width] of bands) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(wz.x, wz.y);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function renderWallsAndRocks(
  ctx: CanvasRenderingContext2D,
  map: MapData,
  left: number,
  top: number,
  right: number,
  bottom: number,
): void {
  const biome = BIOME_PALETTES[map.mapId];

  // Wall bodies
  for (const w of map.walls) {
    if (w.x + w.w < left || w.x > right || w.y + w.h < top || w.y > bottom) continue;
    ctx.fillStyle =
      w.color ?? (w.kind === 'bunker' ? biome.bunkerFill : biome.wallFill);
    ctx.fillRect(w.x, w.y, w.w, w.h);
    // South side face (fill darkened ~35% toward black) and a light top edge give height.
    const face = Math.min(6, w.h / 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.fillRect(w.x, w.y + w.h - face, w.w, face);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.fillRect(w.x, w.y, w.w, Math.min(2, w.h / 2));
    ctx.strokeStyle = PALETTE.wallBorder;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(w.x, w.y, w.w, w.h);

    if (w.kind === 'container') {
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let rx = w.x + 14; rx < w.x + w.w - 8; rx += 16) {
        ctx.moveTo(rx, w.y + 4);
        ctx.lineTo(rx, w.y + w.h - 4);
      }
      ctx.stroke();
    }
  }

  // Rocks
  for (const r of map.rocks) {
    if (r.x + r.r < left || r.x - r.r > right || r.y + r.r < top || r.y - r.r > bottom) continue;
    const poly = cachedRockPolygon(r, map.seed);
    ctx.fillStyle = biome.rockFill;
    ctx.beginPath();
    poly.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = PALETTE.rockBorder;
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Light facet: same polygon scaled to 0.68 and offset -0.14r.
    ctx.fillStyle = biome.rockLight;
    ctx.beginPath();
    poly.forEach((p, i) => {
      const x = r.x + (p.x - r.x) * 0.68 - r.r * 0.14;
      const y = r.y + (p.y - r.y) * 0.68 - r.r * 0.14;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.beginPath();
    ctx.arc(r.x - r.r * 0.25, r.y - r.r * 0.25, r.r * 0.34, 0, Math.PI * 2);
    ctx.fill();
  }
}

const RUSTLE_SPEED = 40;

/** 1 when any alive player inside the bush is moving faster than RUSTLE_SPEED, else 0. */
export function bushRustle(
  bush: BushCircle,
  players: SnapshotPlayer[],
  anims: (id: string) => AnimState | undefined,
): number {
  for (const p of players) {
    if (!p.alive || Math.hypot(p.x - bush.x, p.y - bush.y) > bush.r) continue;
    const a = anims(p.id);
    if (a && a.speed > RUSTLE_SPEED) return 1;
  }
  return 0;
}

export function renderStealthBushes(
  ctx: CanvasRenderingContext2D,
  map: MapData,
  viewer: SnapshotPlayer | undefined,
  players: SnapshotPlayer[],
  left: number,
  top: number,
  right: number,
  bottom: number,
  timeSec = 0,
  anims: (id: string) => AnimState | undefined = () => undefined,
  onRustle?: (bush: BushCircle) => void,
): void {
  const biome = BIOME_PALETTES[map.mapId];

  for (const b of map.bushes) {
    if (b.x + b.r < left || b.x - b.r > right || b.y + b.r < top || b.y - b.r > bottom) continue;

    let alpha = 0.94;
    if (viewer && viewer.alive && !viewer.inPlane) {
      const d = Math.hypot(viewer.x - b.x, viewer.y - b.y);
      if (d < b.r + BUSH_REVEAL_RADIUS * 0.65) {
        alpha = 0.35;
      }
    }
    for (const p of players) {
      if (p.alive && p.bushRevealTimer > 0 && Math.hypot(p.x - b.x, p.y - b.y) < b.r) {
        alpha = 0.45;
        break;
      }
    }

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = biome.bushFill;
    ctx.strokeStyle = biome.bushBorder;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const rustle = bushRustle(b, players, anims);
    if (rustle > 0) onRustle?.(b);
    ctx.fillStyle = biome.bushInner;
    const leaves = [
      [-0.24, -0.22, 0.56],
      [0.24, -0.18, 0.45],
      [0.08, 0.24, 0.48],
    ];
    for (let i = 0; i < leaves.length; i++) {
      const [lx, ly, lr] = leaves[i];
      const amp = 1.5 * (rustle > 0 ? 3 : 1);
      const off = rustle > 0 ? amp * Math.sin(timeSec * Math.PI * 2 * 9 + i) : amp * Math.sin(timeSec * 1.3 + b.x * 0.01 + i);
      ctx.beginPath();
      ctx.arc(b.x + b.r * lx + off, b.y + b.r * ly, b.r * lr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

/** Per-canopy fade state: alpha eases to 0.25 while the focus player is under it. */
export function renderCanopies(
  ctx: CanvasRenderingContext2D,
  canopies: Canopy[],
  focus: SnapshotPlayer | undefined,
  left: number,
  top: number,
  right: number,
  bottom: number,
  timeSec: number,
  fade: Float32Array,
  dt: number,
): void {
  const k = dt > 0 ? Math.min(1, dt / 0.2) : 0;
  for (let i = 0; i < canopies.length; i++) {
    const c = canopies[i];
    const under = !!focus && focus.alive && Math.hypot(focus.x - c.x, focus.y - c.y) < c.r;
    fade[i] += ((under ? 1 : 0) - fade[i]) * k;
    if (c.x + c.r < left || c.x - c.r > right || c.y + c.r < top || c.y - c.r > bottom) continue;
    const sway = Math.sin(timeSec * 0.8 + c.x * 0.01) * 1.2;
    ctx.save();
    ctx.globalAlpha = 0.85 - 0.6 * fade[i];
    const blobs: [number, number, number, string][] = [
      [0, 0, 1, '#1f5a32'],
      [-0.3, -0.25, 0.62, '#2a6e3d'],
      [0.32, -0.12, 0.55, '#2a6e3d'],
      [0.05, 0.32, 0.58, '#25633a'],
    ];
    for (const [bx, by, br, col] of blobs) {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(c.x + c.r * bx * 0.6 + sway, c.y + c.r * by * 0.6, c.r * br * (bx === 0 && by === 0 ? 0.8 : 0.6), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

export function renderVisionOverlay(
  ctx: CanvasRenderingContext2D,
  viewer: SnapshotPlayer | undefined,
  visionRadius: number,
): void {
  if (!viewer || !viewer.alive || viewer.inPlane || viewer.isParachuting) return;

  ctx.save();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.42)';
  ctx.beginPath();
  ctx.rect(-2000, -2000, WORLD_SIZE + 4000, WORLD_SIZE + 4000);
  ctx.arc(viewer.x, viewer.y, Math.max(20, visionRadius), 0, Math.PI * 2, true);
  ctx.fill('evenodd');

  ctx.setLineDash([8, 6]);
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.28)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(viewer.x, viewer.y, Math.max(20, visionRadius), 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

export function renderStormOverlay(
  ctx: CanvasRenderingContext2D,
  snap: WorldSnapshot,
  timeSec = 0,
): void {
  const { activeX, activeY, activeR } = snap.storm;
  ctx.save();
  const pts = activeR > 0 ? stormEdgePoints(activeX, activeY, activeR, timeSec, stormSegmentsFor(activeR)) : [];
  const tracePoly = (): void => {
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
  };
  ctx.beginPath();
  ctx.rect(-2000, -2000, WORLD_SIZE + 4000, WORLD_SIZE + 4000);
  if (pts.length > 0) {
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
  }
  ctx.fillStyle = PALETTE.stormTint;
  ctx.fill('evenodd');
  ctx.fillStyle = 'rgba(124, 58, 237, 0.20)';
  ctx.fill('evenodd');

  if (pts.length > 0) {
    const pulse = snap.storm.subState === 'SHRINK' ? 0.7 + 0.3 * Math.sin(6 * timeSec) : 1;
    ctx.strokeStyle = PALETTE.stormEdge;
    ctx.lineJoin = 'round';
    // Inner glow (wide/soft to crisp) then the edge line.
    const strokes: [number, number][] = [[14, 0.12], [8, 0.25], [3, 1]];
    for (const [w, a] of strokes) {
      ctx.globalAlpha = a * pulse;
      ctx.lineWidth = w;
      tracePoly();
      ctx.stroke();
    }
  }
  ctx.restore();
}
