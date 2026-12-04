import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameRenderer, drawLowHpVignette, drawOutsideStormGrade, lowHpVignetteAlpha } from '../../src/render/gameRenderer';
import type { CanvasFactory } from '../../src/render/spriteCache';
import type { MapData } from '../../src/sim/types';

function stubCtx(): CanvasRenderingContext2D {
  return new Proxy({} as Record<string, unknown>, {
    get: (_t, k) =>
      typeof k === 'string' && k.startsWith('create') && k.endsWith('Gradient')
        ? () => ({ addColorStop() {} })
        : k === 'measureText'
          ? () => ({ width: 20 })
          : () => {},
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
}

const fakeFactory: CanvasFactory = () =>
  ({ width: 0, height: 0, getContext: () => stubCtx() }) as unknown as HTMLCanvasElement;

function makeMap(seed: number, mapId: string): MapData {
  return {
    seed,
    mapId,
    baseTerrain: 'land',
    landZones: [],
    waterZones: [],
    bridges: [],
    walls: [],
    rocks: [],
    bushes: [],
    pois: [],
    flightPath: { planeX: 100, planeY: 200 },
  } as unknown as MapData;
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

  it('records non-local shots within 1400 u as heard shots, cleared on reset', () => {
    const r = makeRenderer();
    r.resetForMatch(makeMap(3, 'river'));
    const cx = r.camera.x;
    const cy = r.camera.y;
    const shot = (ownerId: string, dx: number) =>
      ({ type: 'SHOT_FIRED', x: cx + dx, y: cy, angle: 0, weaponId: 'ar', ownerId }) as never;
    r.ingestEvents([shot('enemy', 900), shot('me', 100), shot('far', 1500)], 'me');
    expect(r.heardShots.map((h) => h.x)).toEqual([cx + 900]);
    r.resetForMatch(makeMap(4, 'river'));
    expect(r.heardShots).toHaveLength(0);
  });

  it('MATCH_OVER starts the victory celebration (confetti only for a local win); reset clears it', () => {
    const r = makeRenderer();
    r.resetForMatch(makeMap(5, 'river'));
    r.ingestEvents([{ type: 'MATCH_OVER', winnerId: 'bot1', winnerName: 'Bot' } as never], 'me');
    expect(r.victory.active).toBe(true);
    expect(r.confetti.count).toBe(0);
    r.ingestEvents([{ type: 'MATCH_OVER', winnerId: 'me', winnerName: 'Me' } as never], 'me');
    expect(r.confetti.count).toBe(160);
    r.resetForMatch(makeMap(6, 'river'));
    expect(r.victory.active).toBe(false);
    expect(r.confetti.count).toBe(0);
  });

  it('suppresses damage numbers when the setting is off', () => {
    const r = makeRenderer();
    r.setSettings({ quality: 'high', autoQuality: false, showDamageNumbers: false });
    r.ingestEvents([hit()], 'me');
    expect(r.floatingText.count).toBe(0);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('footstep dust is not spawned for a moving player hidden from the viewer, but is for a visible one', () => {
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => stubCtx() }) });
    const run = (enemyStartX: number): number => {
      const r = new GameRenderer(stubCtx(), { quality: 'low', autoQuality: false, showDamageNumbers: true }, fakeFactory);
      const base = makeMap(1, 'river') as unknown as Record<string, unknown>;
      r.resetForMatch(new Proxy(base, { get: (t, k) => (k in t ? t[k as string] : []) }) as unknown as MapData);
      const mk = (id: string, x: number) => ({
        id, x, y: 0, aimAngle: 0, hp: 100, armor: 0, healTimer: 0, alive: true, isParachuting: false, inPlane: false,
        inWater: false, dashTimer: 0, bushRevealTimer: 0, color: '#f00', inventory: { throwableCount: 0 },
      });
      const input = { localId: 'me', spectateIndex: 0, aimAngle: 0, mouseX: 0, mouseY: 0, scoped: false, dt: 0.05, frameMs: 16 };
      for (let i = 0; i < 12; i++) {
        const snapBase: Record<string, unknown> = {
          players: [mk('me', 0), mk('enemy', enemyStartX + i * 10)], projectiles: [], smokes: [], elapsed: 0, phase: 'PLAYING',
        };
        r.renderMatch(new Proxy(snapBase, { get: (t, k) => (k in t ? t[k as string] : []) }) as never, input);
      }
      return r.effects.particles.count;
    };
    expect(run(60)).toBeGreaterThan(0); // visible mover leaves dust
    expect(run(2000)).toBe(0); // far outside vision: no tell
  });

  it('auto quality ignores a 30 fps frame-rate cap when render work itself is cheap', () => {
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => stubCtx() }) });
    const r = new GameRenderer(stubCtx(), { quality: 'high', autoQuality: true, showDamageNumbers: true }, fakeFactory);
    const base = makeMap(1, 'river') as unknown as Record<string, unknown>;
    r.resetForMatch(new Proxy(base, { get: (t, k) => (k in t ? t[k as string] : []) }) as unknown as MapData);
    const me = { id: 'me', x: 0, y: 0, aimAngle: 0, hp: 100, armor: 0, healTimer: 0, alive: true, isParachuting: false, inPlane: false, inventory: { throwableCount: 0 } };
    const snapBase: Record<string, unknown> = { players: [me], projectiles: [], smokes: [], elapsed: 0, phase: 'PLAYING' };
    const snap = new Proxy(snapBase, { get: (t, k) => (k in t ? t[k as string] : []) }) as never;
    const input = { localId: 'me', spectateIndex: 0, aimAngle: 0, mouseX: 0, mouseY: 0, scoped: false, dt: 0.033, frameMs: 33 };
    for (let i = 0; i < 200; i++) r.renderMatch(snap, input); // 6.6 s of 33 ms frame intervals
    expect(r.effects.particles.capacity).toBe(2000); // still High
  });

  it('hit-stop freezes effects for 0.04 s of real time, then resumes', () => {
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => stubCtx() }) });
    const r = makeRenderer();
    const base = makeMap(1, 'river') as unknown as Record<string, unknown>;
    // Any other map field (waterZones, walls, bushes, ...) reads as an empty list.
    r.resetForMatch(new Proxy(base, { get: (t, k) => (k in t ? t[k as string] : []) }) as unknown as MapData);
    const me = { id: 'me', x: 0, y: 0, aimAngle: 0, hp: 100, armor: 0, healTimer: 0, alive: true, isParachuting: false, inPlane: false, inventory: { throwableCount: 0 } };
    const snapBase: Record<string, unknown> = { players: [me], projectiles: [], smokes: [], elapsed: 0, phase: 'PLAYING' };
    const snap = new Proxy(snapBase, { get: (t, k) => (k in t ? t[k as string] : []) }) as never;
    const input = { localId: 'me', spectateIndex: 0, aimAngle: 0, mouseX: 0, mouseY: 0, scoped: false, dt: 0.016, frameMs: 16 };
    r.effects.particles.spawn({ x: 0, y: 0, vx: 100, vy: 0, size: 4, color: '#fff', life: 1 });
    r.ingestEvents([hit({ isKill: true, hpDamage: 5 })], 'me');
    const xOf = (): number => {
      let x = NaN;
      r.effects.particles.forEach((px) => {
        if (Number.isNaN(x)) x = px;
      });
      return x;
    };
    const x0 = xOf();
    r.renderMatch(snap, input);
    expect(xOf()).toBe(x0);
    expect(r.hitStopRemaining).toBeCloseTo(0.024, 6);
    r.renderMatch(snap, input);
    expect(xOf()).toBe(x0);
    expect(r.hitStopRemaining).toBeCloseTo(0.008, 6);
    r.renderMatch(snap, input); // still frozen this frame; remainder clamps to 0
    expect(r.hitStopRemaining).toBe(0);
    expect(xOf()).toBe(x0);
    r.renderMatch(snap, input);
    expect(xOf()).toBeGreaterThan(x0);
  });
});

