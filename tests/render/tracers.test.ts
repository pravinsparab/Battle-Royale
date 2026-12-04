import { describe, expect, it } from 'vitest';
import { IMPACT_STYLE, TracerTracker } from '../../src/render/entityRenderer';
import { WEAPON_SPECS } from '../../src/sim/constants';
import type { Projectile } from '../../src/sim/types';

function proj(color: string, x: number): Projectile {
  return { id: 'a', color, radius: 3, vx: 1000, vy: 0, x, y: 10 } as unknown as Projectile;
}
function lines(t: TracerTracker) {
  const out: number[][] = [];
  t.forEachLingering((x1, y1, x2, y2, a) => out.push([x1, y1, x2, y2, a]));
  return out;
}

describe('TracerTracker', () => {
  it('lingers a sniper line after the projectile disappears, then expires', () => {
    const t = new TracerTracker();
    const c = WEAPON_SPECS.sniper.color;
    t.update([proj(c, 0)], 0.016);
    t.update([proj(c, 500)], 0.016);
    expect(lines(t)).toHaveLength(0);
    t.update([], 0.016);
    const l = lines(t);
    expect(l).toHaveLength(1);
    expect(l[0][0]).toBe(0);
    expect(l[0][2]).toBe(500);
    expect(l[0][4]).toBe(1);
    t.update([], 0.16);
    expect(lines(t)).toHaveLength(0);
  });
  it('ignores non-sniper projectiles', () => {
    const t = new TracerTracker();
    t.update([proj(WEAPON_SPECS.ar.color, 0)], 0.016);
    t.update([], 0.016);
    expect(lines(t)).toHaveLength(0);
  });
  it('sniper colour is unique among guns', () => {
    const c = WEAPON_SPECS.sniper.color;
    const n = Object.entries(WEAPON_SPECS).filter(([id, s]) => id !== 'fists' && s.color === c).length;
    expect(n).toBe(1);
  });
  it('has impact styles for every material', () => {
    expect(Object.keys(IMPACT_STYLE).sort()).toEqual(['metal', 'rock', 'stone', 'wood']);
  });
});
