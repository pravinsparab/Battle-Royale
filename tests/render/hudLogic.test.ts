import { describe, expect, it } from 'vitest';
import { DrainBar } from '../../src/ui/hud';

describe('DrainBar', () => {
  it('holds the trailing value for 0.35 s after a drop, then falls', () => {
    const bar = new DrainBar();
    bar.set(100);
    bar.set(60);
    bar.update(0.3);
    expect(bar.trailing).toBe(100);
    bar.update(0.2);
    expect(bar.trailing).toBeLessThan(100);
    expect(bar.value).toBe(60);
  });

  it('falls to the value and never below it', () => {
    const bar = new DrainBar(60);
    bar.set(100);
    bar.set(60);
    for (let i = 0; i < 200; i++) bar.update(0.05);
    expect(bar.trailing).toBe(60);
  });

  it('snaps up immediately on heal', () => {
    const bar = new DrainBar();
    bar.set(100);
    bar.set(60);
    bar.update(2);
    bar.set(80);
    expect(bar.trailing).toBe(80);
  });
});