describe('post-fx helpers', () => {
  it('the low-HP vignette does not leak alpha or composite into the storm grade', () => {
    const state = { globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '' as unknown };
    const stack: (typeof state)[] = [];
    const fills: { alpha: number; op: string; style: unknown }[] = [];
    const ctx = new Proxy(state as Record<string, unknown>, {
      get: (t, k) => {
        if (k === 'save') return () => stack.push({ ...state });
        if (k === 'restore') return () => Object.assign(state, stack.pop());
        if (k === 'fillRect') return () => fills.push({ alpha: state.globalAlpha, op: state.globalCompositeOperation, style: state.fillStyle });
        if (k === 'createRadialGradient') return () => ({ addColorStop() {} });
        if (k in t) return t[k as string];
        return () => {};
      },
      set: (t, k, v) => {
        t[k as string] = v;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    const local = { alive: true, hp: 40, x: 0, y: 0 } as never;
    const storm = { activeX: 1000, activeY: 0, activeR: 500 } as never; // player 500 u outside
    drawLowHpVignette(ctx, 800, 600, local, 0);
    drawOutsideStormGrade(ctx, 800, 600, storm, local, true);
    const purple = fills.find((f) => String(f.style).startsWith('rgba(88, 28, 135'));
    expect(purple?.alpha).toBe(1);
    expect(state.globalAlpha).toBe(1);
    expect(state.globalCompositeOperation).toBe('source-over');
  });
});
