import { describe, expect, it } from 'vitest';
import { renderWaterAnimation } from '../../src/render/worldRenderer';
import type { MapData } from '../../src/sim/types';

function run(bridges: unknown[]) {
  const log: string[] = [];
  let dashed = false;
  const stack: boolean[] = [];
  const dashAtArc: boolean[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (_t, k: string) => {
      if (k === 'save') return () => { stack.push(dashed); };
      if (k === 'restore') return () => { dashed = stack.pop() ?? false; };
      if (k === 'setLineDash') return (a: number[]) => { dashed = a.length > 0; };
      if (k === 'arc') return () => { dashAtArc.push(dashed); };
      return () => { log.push(k); };
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  const map = {
    bridges,
    waterZones: [
      { shape: 'line', x: 100, y: 100, x2: 300, y2: 100, r: 30 },
      { shape: 'circle', x: 200, y: 200, r: 40 },
    ],
  } as unknown as MapData;
  renderWaterAnimation(ctx, map, 0, 0, 1000, 1000, 1);
  return { log, dashAtArc };
}

describe('renderWaterAnimation', () => {
  it('does not leak the river dash into a later pond ripple', () => {
    // Foam arc is dashed by design; the ripple arc (drawn last) must not inherit a dash.
    expect(run([]).dashAtArc.at(-1)).toBe(false);
  });
  it('clips out bridges only when bridges exist', () => {
    expect(run([{ x: 150, y: 80, w: 60, h: 40, horizontal: true }]).log).toContain('clip');
    expect(run([]).log).not.toContain('clip');
  });
});
