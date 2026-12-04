import { describe, expect, it } from 'vitest';
import { getHandPose, heldKindForSlot, muzzleOffset, type PoseInput } from '../../src/render/handPoses';

const base: PoseInput = { recoil: 0, reloadProgress: null, throwT: 0, healProgress: null, walkPhase: 0, speed01: 0 };

describe('handPoses', () => {
  it('pistol is one-handed; others are not', () => {
    expect(getHandPose('pistol', base).oneHanded).toBe(true);
    for (const g of ['ar', 'smg', 'shotgun', 'sniper'] as const) expect(getHandPose(g, base).oneHanded).toBe(false);
  });
  it('recoil shifts gun back', () => {
    expect(getHandPose('ar', { ...base, recoil: 5 }).gunOffsetX).toBe(-5);
  });
  it('reload tilts gun and moves back hand', () => {
    const idle = getHandPose('ar', base);
    const r = getHandPose('ar', { ...base, reloadProgress: 0.5 });
    expect(idle.gunTilt).toBe(0);
    expect(r.gunTilt).toBeCloseTo(0.2618, 2);
    expect(r.back.y).not.toBe(idle.back.y);
  });
  it('fists walk bob alternates', () => {
    const f = (walkPhase: number, speed01: number) => getHandPose('fists', { ...base, walkPhase, speed01 }).front.x - 17;
    expect(Math.sign(f(Math.PI / 2, 1))).toBe(-Math.sign(f((3 * Math.PI) / 2, 1)));
    expect(f(Math.PI / 2, 0)).toBeCloseTo(f((3 * Math.PI) / 2, 0));
  });
  it('throw pulls back then forward', () => {
    const idle = getHandPose('throwable', base).front.x;
    expect(getHandPose('throwable', { ...base, throwT: 0.3 }).front.x).toBeLessThan(idle);
    expect(getHandPose('throwable', { ...base, throwT: 0.1 }).front.x).toBeGreaterThan(idle);
  });
  it('shotgun pump hand moves with the gun under recoil', () => {
    const idle = getHandPose('shotgun', base);
    const kicked = getHandPose('shotgun', { ...base, recoil: 7 });
    expect(idle.back.x - kicked.back.x).toBeCloseTo(-kicked.gunOffsetX, 5);
  });
  it('muzzle offsets order by length', () => {
    expect(muzzleOffset('sniper')).toBeGreaterThan(muzzleOffset('ar'));
    expect(muzzleOffset('ar')).toBeGreaterThan(muzzleOffset('pistol'));
  });
  it('maps slots to kinds', () => {
    expect(heldKindForSlot(0, 'smg')).toBe('smg');
    expect(heldKindForSlot(1, null)).toBe('fists');
    expect(heldKindForSlot(3, null)).toBe('throwable');
    expect(heldKindForSlot(5, null)).toBe('med');
    expect(heldKindForSlot(7, null)).toBe('booster');
  });
});
