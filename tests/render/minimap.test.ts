import { describe, expect, it } from 'vitest';
import { zoneChanged } from '../../src/render/minimapRenderer';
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
