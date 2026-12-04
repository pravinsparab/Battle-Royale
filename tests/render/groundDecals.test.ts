import { describe, expect, it } from 'vitest';
import { generateGroundDetail, rockPolygon } from '../../src/render/groundDecals';
import { bushRustle, drawStaticWorld } from '../../src/render/worldRenderer';
import type { MapId } from '../../src/sim/constants';
import { SimulationEngine } from '../../src/sim/engine';
import { generateWorld } from '../../src/sim/mapGen';
import { isPointInWater } from '../../src/sim/water';

const MAPS: MapId[] = ['river', 'desert', 'plantation', 'islands'];

describe('generateGroundDetail', () => {
  it('is deterministic', () => {
    for (const id of MAPS) {
      const { map } = generateWorld(7, id);
      expect(generateGroundDetail(map)).toEqual(generateGroundDetail(map));
    }
  });

  it('differs between seeds', () => {
    const a = generateGroundDetail(generateWorld(1, 'river').map);
    const b = generateGroundDetail(generateWorld(2, 'river').map);
    expect(a.decals).not.toEqual(b.decals);
  });

  it('uses only biome kinds', () => {
    const d = generateGroundDetail(generateWorld(5, 'desert').map);
    expect(d.decals.length).toBeGreaterThan(800);
    for (const x of d.decals) expect(['crack', 'pebble', 'ripple']).toContain(x.kind);
    const r = generateGroundDetail(generateWorld(5, 'river').map);
    for (const x of r.decals) expect(['grass', 'flower', 'pebble']).toContain(x.kind);
  });

  it('keeps decal and canopy centres out of water and canopies away from POIs', () => {
    for (const id of MAPS) {
      const { map } = generateWorld(11, id);
      const d = generateGroundDetail(map);
      for (const x of d.decals) expect(isPointInWater(x.x, x.y, map)).toBe(false);
      for (const c of d.canopies) {
        expect(isPointInWater(c.x, c.y, map)).toBe(false);
        for (const p of map.pois) expect(Math.hypot(p.x - c.x, p.y - c.y)).toBeGreaterThanOrEqual(60);
        for (const w of map.walls) {
          const nx = Math.max(w.x, Math.min(c.x, w.x + w.w));
          const ny = Math.max(w.y, Math.min(c.y, w.y + w.h));
          expect(Math.hypot(c.x - nx, c.y - ny)).toBeGreaterThanOrEqual(c.r);
        }
      }
    }
  });

  it('desert has 0 canopies, others have some', () => {
    expect(generateGroundDetail(generateWorld(3, 'desert').map).canopies).toHaveLength(0);
    expect(generateGroundDetail(generateWorld(3, 'plantation').map).canopies.length).toBeGreaterThan(0);
  });

  it('paths connect all POIs; one pad per POI', () => {
    for (const id of MAPS) {
      const { map } = generateWorld(9, id);
      const d = generateGroundDetail(map);
      expect(d.paths).toHaveLength(map.pois.length - 1);
      expect(d.pads).toHaveLength(map.pois.length);
      for (const p of d.pads) {
        expect(p.w).toBeGreaterThanOrEqual(160);
        expect(p.h).toBeGreaterThanOrEqual(160);
      }
      const parent = map.pois.map((_, i) => i);
      const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
      const idx = (x: number, y: number) => map.pois.findIndex((p) => p.x === x && p.y === y);
      for (const p of d.paths) parent[find(idx(p.x1, p.y1))] = find(idx(p.x2, p.y2));
      expect(new Set(map.pois.map((_, i) => find(i))).size).toBe(1);
    }
  });

  it('does not change sim output', () => {
    const run = (gen: boolean): string => {
      const engine = new SimulationEngine(42, [{ id: 'h1', name: 'Hero', color: '#3b82f6' }]);
      if (gen) generateGroundDetail(engine.world.map);
      for (let i = 0; i < 100; i++) engine.step(new Map(), 1 / 20);
      return JSON.stringify(engine.world);
    };
    expect(run(true)).toBe(run(false));
  });
});

describe('rockPolygon', () => {
  it('is deterministic and within radius bounds', () => {
    const rock = { id: 'r1', x: 400, y: 500, r: 40 };
    const a = rockPolygon(rock, 77);
    expect(a).toEqual(rockPolygon(rock, 77));
    expect(a.length).toBeGreaterThanOrEqual(7);
    expect(a.length).toBeLessThanOrEqual(9);
    for (const p of a) {
      const d = Math.hypot(p.x - rock.x, p.y - rock.y);
      expect(d).toBeGreaterThanOrEqual(rock.r * 0.85 - 1e-9);
      expect(d).toBeLessThanOrEqual(rock.r * 1.05 + 1e-9);
    }
  });
});

describe('drawStaticWorld fixes', () => {
  function recorder() {
    const calls: string[] = [];
    const filters: unknown[] = [];
    const target: Record<string, unknown> = {};
    const ctx = new Proxy(target, {
      get(t, k: string) {
        if (k in t) return t[k];
        return (...a: unknown[]) => {
          calls.push(k === 'stroke' ? `stroke@${String((ctx as never as { lineWidth: number }).lineWidth)}` : k);
          void a;
        };
      },
      set(t, k: string, v) {
        if (k === 'filter') filters.push(v);
        t[k] = v;
        return true;
      },
      has: () => true,
    }) as unknown as CanvasRenderingContext2D;
    return { ctx, calls, filters };
  }

  it('only blurs shadows when softShadows is requested', () => {
    const { map } = generateWorld(4, 'river');
    const off = recorder();
    drawStaticWorld(off.ctx, map, 0, 0, 512, 512, null, { softShadows: false });
    expect(off.filters.some((f) => String(f).includes('blur'))).toBe(false);
    const on = recorder();
    drawStaticWorld(on.ctx, map, 0, 0, 2000, 2000, null, { softShadows: true });
    expect(on.filters.some((f) => String(f).includes('blur'))).toBe(true);
  });

  it('clips paths to land zones on ocean maps before stroking them', () => {
    const { map } = generateWorld(4, 'islands');
    expect(map.baseTerrain).toBe('water');
    const detail = generateGroundDetail(map);
    const rec = recorder();
    drawStaticWorld(rec.ctx, map, 0, 0, 100000, 100000, detail);
    const clip = rec.calls.indexOf('clip');
    const pathStroke = rec.calls.indexOf('stroke@34');
    expect(clip).toBeGreaterThan(-1);
    expect(pathStroke).toBeGreaterThan(clip);
  });
});

describe('bushRustle', () => {
  const bush = { id: 'b', x: 100, y: 100, r: 40 };
  const player = (id: string, x: number, y: number, alive = true) => ({ id, x, y, alive }) as never;
  const anims = (speed: number) => () => ({ speed }) as never;

  it('is 1 for a moving player inside, 0 for stationary or outside', () => {
    expect(bushRustle(bush, [player('a', 110, 100)], anims(120))).toBe(1);
    expect(bushRustle(bush, [player('a', 110, 100)], anims(0))).toBe(0);
    expect(bushRustle(bush, [player('a', 300, 100)], anims(120))).toBe(0);
    expect(bushRustle(bush, [player('a', 110, 100, false)], anims(120))).toBe(0);
    expect(bushRustle(bush, [player('a', 110, 100)], () => undefined)).toBe(0);
  });
});
