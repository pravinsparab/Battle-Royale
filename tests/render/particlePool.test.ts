import { describe, expect, it } from 'vitest';
import { ParticlePool } from '../../src/render/particlePool';

const base = { x: 0, y: 0, vx: 0, vy: 0, size: 2, color: '#fff', life: 1 };

function collect(pool: ParticlePool) {
  const out: { x: number; y: number; alpha: number }[] = [];
  pool.forEach((x, y, _s, alpha) => out.push({ x, y, alpha }));
  return out;
}

describe('ParticlePool', () => {
  it('spawn increments count', () => {
    const p = new ParticlePool(10);
    p.spawn(base);
    p.spawn(base);
    expect(p.count).toBe(2);
  });

  it('update integrates position', () => {
    const p = new ParticlePool(10);
    p.spawn({ ...base, vx: 100, drag: 1 });
    p.update(0.1);
    expect(collect(p)[0].x).toBeCloseTo(10, 4);
  });

  it('drag reduces speed', () => {
    const p = new ParticlePool(10);
    p.spawn({ ...base, vx: 100, drag: 0.5, life: 5 });
    p.update(1); // moves with initial speed, then v halves
    const x1 = collect(p)[0].x;
    p.update(1); // moves with halved speed (50)
    const x2 = collect(p)[0].x;
    expect(x2 - x1).toBeCloseTo(50, 3);
  });

  it('expired particles are removed', () => {
    const p = new ParticlePool(10);
    p.spawn({ ...base, life: 0.1 });
    p.update(0.2);
    expect(p.count).toBe(0);
  });

  it('overflow overwrites oldest', () => {
    const p = new ParticlePool(3);
    for (let i = 1; i <= 4; i++) p.spawn({ ...base, x: i });
    expect(p.count).toBe(3);
    expect(collect(p).map((e) => e.x).sort()).toEqual([2, 3, 4]);
  });

  it('overflow overwrites oldest even after swap-removes', () => {
    const p = new ParticlePool(3);
    p.spawn({ ...base, x: 1, life: 1 }); // A
    p.spawn({ ...base, x: 2, life: 0.15 }); // B
    p.spawn({ ...base, x: 3, life: 0.05 }); // C
    p.spawn({ ...base, x: 4, life: 1 }); // D overflows, evicts A
    p.update(0.1); // C expires
    p.spawn({ ...base, x: 5, life: 1 }); // Y
    p.update(0.1); // B expires, Y swap-moves
    p.spawn({ ...base, x: 6, life: 1 }); // Z
    p.spawn({ ...base, x: 7, life: 1 }); // W overflows, must evict D (oldest)
    expect(p.count).toBe(3);
    const xs = collect(p).map((e) => Math.round(e.x)).sort((a, b) => a - b);
    expect(xs).toEqual([5, 6, 7]);
  });

  it('alpha = life/maxLife', () => {
    const p = new ParticlePool(10);
    p.spawn({ ...base, life: 1 });
    p.update(0.25);
    expect(collect(p)[0].alpha).toBeCloseTo(0.75, 5);
  });

  it('clear empties', () => {
    const p = new ParticlePool(10);
    p.spawn(base);
    p.clear();
    expect(p.count).toBe(0);
  });
});
