import { describe, expect, it } from 'vitest';
import { drawHeldItemInHands } from '../../src/render/itemIcons';
import { getHandPose } from '../../src/render/handPoses';

function fills(id: 'energy' | 'painkiller'): string[] {
  const seen: string[] = [];
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    get: (t, k) => (k in t ? t[k] : () => undefined),
    set: (t, k, v) => {
      if (k === 'fillStyle') seen.push(String(v));
      t[k] = v;
      return true;
    },
  });
  const pose = getHandPose('booster', { recoil: 0, reloadProgress: null, throwT: 0, healProgress: null, walkPhase: 0, speed01: 0 });
  drawHeldItemInHands(ctx as unknown as CanvasRenderingContext2D, 'booster', null, 'frag', '#fff', pose, null, id);
  return seen;
}

describe('held booster colour', () => {
  it('painkiller is orange, energy is blue', () => {
    expect(fills('painkiller')).toContain('#f97316');
    expect(fills('energy')).toContain('#0ea5e9');
    expect(fills('energy')).not.toContain('#f97316');
  });
});
