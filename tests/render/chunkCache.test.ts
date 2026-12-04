import { describe, expect, it, vi } from 'vitest';
import { LruCache, WorldChunkCache, visibleChunks } from '../../src/render/chunkCache';

const keys = (r: { key: string }[]) => r.map((c) => c.key);

describe('visibleChunks', () => {
  it('returns the 4 chunks covering a 600px view', () => {
    expect(keys(visibleChunks(0, 0, 600, 600))).toEqual(['0,0', '1,0', '0,1', '1,1']);
  });
  it('clamps negative and oversized bounds', () => {
    expect(keys(visibleChunks(-500, -500, 100, 100))).toEqual(['0,0']);
    expect(keys(visibleChunks(3100, 3100, 9999, 9999))).toEqual(['6,6']);
  });
  it('returns nothing when fully outside the world', () => {
    expect(visibleChunks(4000, 4000, 5000, 5000)).toEqual([]);
  });
});

describe('LruCache', () => {
  it('evicts least recently used and calls onEvict; get refreshes recency', () => {
    const evicted: number[] = [];
    const c = new LruCache<number>(2, (v) => evicted.push(v));
    c.set('a', 1);
    c.set('b', 2);
    expect(c.get('a')).toBe(1);
    c.set('c', 3);
    expect(evicted).toEqual([2]);
    expect(c.get('b')).toBeUndefined();
    expect(c.size).toBe(2);
    c.clear();
    expect(c.size).toBe(0);
  });
});

function makeCache() {
  const draws: unknown[][] = [];
  const sizes: number[] = [];
  const factory = (w: number) => {
    sizes.push(w);
    return {
      getContext: () => ({ scale() {}, translate() {} }),
    } as unknown as HTMLCanvasElement;
  };
  const bake = vi.fn();
  const cache = new WorldChunkCache(factory, bake);
  const ctx = { drawImage: (...a: unknown[]) => draws.push(a) } as unknown as CanvasRenderingContext2D;
  return { cache, bake, ctx, draws, sizes };
}

describe('WorldChunkCache', () => {
  it('bakes once per chunk and then hits', () => {
    const { cache, bake, ctx, draws } = makeCache();
    cache.setContext('s1_river', 1);
    cache.draw(ctx, 0, 0, 600, 600);
    cache.draw(ctx, 0, 0, 600, 600);
    expect(bake).toHaveBeenCalledTimes(4);
    expect(cache.misses).toBe(4);
    expect(cache.hits).toBe(4);
    expect(draws).toHaveLength(8);
    expect(draws[0].slice(1)).toEqual([0, 0, 512, 512]);
  });
  it('re-bakes when map key changes', () => {
    const { cache, bake, ctx } = makeCache();
    cache.setContext('s1_river', 1);
    cache.draw(ctx, 0, 0, 100, 100);
    cache.setContext('s2_desert', 1);
    cache.draw(ctx, 0, 0, 100, 100);
    expect(bake).toHaveBeenCalledTimes(2);
  });
  it('re-bakes when scale changes, and uses scaled canvas size', () => {
    const { cache, bake, ctx, sizes } = makeCache();
    cache.setContext('s1_river', 1);
    cache.draw(ctx, 0, 0, 100, 100);
    cache.setContext('s1_river', 1.5);
    cache.draw(ctx, 0, 0, 100, 100);
    expect(bake).toHaveBeenCalledTimes(2);
    expect(sizes).toEqual([512, 768]);
  });
  it('same context does not clear', () => {
    const { cache, bake, ctx } = makeCache();
    cache.setContext('a', 1);
    cache.draw(ctx, 0, 0, 100, 100);
    cache.setContext('a', 1);
    cache.draw(ctx, 0, 0, 100, 100);
    expect(bake).toHaveBeenCalledTimes(1);
  });
});

describe('WorldChunkCache capacity growth', () => {
  it('a view spanning 20 chunks does not thrash a 16-entry cache', () => {
    const factory = () =>
      ({ width: 1, height: 1, getContext: () => ({ scale() {}, translate() {} }) }) as unknown as HTMLCanvasElement;
    const cache = new WorldChunkCache(factory, () => {}, 16);
    const ctx = { drawImage() {} } as unknown as CanvasRenderingContext2D;
    // 5 x 4 = 20 chunks
    cache.setContext('m', 1);
    cache.draw(ctx, 0, 0, 2559, 2047);
    cache.draw(ctx, 0, 0, 2559, 2047);
    expect(cache.misses).toBe(20);
    expect(cache.hits).toBe(20);
  });
});
