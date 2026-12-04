import { describe, expect, it, vi } from 'vitest';
import type { SnapshotPlayer } from '../../src/net/transport';
import {
  AIM_TURN_RATE,
  HIT_FLASH_TIME,
  PlayerAnimator,
  RECOIL_KICK,
  STRIDE_LENGTH,
  approachAngle,
} from '../../src/render/playerAnimator';

function mk(over: Partial<SnapshotPlayer> = {}): SnapshotPlayer {
  return {
    id: 'a', name: 'a', color: '#f00', skin: 'default', isBot: false, x: 0, y: 0, vx: 0, vy: 0, aimAngle: 0,
    hp: 100, armor: 0, armorLevel: 0, boost: 0, alive: true, kills: 0, damageDealt: 0, placement: 0,
    inPlane: false, isParachuting: false, parachuteTimer: 0, inWater: false, dashTimer: 0, dashCooldown: 0,
    reloadTimer: 0, healTimer: 0, bushRevealTimer: 0, lastProcessedSeq: 0,
    inventory: { throwableCount: 0 },
    ...over,
  } as unknown as SnapshotPlayer;
}

describe('approachAngle', () => {
  it('takes the shortest path through pi', () => {
    expect(approachAngle(3.0, -3.0, 0.1)).toBeCloseTo(3.1, 5);
  });
  it('normalizes the result', () => {
    expect(approachAngle(3.1, -3.1, 0.2)).toBeCloseTo(-3.1, 5);
  });
});

