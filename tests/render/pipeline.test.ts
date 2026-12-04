import { describe, it, expect } from 'vitest';
import { RenderPipeline, FrameStats, type RenderFrame, type RenderLayer } from '../../src/render/pipeline';

function makeFrame(log: string[]): RenderFrame {
  const ctx = {
    save: () => log.push('save'),
    restore: () => log.push('restore'),
  } as unknown as CanvasRenderingContext2D;
  return { ctx } as unknown as RenderFrame;
}

describe('RenderPipeline', () => {
  it('draws world layers inside one save/restore, in order, before screen layers', () => {
    const log: string[] = [];
    const L = (id: string, space: 'world' | 'screen'): RenderLayer => ({ id, space, draw: () => log.push(id) });
    const p = new RenderPipeline([L('w1', 'world'), L('s1', 'screen'), L('w2', 'world'), L('s2', 'screen')]);
    p.render(makeFrame(log), () => log.push('transform'));
    expect(log).toEqual(['save', 'transform', 'w1', 'w2', 'restore', 's1', 's2']);
    expect(p.layerIds()).toEqual(['w1', 's1', 'w2', 's2']);
  });

  it('skips disabled layers', () => {
    const log: string[] = [];
    const p = new RenderPipeline([
      { id: 'a', space: 'world', enabled: () => false, draw: () => log.push('a') },
      { id: 'b', space: 'screen', enabled: () => true, draw: () => log.push('b') },
    ]);
    p.render(makeFrame(log), () => {});
    expect(log).not.toContain('a');
    expect(log).toContain('b');
  });

  it('restores canvas state if a world layer throws', () => {
    const log: string[] = [];
    const p = new RenderPipeline([{ id: 'x', space: 'world', draw: () => { throw new Error('boom'); } }]);
    expect(() => p.render(makeFrame(log), () => {})).toThrow('boom');
    expect(log).toEqual(['save', 'restore']);
  });
});

describe('FrameStats', () => {
  it('reports ~60 fps for 60 frames of 16.67ms', () => {
    const s = new FrameStats();
    for (let i = 0; i < 60; i++) s.record(16.67);
    expect(Math.abs(s.fps - 60)).toBeLessThan(0.5);
    expect(s.avgMs).toBeCloseTo(16.67, 2);
  });
  it('drops the oldest frame beyond 60', () => {
    const s = new FrameStats();
    s.record(1000);
    for (let i = 0; i < 60; i++) s.record(10);
    expect(s.avgMs).toBeCloseTo(10, 5);
  });
  it('is zero when empty', () => {
    const s = new FrameStats();
    expect(s.fps).toBe(0);
    expect(s.avgMs).toBe(0);
  });
});
