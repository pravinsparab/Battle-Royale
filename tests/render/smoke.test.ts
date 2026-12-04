import { describe, expect, it } from 'vitest';
import { renderSmokeCloud } from '../../src/render/entityRenderer';

interface Arc {
  x: number;
  y: number;
  r: number;
  alpha: number;
}

function record(): { ctx: CanvasRenderingContext2D; arcs: Arc[] } {
  const arcs: Arc[] = [];
  let alpha = 1;
  const ctx = new Proxy(
    {},
    {
      get: (_t, k) => {
        if (k === 'globalAlpha') return alpha;
        if (k === 'arc') return (x: number, y: number, r: number) => arcs.push({ x, y, r, alpha });
        return () => {};
      },
      set: (_t, k, v) => {
        if (k === 'globalAlpha') alpha = v as number;
        return true;
      },
    },
  ) as unknown as CanvasRenderingContext2D;
  return { ctx, arcs };
}

describe('renderSmokeCloud', () => {
  it('draws a full-radius base disc plus 12 puffs that stay within s.r', () => {
    for (const t of [0, 1.3, 7.7]) {
      const { ctx, arcs } = record();
      const s = { id: 'smoke_3', x: 100, y: 200, r: 90, timer: 5 };
      renderSmokeCloud(ctx, s, t);
      expect(arcs.length).toBe(13);
      expect(arcs[0]).toMatchObject({ x: 100, y: 200, r: 90 });
      expect(arcs[0].alpha).toBeGreaterThanOrEqual(0.85);
      for (const p of arcs.slice(1)) {
        expect(Math.hypot(p.x - 100, p.y - 200) + p.r + 6).toBeLessThanOrEqual(90 + 1e-6);
        expect(p.alpha).toBeGreaterThanOrEqual(0.55);
        expect(p.alpha).toBeLessThanOrEqual(0.8);
      }
    }
  });

  it('scales alpha by the fade near expiry', () => {
    const { ctx, arcs } = record();
    renderSmokeCloud(ctx, { id: 'a', x: 0, y: 0, r: 50, timer: 0.75 }, 0);
    expect(arcs[0].alpha).toBeCloseTo(0.425, 5);
  });
});
