import { describe, expect, it } from 'vitest';
import { drawHeldItemInHands } from '../../src/render/itemIcons';
import { getHandPose, type HeldKind, type PoseInput } from '../../src/render/handPoses';
import type { GunId } from '../../src/sim/constants';

type Call = { op: string; fill: string; args: unknown[] };

function recorder(): { ctx: CanvasRenderingContext2D; calls: Call[] } {
  const calls: Call[] = [];
  const state: Record<string, unknown> = { fillStyle: '' };
  const ctx = new Proxy(state, {
    get: (t, k) => {
      if (typeof k === 'string' && k in t) return t[k];
      return (...args: unknown[]) => calls.push({ op: String(k), fill: String(t.fillStyle), args });
    },
    set: (t, k, v) => {
      t[k as string] = v;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

const base: PoseInput = { recoil: 0, reloadProgress: null, throwT: 0, healProgress: null, walkPhase: 0, speed01: 0 };

function draw(kind: HeldKind, gun: GunId | null, pose = getHandPose(kind, base), reload: number | null = null) {
  const r = recorder();
  drawHeldItemInHands(r.ctx, kind, gun, 'frag', '#ff00ff', pose, reload, 'energy');
  return r.calls;
}

describe('held item polish', () => {
  it('grenade is drawn after (on top of) the hands', () => {
    const calls = draw('throwable', null);
    const lastHand = calls.map((c) => c.op === 'fill' && c.fill === '#ff00ff').lastIndexOf(true);
    const grenade = calls.findIndex((c) => c.op === 'fill' && c.fill === '#16a34a');
    expect(grenade).toBeGreaterThan(lastHand);
  });

  it('med kit follows the hands', () => {
    const p0 = getHandPose('med', base);
    const p1 = { ...p0, front: { x: p0.front.x + 4, y: p0.front.y + 4 }, back: { x: p0.back.x + 4, y: p0.back.y + 4 } };
    const kit = (cs: Call[]) => cs.find((c) => c.op === 'fillRect' && c.fill === '#f8fafc')!.args as number[];
    const a = kit(draw('med', null, p0));
    const b = kit(draw('med', null, p1));
    expect(b[0] - a[0]).toBeCloseTo(4, 5);
    expect(b[1] - a[1]).toBeCloseTo(4, 5);
  });

  it('AR reload hides the body mag while the dropping mag shows in mag colour', () => {
    const magFills = (cs: Call[]) => cs.filter((c) => c.op === 'fillRect' && c.fill === '#f59e0b').length;
    expect(magFills(draw('ar', 'ar'))).toBe(1);
    const reloadPose = getHandPose('ar', { ...base, reloadProgress: 0.2 });
    expect(magFills(draw('ar', 'ar', reloadPose, 0.2))).toBe(1);
    // SMG mag is slate, and the drop uses it too (no amber).
    const smgPose = getHandPose('smg', { ...base, reloadProgress: 0.2 });
    const smg = draw('smg', 'smg', smgPose, 0.2);
    expect(magFills(smg)).toBe(0);
  });
});
