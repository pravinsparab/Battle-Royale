import { describe, expect, it } from 'vitest';
import { FloatingTextPool } from '../../src/render/floatingText';

describe('FloatingTextPool', () => {
  it('expires a text after 0.7 s', () => {
    const p = new FloatingTextPool();
    p.spawn('12', 0, 0, '#fff');
    p.update(0.69);
    expect(p.count).toBe(1);
    p.update(0.02);
    expect(p.count).toBe(0);
  });

  it('rises 40 units over its life', () => {
    const p = new FloatingTextPool();
    p.spawn('12', 5, 100, '#fff');
    expect(p.yOf(0)).toBe(100);
    p.update(0.35);
    expect(p.yOf(0)).toBeCloseTo(80, 5);
    p.update(0.34);
    expect(p.yOf(0)).toBeCloseTo(100 - 40 * (0.69 / 0.7), 5);
  });

  it('caps at 48, dropping the oldest', () => {
    const p = new FloatingTextPool();
    for (let i = 0; i < 50; i++) p.spawn(String(i), i, 0, '#fff');
    expect(p.count).toBe(48);
    expect(p.textOf(0)).toBe('2');
  });

  it('clear empties', () => {
    const p = new FloatingTextPool();
    p.spawn('1', 0, 0, '#fff');
    p.clear();
    expect(p.count).toBe(0);
  });
});
