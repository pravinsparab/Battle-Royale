import { describe, expect, it } from 'vitest';
import { DECAL_TTL, TransientDecals } from '../../src/render/decals';

describe('TransientDecals', () => {
  it('expires a tombstone after 20 s', () => {
    const d = new TransientDecals();
    d.add('tombstone', 0, 0, '#f00');
    d.update(19.9);
    expect(d.count).toBe(1);
    d.update(0.2);
    expect(d.count).toBe(0);
    expect(DECAL_TTL.tombstone).toBe(20);
  });

  it('expires a scorch after 30 s', () => {
    const d = new TransientDecals();
    d.add('scorch', 0, 0, '#000');
    d.update(29.9);
    expect(d.count).toBe(1);
    d.update(0.2);
    expect(d.count).toBe(0);
  });

  it('caps at 64 decals, dropping the oldest', () => {
    const d = new TransientDecals();
    for (let i = 0; i < 70; i++) d.add('tombstone', i, 0, '#fff');
    expect(d.count).toBe(64);
  });

  it('clear empties', () => {
    const d = new TransientDecals();
    d.add('scorch', 1, 1, '#fff');
    d.clear();
    expect(d.count).toBe(0);
  });
});
