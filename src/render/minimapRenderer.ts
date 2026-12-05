import { WORLD_SIZE } from '../sim/constants';
import type { MapData, StormState } from '../sim/types';
import type { SnapshotPlayer, WorldSnapshot } from '../net/transport';
import { BIOME_PALETTES } from './palette';
import type { CanvasFactory } from './spriteCache';

const ZONE_PING_SEC = 1.2;
const ZONE_EPS = 1;

type NextZone = { nextX: number; nextY: number; nextR: number };

/** True when the storm's announced next circle differs from the previously seen one. */
export function zoneChanged(prev: NextZone | null, cur: StormState): boolean {
  if (!prev) return false;
  return (
    Math.abs(prev.nextR - cur.nextR) > ZONE_EPS ||
    Math.abs(prev.nextX - cur.nextX) > ZONE_EPS ||
    Math.abs(prev.nextY - cur.nextY) > ZONE_EPS
  );
}

/** Returns 108px on compact mobile viewports and 164px on desktop. */
export function computeMinimapSize(viewW: number, viewH: number): number {
  return viewW <= 900 || viewH <= 540 ? 108 : 164;
}

export class MinimapRenderer {
  private prevZone: NextZone | null = null;
  private pingStart = -Infinity;
  private cachedStatic: HTMLCanvasElement | OffscreenCanvas | null = null;
  private cachedKey = '';

