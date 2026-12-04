import { describe, expect, it } from 'vitest';
import { outsideStormAmount, stormEdgePoints, stormSegmentsFor } from '../../src/render/stormFx';
import type { StormState } from '../../src/sim/types';

const storm = { activeX: 100, activeY: 200, activeR: 500 } as StormState;

describe('stormFx', () => {
  it('edge points stay within r±9 of the centre and match the segment count', () => {
    for (const t of [0, 1.3, 7.9]) {
      const pts = stormEdgePoints(100, 200, 500, t, 90);
      expect(pts).toHaveLength(90);
      for (const p of pts) {
        const d = Math.hypot(p.x - 100, p.y - 200);
        expect(d).toBeGreaterThanOrEqual(491 - 1e-9);
        expect(d).toBeLessThanOrEqual(509 + 1e-9);
      }
    }
  });
  it('segments are clamped', () => {
    expect(stormSegmentsFor(10)).toBe(48);
    expect(stormSegmentsFor(1e5)).toBe(720);
    expect(stormSegmentsFor(1000)).toBe(262);
  });
  it('outsideStormAmount ramps over 120u', () => {
    expect(outsideStormAmount({ x: 100, y: 200 }, storm)).toBe(0);
    expect(outsideStormAmount({ x: 100 + 500, y: 200 }, storm)).toBe(0);
    expect(outsideStormAmount({ x: 100 + 560, y: 200 }, storm)).toBeCloseTo(0.5, 6);
    expect(outsideStormAmount({ x: 100 + 700, y: 200 }, storm)).toBe(1);
  });
});
