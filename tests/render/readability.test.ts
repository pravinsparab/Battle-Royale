import { describe, expect, it } from 'vitest';
import type { SnapshotPlayer } from '../../src/net/transport';
import { EffectsPool, killLeaderId, shouldShowHealthPip } from '../../src/render/entityRenderer';
import { DAMAGE_PIP_WINDOW, type AnimState } from '../../src/render/playerAnimator';
import type { CanvasFactory } from '../../src/render/spriteCache';
import { PLAYER_RADIUS } from '../../src/sim/constants';
import type { SimEvent } from '../../src/sim/types';

const pl = (id: string, kills: number, alive = true) => ({ id, kills, alive }) as unknown as SnapshotPlayer;

describe('killLeaderId', () => {
  it('is null when nobody has kills', () => {
    expect(killLeaderId([pl('a', 0), pl('b', 0)])).toBeNull();
  });
  it('ignores dead players', () => {
    expect(killLeaderId([pl('a', 5, false), pl('b', 1)])).toBe('b');
  });
  it('picks the first on ties', () => {
    expect(killLeaderId([pl('a', 2), pl('b', 3), pl('c', 3)])).toBe('b');
  });
});

describe('shouldShowHealthPip', () => {
  const anim = { lastDamagedAt: 10 } as AnimState;
  it('shows inside the window, hides after, hides without anim', () => {
    expect(DAMAGE_PIP_WINDOW).toBe(3);
    expect(shouldShowHealthPip(anim, 12.9)).toBe(true);
    expect(shouldShowHealthPip(anim, 13.1)).toBe(false);
    expect(shouldShowHealthPip(undefined, 11)).toBe(false);
  });
});

describe('muzzle flash stealth', () => {
  function counting() {
    const t: Record<string, unknown> = { draws: 0 };
    const ctx = new Proxy(t, {
      get: (o, k) => {
        if (typeof k === 'string' && k in o) return o[k];
        if (k === 'drawImage') return () => ((o.draws as number)++);
        return () => ({ addColorStop: () => {} });
      },
      set: (o, k, v) => ((o[k as string] = v), true),
    });
    return { ctx: ctx as unknown as CanvasRenderingContext2D, draws: () => t.draws as number };
  }
  const factory: CanvasFactory = () =>
    ({ width: 0, height: 0, getContext: () => counting().ctx }) as unknown as HTMLCanvasElement;
  const shot = (ownerId: string): SimEvent => ({
    type: 'SHOT_FIRED', x: 100 + PLAYER_RADIUS + 10, y: 50, angle: 0, weaponId: 'ar', ownerId,
  });

  it('draws a visible owner flash but not a hidden owner flash, and spawns no casing for hidden', () => {
    const fx = new EffectsPool(factory);
    fx.isOwnerHidden = (id) => id === 'hidden';
    fx.ingestEvents([shot('hidden')], 'me');
    expect(fx.particles.count).toBe(0);
    const a = counting();
    fx.render(a.ctx);
    expect(a.draws()).toBe(0);

    fx.ingestEvents([shot('seen')], 'me');
    expect(fx.particles.count).toBe(1);
    const b = counting();
    fx.render(b.ctx);
    expect(b.draws()).toBeGreaterThan(0);
  });
});
