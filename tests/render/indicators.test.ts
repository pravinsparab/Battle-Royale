import { describe, expect, it } from 'vitest';
import { WEAPON_SPECS } from '../../src/sim/constants';
import { crosshairGapPx, edgeIndicator } from '../../src/render/indicators';

describe('crosshairGapPx', () => {
  it('is larger when moving', () => {
    const ar = WEAPON_SPECS.ar;
    expect(crosshairGapPx(ar, true, 0, 200)).toBeGreaterThan(crosshairGapPx(ar, false, 0, 200));
  });

  it('sniper is tighter than shotgun in the same state', () => {
    expect(crosshairGapPx(WEAPON_SPECS.sniper, false, 0, 200)).toBeLessThan(
      crosshairGapPx(WEAPON_SPECS.shotgun, false, 0, 200),
    );
  });

  it('adds 6px per unit of recoil', () => {
    const base = crosshairGapPx(WEAPON_SPECS.ar, false, 0, 600);
    expect(crosshairGapPx(WEAPON_SPECS.ar, false, 1, 600)).toBeCloseTo(base + 6);
  });

  it('clamps to [4, 80]', () => {
    expect(crosshairGapPx(WEAPON_SPECS.sniper, false, 0, 0)).toBe(4);
    expect(crosshairGapPx(WEAPON_SPECS.shotgun, true, 1, 100000)).toBe(80);
  });
});

describe('edgeIndicator', () => {
  it('returns null for on-screen points', () => {
    expect(edgeIndicator(400, 300, 800, 600, 40)).toBeNull();
  });

  it('clamps a far-right point to the right inset edge', () => {
    const r = edgeIndicator(5000, 300, 800, 600, 40)!;
    expect(r.x).toBeCloseTo(760);
    expect(r.y).toBeCloseTo(300);
    expect(r.angle).toBeCloseTo(0);
  });

  it('clamps a far top-left point onto the inset rect corner direction', () => {
    const r = edgeIndicator(-5000, -5000, 600, 600, 40)!;
    expect(r.angle).toBeCloseTo((-3 * Math.PI) / 4);
    expect(r.x).toBeCloseTo(40);
    expect(r.y).toBeCloseTo(40);
  });
});