  render(
    ctx: CanvasRenderingContext2D,
    map: MapData,
    snap: WorldSnapshot,
    viewer: SnapshotPlayer | undefined,
  ): void {
    const viewW = ctx.canvas?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280);
    const viewH = ctx.canvas?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720);
    const s = computeMinimapSize(viewW, viewH);
    const pad = s <= 120 ? 10 : 16;
    const cacheKey = `${map.seed}_${map.mapId}_${s}`;
    if (this.cachedKey !== cacheKey || !this.cachedStatic) {
      this.bakeStaticTerrain(map, s);
      this.prevZone = null;
      this.pingStart = -Infinity;
    }
    if (zoneChanged(this.prevZone, snap.storm)) this.pingStart = snap.elapsed;
    this.prevZone = { nextX: snap.storm.nextX, nextY: snap.storm.nextY, nextR: snap.storm.nextR };

    const scale = s / WORLD_SIZE;

    ctx.save();
    ctx.translate(pad, pad);

    // Clip rounded minimap frame
    ctx.beginPath();
    ctx.roundRect(0, 0, s, s, 8);
    ctx.clip();

    if (this.cachedStatic) {
      ctx.drawImage(this.cachedStatic, 0, 0);
    }

    // Active storm ring (red)
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(snap.storm.activeX * scale, snap.storm.activeY * scale, Math.max(1, snap.storm.activeR * scale), 0, Math.PI * 2);
    ctx.stroke();

    // Next safe zone preview (white dashed)
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(snap.storm.nextX * scale, snap.storm.nextY * scale, Math.max(1, snap.storm.nextR * scale), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Zone-change ping: 2 expanding white rings around the new safe zone
    const pingT = (snap.elapsed - this.pingStart) / ZONE_PING_SEC;
    if (pingT >= 0 && pingT < 1) {
      ctx.save();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      const baseR = Math.max(1, snap.storm.nextR * scale);
      for (const offset of [0, 0.5]) {
        const k = (pingT + offset) % 1;
        ctx.globalAlpha = (1 - k) * (1 - pingT * 0.5);
        ctx.beginPath();
        ctx.arc(snap.storm.nextX * scale, snap.storm.nextY * scale, baseR + k * 18, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Flight path line & plane dot
    if (snap.phase === 'FLIGHT_DROP') {
      const fp = map.flightPath;
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.65)';
      ctx.lineWidth = 1.5;
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(fp.startX * scale, fp.startY * scale);
      ctx.lineTo(fp.endX * scale, fp.endY * scale);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(snap.planeX * scale, snap.planeY * scale, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Guide line from viewer to safe zone if outside next circle
    if (viewer && viewer.alive && !viewer.inPlane) {
      const vx = viewer.x * scale;
      const vy = viewer.y * scale;
      const distNext = Math.hypot(viewer.x - snap.storm.nextX, viewer.y - snap.storm.nextY);
      if (distNext > snap.storm.nextR) {
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = 'rgba(255,255,255,0.5)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(vx, vy);
        ctx.lineTo(snap.storm.nextX * scale, snap.storm.nextY * scale);
        ctx.stroke();
        ctx.restore();
      }

      // Facing wedge (60°) along aim, then the viewer dot in its colour
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = viewer.color;
      ctx.beginPath();
      ctx.moveTo(vx, vy);
      ctx.arc(vx, vy, 10, viewer.aimAngle - Math.PI / 6, viewer.aimAngle + Math.PI / 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = viewer.color;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(vx, vy, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();

    // Border outline
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(pad, pad, s, s, 8);
    ctx.stroke();
    ctx.restore();
  }

  private bakeStaticTerrain(map: MapData, size: number): void {
    this.cachedStatic = bakeMapThumbnail(map, size);
    this.cachedKey = `${map.seed}_${map.mapId}_${size}`;
  }
}

/** Bakes the static map overview (terrain, water, bridges, bushes, walls, POI names) into a size×size canvas. */
export function bakeMapThumbnail(
  map: MapData,
  size: number,
  factory: CanvasFactory = domCanvasFactory,
): HTMLCanvasElement | OffscreenCanvas {
  const c = factory(size, size);
  const g = c.getContext('2d') as CanvasRenderingContext2D | null;
  if (!g) return c;
  const scale = size / WORLD_SIZE;
  const biome = BIOME_PALETTES[map.mapId];

  // Base land or ocean
  g.fillStyle = map.baseTerrain === 'water' ? biome.waterDeep : biome.floorBg;
  g.fillRect(0, 0, size, size);

  if (map.baseTerrain === 'water') {
    g.fillStyle = biome.floorBg;
    for (const lz of map.landZones) {
      if (lz.shape === 'circle' && lz.r) {
        g.beginPath();
        g.arc(lz.x * scale, lz.y * scale, lz.r * scale, 0, Math.PI * 2);
        g.fill();
      } else if (lz.w && lz.h) {
        g.fillRect(lz.x * scale, lz.y * scale, lz.w * scale, lz.h * scale);
      }
    }
  }

  // Water bodies
  g.lineCap = 'round';
  for (const wz of map.waterZones) {
    if (wz.shape === 'circle') {
      g.fillStyle = biome.waterDeep;
      g.beginPath();
      g.arc(wz.x * scale, wz.y * scale, wz.r * scale, 0, Math.PI * 2);
      g.fill();
    } else {
      g.strokeStyle = biome.waterDeep;
      g.lineWidth = Math.max(2, wz.r * 2 * scale);
      g.beginPath();
      g.moveTo(wz.x * scale, wz.y * scale);
      g.lineTo((wz.x2 ?? wz.x) * scale, (wz.y2 ?? wz.y) * scale);
      g.stroke();
    }
  }

  // Bridges
  g.fillStyle = '#d97706';
  for (const b of map.bridges) {
    g.fillRect(b.x * scale, b.y * scale, Math.max(2, b.w * scale), Math.max(2, b.h * scale));
  }

  g.fillStyle = biome.bushFill;
  for (const b of map.bushes) {
    g.beginPath();
    g.arc(b.x * scale, b.y * scale, Math.max(1.3, b.r * scale), 0, Math.PI * 2);
    g.fill();
  }

  g.fillStyle = '#e2e8f0';
  for (const w of map.walls) {
    g.fillRect(w.x * scale, w.y * scale, Math.max(1.2, w.w * scale), Math.max(1.2, w.h * scale));
  }

  g.fillStyle = 'rgba(255, 255, 255, 0.72)';
  g.font = '700 8px system-ui, sans-serif';
  g.textAlign = 'center';
  for (const poi of map.pois) {
    g.fillText(poi.name.split(' ')[0], poi.x * scale, poi.y * scale);
  }

  return c;
}

function domCanvasFactory(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}
