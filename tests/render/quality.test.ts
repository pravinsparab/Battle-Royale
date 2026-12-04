import { describe, expect, it } from 'vitest';
import { isDuskMatch, QualityGovernor, QUALITY_PRESETS } from '../../src/render/quality';

function feed(g: QualityGovernor, n: number, ms: number): void {
  for (let i = 0; i < n; i++) g.recordFrame(ms);
}

describe('QualityGovernor', () => {
  it('drops one level after 3 s averaging > 20 ms', () => {
    const g = new QualityGovernor('high', true);
    feed(g, 130, 25);
    expect(g.quality).toBe('medium');
  });
  it('does not drop when average <= 20 ms', () => {
    const g = new QualityGovernor('high', true);
    feed(g, 200, 19);
    expect(g.quality).toBe('high');
  });
  it('ignores backgrounded frames > 250 ms', () => {
    const g = new QualityGovernor('high', true);
    g.recordFrame(4000);
    feed(g, 100, 16);
    expect(g.quality).toBe('high');
  });
  it('never drops below low and never raises', () => {
    const g = new QualityGovernor('low', true);
    feed(g, 300, 40);
    expect(g.quality).toBe('low');
  });
  it('autoAdjust false never changes', () => {
    const g = new QualityGovernor('high', false);
    feed(g, 400, 40);
    expect(g.quality).toBe('high');
  });
  it('window resets after a downgrade', () => {
    const g = new QualityGovernor('high', true);
    feed(g, 130, 25);
    expect(g.quality).toBe('medium');
    feed(g, 10, 25);
    expect(g.quality).toBe('medium');
  });
  it('presets match spec', () => {
    expect(QUALITY_PRESETS.low.maxParticles).toBe(300);
    expect(QUALITY_PRESETS.high.duskVariant).toBe(true);
    expect(QUALITY_PRESETS.medium.postFx).toBe(true);
  });
});

describe('isDuskMatch', () => {
  it('is true only for seeds divisible by 4 on a dusk-enabled preset', () => {
    expect(isDuskMatch(8, QUALITY_PRESETS.high)).toBe(true);
    expect(isDuskMatch(9, QUALITY_PRESETS.high)).toBe(false);
    expect(isDuskMatch(8, QUALITY_PRESETS.medium)).toBe(false);
  });
});

describe('QUALITY_PRESETS ground detail', () => {
  it('Low skips per-frame ground detail (it has no chunk cache); Medium/High bake it', () => {
    expect(QUALITY_PRESETS.low.groundDetail).toBe(false);
    expect(QUALITY_PRESETS.medium.groundDetail).toBe(true);
    expect(QUALITY_PRESETS.high.groundDetail).toBe(true);
  });
});
