import { BUSH_REVEAL_RADIUS, WORLD_SIZE } from '../sim/constants';
import type { MapData } from '../sim/types';
import type { SnapshotPlayer, WorldSnapshot } from '../net/transport';
import { BIOME_PALETTES, PALETTE } from './palette';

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

  // 8. Wall and rock shadows (under props and bodies)
  ctx.fillStyle = PALETTE.shadow;
  for (const w of map.walls) {
    if (w.x + w.w < left || w.x > right || w.y + w.h < top || w.y > bottom) continue;
    ctx.fillRect(w.x + 6, w.y + 6, w.w, w.h);
  }
  for (const r of map.rocks) {
    if (r.x + r.r < left || r.x - r.r > right || r.y + r.r < top || r.y - r.r > bottom) continue;
    ctx.beginPath();
    ctx.arc(r.x + 5, r.y + 5, r.r, 0, Math.PI * 2);
    ctx.fill();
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
): void {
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
    ctx.fillStyle = biome.rockFill;
    ctx.beginPath();
    ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PALETTE.rockBorder;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = biome.rockLight;
    ctx.beginPath();
    ctx.arc(r.x - r.r * 0.14, r.y - r.r * 0.14, r.r * 0.68, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.beginPath();
    ctx.arc(r.x - r.r * 0.25, r.y - r.r * 0.25, r.r * 0.34, 0, Math.PI * 2);
    ctx.fill();
  }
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

    ctx.fillStyle = biome.bushInner;
    for (const [lx, ly, lr] of [
      [-0.24, -0.22, 0.56],
      [0.24, -0.18, 0.45],
      [0.08, 0.24, 0.48],
    ]) {
      ctx.beginPath();
      ctx.arc(b.x + b.r * lx, b.y + b.r * ly, b.r * lr, 0, Math.PI * 2);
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
): void {
  const { activeX, activeY, activeR } = snap.storm;
  ctx.save();
  ctx.fillStyle = PALETTE.stormTint;
  ctx.beginPath();
  ctx.rect(-2000, -2000, WORLD_SIZE + 4000, WORLD_SIZE + 4000);
  if (activeR > 0) {
    ctx.arc(activeX, activeY, activeR, 0, Math.PI * 2, true);
  }
  ctx.fill('evenodd');

  if (activeR > 0) {
    ctx.strokeStyle = PALETTE.stormEdge;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(activeX, activeY, activeR, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}
