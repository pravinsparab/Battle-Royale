import { describe, expect, it } from 'vitest';
import { GameRenderer, lowHpVignetteAlpha } from '../../src/render/gameRenderer';
import type { CanvasFactory } from '../../src/render/spriteCache';
import type { MapData } from '../../src/sim/types';

function stubCtx(): CanvasRenderingContext2D {
  return new Proxy({} as Record<string, unknown>, {
    get: () => () => {},
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
}

const fakeFactory: CanvasFactory = () =>
  ({ width: 0, height: 0, getContext: () => stubCtx() }) as unknown as HTMLCanvasElement;

function makeMap(seed: number, mapId: string): MapData {
  return { seed, mapId, flightPath: { planeX: 100, planeY: 200 } } as unknown as MapData;
}

function makeRenderer(): GameRenderer {
  return new GameRenderer(stubCtx(), { quality: 'high', autoQuality: false, showDamageNumbers: true }, fakeFactory);
}

describe('GameRenderer', () => {
  it('resetForMatch clears particles and rings, and changes matchKey', () => {
    const r = makeRenderer();
    r.resetForMatch(makeMap(11, 'river'));
    expect(r.matchKey).toBe('11_river');

    r.effects.particles.spawn({ x: 0, y: 0, vx: 0, vy: 0, size: 4, color: '#fff', life: 1 });
    r.animator.update([{ id: 'p1', x: 0, y: 0, aimAngle: 0, hp: 100, armor: 0, healTimer: 0, isParachuting: false, inventory: { throwableCount: 0 } } as never], 0.016, 1);
    expect(r.animator.get('p1')).toBeDefined();
    r.effects.ingestEvents([{ type: 'EXPLOSION', x: 10, y: 10, radius: 80 }], 'me');
    expect(r.effects.particles.count).toBeGreaterThan(0);
    expect(r.effects.rings.length).toBeGreaterThan(0);

    r.decals.add('tombstone', 0, 0, '#f00');
    expect(r.decals.count).toBe(1);

    r.resetForMatch(makeMap(42, 'desert'));
    expect(r.decals.count).toBe(0);
    expect(r.effects.particles.count).toBe(0);
    expect(r.effects.rings.length).toBe(0);
    expect(r.animator.get('p1')).toBeUndefined();
    expect(r.matchKey).toBe('42_desert');
  });

  it('layer order matches the pipeline spec', () => {
    expect(makeRenderer().layerIds()).toEqual([
      'world-static',
      'water-anim',
      'decals',
      'loot-props',
      'walls-rocks',
      'players-combat',
      'effects',
      'bushes',
      'canopies',
      'vision',
      'storm',
      'ambient',
      'post-fx',
      'screen-overlays',
      'minimap',
      'debug',
    ]);
  });

  it('setSettings resizes particle capacity to the quality preset', () => {
    const r = makeRenderer();
    expect(r.effects.particles.capacity).toBe(2000);
    r.setSettings({ quality: 'low', autoQuality: false, showDamageNumbers: true });
    expect(r.effects.particles.capacity).toBe(300);
  });

  it('screenToWorld offsets by camera minus half the view', () => {
    const r = makeRenderer();
    r.camera.snapTo(1000, 800);
    const w = r.screenToWorld(10, 20);
    expect(w.x).toBe(1000 - r.viewW / 2 + 10);
    expect(w.y).toBe(800 - r.viewH / 2 + 20);
  });
});

describe('lowHpVignetteAlpha', () => {
  it('is zero at full HP, scales with damage, and pulses below 25 HP', () => {
    expect(lowHpVignetteAlpha(100, 0)).toBe(0);
    expect(lowHpVignetteAlpha(50, 0)).toBeCloseTo(0.25, 5);
    expect(lowHpVignetteAlpha(20, 0)).toBeCloseTo(0.4, 5);
    expect(lowHpVignetteAlpha(20, 0.25 / 1.2)).toBeCloseTo(0.55, 5);
  });

  const hit = (over: Record<string, unknown> = {}) =>
    ({ type: 'HIT_CONFIRMED', attackerId: 'me', x: 50, y: 60, hpDamage: 24.6, armorBroken: false, isKill: false, ...over }) as never;

  it('spawns damage numbers for local hits only, and a kill triggers hit-stop + scorch on explosions', () => {
    const r = makeRenderer();
    r.resetForMatch(makeMap(1, 'river'));
    r.ingestEvents([hit(), hit({ attackerId: 'other' })], 'me');
    expect(r.floatingText.count).toBe(1);
    expect(r.hitStopRemaining).toBe(0);
    r.ingestEvents([hit({ isKill: true })], 'me');
    expect(r.hitStopRemaining).toBe(0.04);
    expect(r.floatingText.count).toBe(3); // number, number, +1
    r.ingestEvents([{ type: 'EXPLOSION', x: 0, y: 0, radius: 80 }], 'me');
    expect(r.decals.count).toBe(1);
    r.resetForMatch(makeMap(2, 'river'));
    expect(r.floatingText.count).toBe(0);
    expect(r.hitStopRemaining).toBe(0);
  });

  it('suppresses damage numbers when the setting is off', () => {
    const r = makeRenderer();
    r.setSettings({ quality: 'high', autoQuality: false, showDamageNumbers: false });
    r.ingestEvents([hit()], 'me');
    expect(r.floatingText.count).toBe(0);
  });
});
