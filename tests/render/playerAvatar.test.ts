import { describe, expect, it } from 'vitest';
import type { SnapshotPlayer, WorldSnapshot } from '../../src/net/transport';
import { renderPlayersAndCombat } from '../../src/render/entityRenderer';
import { PlayerAnimator } from '../../src/render/playerAnimator';

function recCtx(): { ctx: CanvasRenderingContext2D; rotations: number[]; alphas: number[] } {
  const rotations: number[] = [];
  const alphas: number[] = [];
  const t: Record<string, unknown> = {};
  const ctx = new Proxy(t, {
    get: (o, k) => {
      if (typeof k === 'string' && k in o) return o[k];
      if (k === 'rotate') return (a: number) => rotations.push(a);
      return () => ({ addColorStop: () => {} });
    },
    set: (o, k, v) => {
      if (k === 'globalAlpha') alphas.push(v as number);
      o[k as string] = v;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, rotations, alphas };
}

function player(over: Partial<SnapshotPlayer> = {}): SnapshotPlayer {
  return {
    id: 'a', name: 'a', color: '#f00', skin: 'ranger', isBot: false, x: 0, y: 0, vx: 0, vy: 0, aimAngle: 0,
    hp: 100, armor: 0, armorLevel: 0, boost: 0, alive: true, kills: 0, damageDealt: 0, placement: 0,
    inPlane: false, isParachuting: false, parachuteTimer: 0, inWater: false, dashTimer: 0, dashCooldown: 0,
    reloadTimer: 0.5, healTimer: 0, bushRevealTimer: 0, lastProcessedSeq: 0,
    inventory: { activeSlot: 0, guns: [{ id: 'ar' }, null], throwableType: 'frag', throwableCount: 0 },
    ...over,
  } as unknown as SnapshotPlayer;
}

function snap(players: SnapshotPlayer[]): WorldSnapshot {
  return { players, projectiles: [], grenades: [], smokes: [], phase: 'PLAYING' } as unknown as WorldSnapshot;
}

describe('renderPlayerAvatar via renderPlayersAndCombat', () => {
  it('rotates by the animator smoothAim, not the raw aim', () => {
    const an = new PlayerAnimator();
    an.update([player()], 0.016, 0);
    an.update([player({ aimAngle: 2 })], 0.01, 0.01); // smoothAim = 0.25
    const { ctx, rotations } = recCtx();
    renderPlayersAndCombat(ctx, snap([player({ aimAngle: 2 })]), undefined, [], 1000, (id) => an.get(id), 0);
    expect(rotations.some((r) => Math.abs(r - 0.25) < 1e-6)).toBe(true);
    expect(rotations.some((r) => Math.abs(r - 2) < 1e-6)).toBe(false);
  });

  it('draws dash ghosts with alpha 0.35 at age 0', () => {
    const an = new PlayerAnimator();
    an.update([player()], 0.016, 0);
    an.update([player({ x: 5, dashTimer: 0.2 })], 0.016, 0.016);
    const { ctx, alphas } = recCtx();
    renderPlayersAndCombat(ctx, snap([player({ x: 5 })]), undefined, [], 1000, (id) => an.get(id), 0);
    expect(alphas).toContain(0.35);
  });

  it('renders without an anim state', () => {
    const { ctx } = recCtx();
    expect(() => renderPlayersAndCombat(ctx, snap([player()]), undefined, [], 1000, () => undefined, 0)).not.toThrow();
  });
});
