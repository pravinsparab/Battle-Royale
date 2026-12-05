import { describe, expect, it } from 'vitest';
import { applyTouchAimAssist, computeStickVector } from '../../src/input/touchControls';
import type { SnapshotPlayer } from '../../src/net/transport';
import type { BushCircle } from '../../src/sim/types';

function makeSnapshotPlayer(overrides: Partial<SnapshotPlayer> = {}): SnapshotPlayer {
  return {
    id: 'p1',
    name: 'Player',
    color: '#c8ff00',
    skin: 'ranger',
    isBot: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    aimAngle: 0,
    hp: 100,
    armor: 0,
    armorLevel: 0,
    boost: 0,
    alive: true,
    kills: 0,
    damageDealt: 0,
    placement: 0,
    inPlane: false,
    isParachuting: false,
    parachuteTimer: 0,
    inWater: false,
    dashTimer: 0,
    dashCooldown: 0,
    reloadTimer: 0,
    healTimer: 0,
    bushRevealTimer: 0,
    lastProcessedSeq: 0,
    inventory: {
      guns: [{ id: 'ar', ammoInMag: 30 }, null],
      activeSlot: 0,
      ammo: { light: 60, shells: 12, rifle: 60, heavy: 10 },
      throwableType: 'frag',
      throwableCount: 0,
      bandages: 0,
      medkits: 0,
      energyDrinks: 0,
      painkillers: 0,
    },
    ...overrides,
  };
}

describe('computeStickVector', () => {
  it('returns zero inside the deadzone', () => {
    expect(computeStickVector(4, 3, 52, 8)).toEqual({ x: 0, y: 0, magnitude: 0, angle: 0 });
  });

  it('normalizes and clamps displacement at or beyond maxRadius', () => {
    const out = computeStickVector(120, 0, 52, 8);
    expect(out.x).toBeCloseTo(1);
    expect(out.y).toBeCloseTo(0);
    expect(out.magnitude).toBe(1);
    expect(out.angle).toBe(0);
  });

  it('rescales magnitude smoothly between deadzone and maxRadius', () => {
    const out = computeStickVector(30, 0, 52, 8);
    expect(out.magnitude).toBeCloseTo((30 - 8) / (52 - 8));
    expect(out.x).toBeCloseTo(out.magnitude);
  });

  it('guards degenerate maxRadius cleanly without NaN', () => {
    expect(computeStickVector(10, 10, 0, 8)).toEqual({ x: 0, y: 0, magnitude: 0, angle: 0 });
  });
});

describe('applyTouchAimAssist', () => {
  it('returns baseAngle unchanged when disabled or airborne', () => {
    const viewer = makeSnapshotPlayer({ id: 'me', x: 100, y: 100 });
    const enemy = makeSnapshotPlayer({ id: 'e1', x: 300, y: 120 });
    expect(applyTouchAimAssist(0, viewer, [viewer, enemy], [], false)).toBe(0);

    const airborne = makeSnapshotPlayer({ id: 'me', x: 100, y: 100, inPlane: true });
    expect(applyTouchAimAssist(0, airborne, [airborne, enemy], [], true)).toBe(0);
  });

  it('softly pulls aim toward a visible enemy inside the forward cone', () => {
    const viewer = makeSnapshotPlayer({ id: 'me', x: 100, y: 100 });
    const enemy = makeSnapshotPlayer({ id: 'e1', x: 300, y: 120 });
    const expectedAngle = Math.atan2(20, 200);
    const assisted = applyTouchAimAssist(0, viewer, [viewer, enemy], [], true);
    expect(assisted).toBeGreaterThan(0);
    expect(assisted).toBeLessThan(expectedAngle);
  });

  it('ignores enemies hidden inside a bush or outside the forward cone', () => {
    const viewer = makeSnapshotPlayer({ id: 'me', x: 100, y: 100 });
    const hiddenEnemy = makeSnapshotPlayer({ id: 'e1', x: 300, y: 120, bushRevealTimer: 0 });
    const bush: BushCircle = { id: 'b1', x: 300, y: 120, r: 40 };
    expect(applyTouchAimAssist(0, viewer, [viewer, hiddenEnemy], [bush], true)).toBe(0);

    const flankEnemy = makeSnapshotPlayer({ id: 'e2', x: 100, y: 300 });
    expect(applyTouchAimAssist(0, viewer, [viewer, flankEnemy], [], true)).toBe(0);
  });
});
