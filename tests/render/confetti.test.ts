import { describe, expect, it } from 'vitest';
import { ConfettiBurst, VictoryCelebration } from '../../src/render/confetti';

describe('VictoryCelebration', () => {
  it('slows time to 0.35 for 1.2 s, then eases linearly to 1 by 2.0 s', () => {
    const v = new VictoryCelebration();
    v.start('#3b82f6', true, 10);
    expect(v.timeScale(10.5)).toBeCloseTo(0.35);
    expect(v.timeScale(11.6)).toBeCloseTo(0.675);
    expect(v.timeScale(12.1)).toBe(1);
  });

  it('zooms to 1.35 during slow-mo, then 1.0', () => {
    const v = new VictoryCelebration();
    v.start('#3b82f6', false, 0);
    expect(v.zoomTarget(0.5)).toBe(1.35);
    expect(v.zoomTarget(2.5)).toBe(1);
  });

  it('is active after start and inactive after reset (timeScale back to 1)', () => {
    const v = new VictoryCelebration();
    expect(v.active).toBe(false);
    expect(v.timeScale(0)).toBe(1);
    v.start('#fff', true, 0);
    expect(v.active).toBe(true);
    v.reset();
    expect(v.active).toBe(false);
    expect(v.timeScale(0.5)).toBe(1);
  });
});

describe('ConfettiBurst', () => {
  it('spawns 160 pieces along the top edge that fall under gravity', () => {
    const c = new ConfettiBurst();
    c.burst('#3b82f6', 800);
    expect(c.count).toBe(160);
    const y0 = c.meanY();
    c.update(0.1);
    const y1 = c.meanY();
    c.update(0.1);
    const y2 = c.meanY();
    expect(y0).toBeLessThanOrEqual(0);
    expect(y2 - y1).toBeGreaterThan(y1 - y0); // accelerating
    c.clear();
    expect(c.count).toBe(0);
  });
});
