import { describe, expect, it } from 'vitest';
import { EffectsPool, MUZZLE_FLASH_SIZE } from '../../src/render/entityRenderer';
import { muzzleOffset } from '../../src/render/handPoses';
import { BIOME_PALETTES } from '../../src/render/palette';
import type { CanvasFactory } from '../../src/render/spriteCache';
import { PLAYER_RADIUS } from '../../src/sim/constants';
import type { SimEvent } from '../../src/sim/types';

function stubCtx(): CanvasRenderingContext2D {
  return new Proxy({} as Record<string, unknown>, {
    get: (t, k) => (typeof k === 'string' && k in t ? t[k] : () => ({ addColorStop: () => {} })),
    set: (t, k, v) => {
      t[k as string] = v;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

const fakeFactory: CanvasFactory = () =>
  ({ width: 0, height: 0, getContext: () => stubCtx() }) as unknown as HTMLCanvasElement;

/** Sim emits SHOT_FIRED at PLAYER_RADIUS + 10 ahead of the player centre. */
function shot(weaponId: string, cx = 100, cy = 50, angle = 0): SimEvent {
  const d = PLAYER_RADIUS + 10;
  return { type: 'SHOT_FIRED', x: cx + Math.cos(angle) * d, y: cy + Math.sin(angle) * d, angle, weaponId, ownerId: 'p' };
}

describe('EffectsPool muzzle flash', () => {
  it('pushes a flash at the gun muzzle with frames = 2 and weapon size', () => {
    const fx = new EffectsPool(fakeFactory);
    fx.casingsEnabled = false;
    fx.ingestEvents([shot('ar', 100, 50, Math.PI / 2)], 'me');
    expect(fx.muzzleFlashes).toHaveLength(1);
    const f = fx.muzzleFlashes[0];
    expect(f.frames).toBe(2);
    expect(f.size).toBe(9);
    expect(f.x).toBeCloseTo(100, 5);
    expect(f.y).toBeCloseTo(50 + muzzleOffset('ar'), 5);
    expect(f.angle).toBeCloseTo(Math.PI / 2, 5);
    // No yellow dot particle any more.
    expect(fx.particles.count).toBe(0);
  });

  it('weapon sizes match the brief', () => {
    expect(MUZZLE_FLASH_SIZE).toEqual({ pistol: 8, smg: 7, ar: 9, shotgun: 13, sniper: 14 });
  });

  it('fists produce no flash', () => {
    const fx = new EffectsPool(fakeFactory);
    fx.ingestEvents([shot('fists')], 'me');
    expect(fx.muzzleFlashes).toHaveLength(0);
    expect(fx.particles.count).toBe(0);
  });

  it('flash lives exactly two rendered frames', () => {
    const fx = new EffectsPool(fakeFactory);
    fx.ingestEvents([shot('pistol')], 'me');
    const ctx = stubCtx();
    fx.render(ctx);
    expect(fx.muzzleFlashes).toHaveLength(1);
    expect(fx.muzzleFlashes[0].frames).toBe(1);
    fx.render(ctx);
    expect(fx.muzzleFlashes).toHaveLength(0);
  });
});

describe('EffectsPool casings', () => {
  it('ejects one casing per shot when enabled', () => {
    const fx = new EffectsPool(fakeFactory);
    fx.casingsEnabled = true;
    fx.ingestEvents([shot('smg'), shot('smg')], 'me');
    expect(fx.particles.count).toBe(2);
  });

  it('no casings when disabled', () => {
    const fx = new EffectsPool(fakeFactory);
    fx.casingsEnabled = false;
    fx.ingestEvents([shot('smg')], 'me');
    expect(fx.particles.count).toBe(0);
  });

  it('shotgun ejects on the pump, 0.25 s later', () => {
    const fx = new EffectsPool(fakeFactory);
    fx.casingsEnabled = true;
    fx.ingestEvents([shot('shotgun')], 'me');
    expect(fx.particles.count).toBe(0);
    fx.update(0.2);
    expect(fx.particles.count).toBe(0);
    fx.update(0.06);
    expect(fx.particles.count).toBe(1);
    fx.update(0.3);
    expect(fx.particles.count).toBe(1);
  });
});

describe('EffectsPool misc', () => {
  it('DASH no longer spawns a ring', () => {
    const fx = new EffectsPool(fakeFactory);
    fx.ingestEvents([{ type: 'DASH', x: 0, y: 0, playerId: 'p' }], 'me');
    expect(fx.rings).toHaveLength(0);
  });

  it('footsteps: 2 dust on land, 3 droplets in water', () => {
    const fx = new EffectsPool(fakeFactory);
    fx.spawnFootstep(0, 0, false, '#6b7f5e');
    expect(fx.particles.count).toBe(2);
    fx.spawnFootstep(0, 0, true, '#6b7f5e');
    expect(fx.particles.count).toBe(5);
  });

  it('landing: a dust ring and 8 dust particles', () => {
    const fx = new EffectsPool(fakeFactory);
    fx.spawnLanding(0, 0, '#d9bf8c');
    expect(fx.rings).toHaveLength(1);
    expect(fx.rings[0].color).toBe('#d9bf8c');
    expect(fx.particles.count).toBe(8);
  });

  it('heal pulse pushes a green plus ring', () => {
    const fx = new EffectsPool(fakeFactory);
    fx.spawnHealPulse(0, 0);
    expect(fx.rings).toHaveLength(1);
    expect(fx.rings[0].plus).toBe(true);
  });

  it('biome dust colours', () => {
    expect(BIOME_PALETTES.river.dust).toBe('#6b7f5e');
    expect(BIOME_PALETTES.desert.dust).toBe('#d9bf8c');
    expect(BIOME_PALETTES.plantation.dust).toBe('#4f6b45');
    expect(BIOME_PALETTES.islands.dust).toBe('#cdb88a');
  });
});
