import { describe, expect, it } from 'vitest';
import { bakeMapThumbnail, zoneChanged } from '../../src/render/minimapRenderer';
import { generateWorld } from '../../src/sim/mapGen';
import type { StormState } from '../../src/sim/types';

const storm = (nextX: number, nextY: number, nextR: number) => ({ nextX, nextY, nextR }) as unknown as StormState;

describe('zoneChanged', () => {
  it('is false with no previous zone', () => {
    expect(zoneChanged(null, storm(100, 100, 500))).toBe(false);
  });

  it('is false for the same next circle', () => {
    expect(zoneChanged({ nextX: 100, nextY: 100, nextR: 500 }, storm(100, 100, 500))).toBe(false);
  });

  it('is true when nextR differs by more than 1', () => {
    expect(zoneChanged({ nextX: 100, nextY: 100, nextR: 500 }, storm(100, 100, 498))).toBe(true);
  });

  it('is true when the next centre moves', () => {
    expect(zoneChanged({ nextX: 100, nextY: 100, nextR: 500 }, storm(140, 100, 500))).toBe(true);
  });
});

describe('bakeMapThumbnail', () => {
  it('bakes the real map into a size×size canvas from the factory', () => {
    const calls: string[] = [];
    const ctx = new Proxy(
      {},
      {
        get: (_t, prop) => {
          if (prop === 'canvas') return undefined;
          return (..._args: unknown[]) => {
            calls.push(String(prop));
          };
        },
        set: () => true,
      },
    );
    let made: { width: number; height: number } | null = null;
    const factory = (w: number, h: number) => {
      made = { width: w, height: h, getContext: () => ctx } as never;
      return made as never;
    };
    const map = generateWorld(1337, 'desert').map;
    const out = bakeMapThumbnail(map, 96, factory);
    expect(out).toBe(made);
    expect(made!.width).toBe(96);
    expect(made!.height).toBe(96);
    expect(calls.filter((c) => c === 'fillRect').length).toBeGreaterThan(map.walls.length);
  });
});
