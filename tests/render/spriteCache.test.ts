import { describe, expect, it } from 'vitest';
import { SpriteCache, type CanvasFactory } from '../../src/render/spriteCache';

function makeFactory() {
  const calls = { n: 0 };
  const stubCtx = {
    fillStyle: '' as unknown,
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    fillRect() {},
    beginPath() {},
    moveTo() {},
    bezierCurveTo() {},
    stroke() {},
  };
  const factory = ((w: number, h: number) => {
    calls.n++;
    return { width: w, height: h, getContext: () => stubCtx };
  }) as unknown as CanvasFactory;
  return { factory, calls };
}

describe('SpriteCache', () => {
  it('same args return same instance; factory called once', () => {
    const { factory, calls } = makeFactory();
    const c = new SpriteCache(factory);
    const a = c.getTrail('#f00', 24, 3);
    const b = c.getTrail('#f00', 24, 3);
    expect(a).toBe(b);
    expect(calls.n).toBe(1);
    expect(c.getGlow('#f00', 10)).toBe(c.getGlow('#f00', 10));
    expect(calls.n).toBe(2);
  });
  it('different colour creates a new sprite', () => {
    const { factory } = makeFactory();
    const c = new SpriteCache(factory);
    expect(c.getTrail('#f00', 24, 3)).not.toBe(c.getTrail('#0f0', 24, 3));
    expect(c.size).toBe(2);
  });
  it('clear resets size to 0', () => {
    const { factory } = makeFactory();
    const c = new SpriteCache(factory);
    c.getGlow('#fff', 8);
    expect(c.size).toBe(1);
    c.clear();
    expect(c.size).toBe(0);
  });
});

describe('SpriteCache caustic tile', () => {
  it('getCausticTile is cached (factory called once)', () => {
    const { factory, calls } = makeFactory();
    const c = new SpriteCache(factory);
    const a = c.getCausticTile();
    expect(c.getCausticTile()).toBe(a);
    expect(calls.n).toBe(1);
  });
});