describe('PlayerAnimator', () => {
  it('smoothAim respects the turn rate', () => {
    const an = new PlayerAnimator();
    an.update([mk()], 0.01, 0);
    an.update([mk({ aimAngle: 1 })], 0.01, 0.01);
    expect(an.get('a')!.smoothAim).toBeCloseTo(AIM_TURN_RATE * 0.01, 5);
  });

  it('walkPhase advances 2pi per stride and footsteps fire per stride', () => {
    const onFootstep = vi.fn();
    const an = new PlayerAnimator({ onFootstep });
    an.update([mk()], 0.016, 0);
    an.update([mk({ x: STRIDE_LENGTH })], 0.016, 0.016);
    expect(an.get('a')!.walkPhase).toBeCloseTo(Math.PI * 2, 5);
    onFootstep.mockClear();
    const an2 = new PlayerAnimator({ onFootstep });
    an2.update([mk()], 0.016, 0);
    for (let i = 1; i <= 10; i++) an2.update([mk({ x: i * 10 })], 0.016, i * 0.016);
    expect(onFootstep).toHaveBeenCalledTimes(2);
  });

  it('no footsteps while parachuting or in plane', () => {
    const onFootstep = vi.fn();
    const an = new PlayerAnimator({ onFootstep });
    an.update([mk({ isParachuting: true })], 0.016, 0);
    an.update([mk({ isParachuting: true, x: 100 })], 0.016, 0.016);
    an.update([mk({ inPlane: true, x: 300 })], 0.016, 0.032);
    expect(onFootstep).not.toHaveBeenCalled();
  });

  it('SHOT_FIRED sets recoil and it decays', () => {
    const an = new PlayerAnimator();
    an.update([mk()], 0.016, 0);
    an.ingestEvents([{ type: 'SHOT_FIRED', x: 0, y: 0, angle: 0, weaponId: 'shotgun', ownerId: 'a' }], 0);
    expect(an.get('a')!.recoil).toBe(RECOIL_KICK.shotgun);
    let t = 0;
    for (let i = 0; i < 15; i++) {
      t += 0.01;
      an.update([mk()], 0.01, t);
    }
    expect(an.get('a')!.recoil).toBeLessThan(RECOIL_KICK.shotgun * 0.1);
  });

  it('DAMAGE_TAKEN sets flash, timestamp and knock', () => {
    const an = new PlayerAnimator();
    an.update([mk()], 0.016, 0);
    an.ingestEvents([{ type: 'DAMAGE_TAKEN', victimId: 'a', sourceAngle: 0.5, amount: 10 }], 7);
    const s = an.get('a')!;
    expect(s.hitFlash).toBe(HIT_FLASH_TIME);
    expect(s.lastDamagedAt).toBe(7);
    expect(Math.hypot(s.knockX, s.knockY)).toBeCloseTo(2, 5);
    expect(Math.atan2(s.knockY, s.knockX)).toBeCloseTo(0.5 + Math.PI - 2 * Math.PI, 5);
  });

  it('stale reset snaps without footsteps', () => {
    const onFootstep = vi.fn();
    const an = new PlayerAnimator({ onFootstep });
    an.update([mk()], 0.016, 0);
    an.update([mk({ x: 0.1 })], 0.016, 0.1);
    an.update([], 0.016, 0.7);
    an.update([mk({ x: 800, aimAngle: 2 })], 0.016, 0.7);
    const s = an.get('a')!;
    expect(s.x).toBe(800);
    expect(s.smoothAim).toBe(2);
    expect(onFootstep).not.toHaveBeenCalled();
  });

  it('landing fires onLand once and sets timers', () => {
    const onLand = vi.fn();
    const an = new PlayerAnimator({ onLand });
    an.update([mk({ isParachuting: true })], 0.016, 0);
    an.update([mk()], 0, 0.016);
    expect(onLand).toHaveBeenCalledTimes(1);
    expect(an.get('a')!.landT).toBe(0.3);
    expect(an.get('a')!.canopyFoldT).toBe(0.3);
    an.update([mk()], 0.016, 0.032);
    expect(onLand).toHaveBeenCalledTimes(1);
  });

  it('throw sets throwT', () => {
    const an = new PlayerAnimator();
    an.update([mk({ inventory: { throwableCount: 2 } as never })], 0.016, 0);
    an.update([mk({ inventory: { throwableCount: 1 } as never })], 0, 0.016);
    expect(an.get('a')!.throwT).toBe(0.3);
  });

  it('armor break fires callback', () => {
    const onArmorBreak = vi.fn();
    const an = new PlayerAnimator({ onArmorBreak });
    an.update([mk({ armor: 50 })], 0.016, 0);
    an.update([mk({ armor: 0 })], 0.016, 0.016);
    expect(onArmorBreak).toHaveBeenCalledTimes(1);
  });

  it('heal complete fires once when hp rose', () => {
    const onHealComplete = vi.fn();
    const an = new PlayerAnimator({ onHealComplete });
    an.update([mk({ hp: 50, healTimer: 1 })], 0.016, 0);
    an.update([mk({ hp: 50, healTimer: 0.5 })], 0.016, 0.016);
    an.update([mk({ hp: 75, healTimer: 0 })], 0.016, 0.032);
    an.update([mk({ hp: 75, healTimer: 0 })], 0.016, 0.048);
    expect(onHealComplete).toHaveBeenCalledTimes(1);
  });

  it('heal cancelled (no hp gain) does not fire', () => {
    const onHealComplete = vi.fn();
    const an = new PlayerAnimator({ onHealComplete });
    an.update([mk({ hp: 50, healTimer: 1 })], 0.016, 0);
    an.update([mk({ hp: 50, healTimer: 0 })], 0.016, 0.016);
    expect(onHealComplete).not.toHaveBeenCalled();
  });

  it('dashTrail records at most 4 points and expires old ones', () => {
    const an = new PlayerAnimator();
    let t = 0;
    an.update([mk()], 0.01, t);
    for (let i = 0; i < 30; i++) {
      t += 0.01;
      an.update([mk({ x: i * 5, dashTimer: 0.2 })], 0.01, t);
      expect(an.get('a')!.dashTrail.length).toBeLessThanOrEqual(4);
    }
    const trail = an.get('a')!.dashTrail;
    expect(trail.length).toBeGreaterThan(1);
    for (let i = 1; i < trail.length; i++) expect(trail[i - 1].age - trail[i].age).toBeGreaterThanOrEqual(0.029);
    for (let i = 0; i < 30; i++) {
      t += 0.01;
      an.update([mk({ x: 200 })], 0.01, t);
    }
    expect(an.get('a')!.dashTrail.length).toBe(0);
  });

  it('deletes players absent for more than 5 s', () => {
    const an = new PlayerAnimator();
    an.update([mk(), mk({ id: 'b' })], 0.016, 0);
    an.update([mk()], 0.016, 5.5);
    expect(an.get('b')).toBeUndefined();
    expect(an.lastPosition('a')).toBeDefined();
  });
  it('treats a per-frame jump over 120 u as a teleport (R7)', () => {
    const onFootstep = vi.fn();
    const an = new PlayerAnimator({ onFootstep });
    an.update([mk()], 0.016, 0);
    an.update([mk({ x: 10 })], 0.016, 0.016);
    const phaseBefore = an.get('a')!.walkPhase;
    an.update([mk({ x: 500 })], 0.016, 0.032);
    const s = an.get('a')!;
    expect(s.x).toBe(500);
    expect(s.walkPhase).toBe(phaseBefore);
    expect(s.speed).toBe(0);
    expect(onFootstep).not.toHaveBeenCalled();
    an.update([mk({ x: 510 })], 0.016, 0.048);
    expect(an.get('a')!.strideAcc).toBeCloseTo(20, 5);
  });
});
