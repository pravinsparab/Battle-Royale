import { describe, expect, it } from 'vitest';
import { Camera } from '../../src/render/camera';

type Mat = [number, number, number, number, number, number]; // a b c d e f

function mul(m: Mat, n: Mat): Mat {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

function recordingCtx() {
  let m: Mat = [1, 0, 0, 1, 0, 0];
  const ctx = {
    translate(x: number, y: number) {
      m = mul(m, [1, 0, 0, 1, x, y]);
    },
    rotate(a: number) {
      m = mul(m, [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]);
    },
    scale(sx: number, sy: number) {
      m = mul(m, [sx, 0, 0, sy, 0, 0]);
    },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, matrix: () => m };
}

describe('Camera', () => {
  it('screenToWorld at zoom 1 / rotation 0 maps centre and corner', () => {
    const cam = new Camera();
    cam.snapTo(1000, 800);
    expect(cam.screenToWorld(400, 300, 800, 600)).toEqual({ x: 1000, y: 800 });
    const c = cam.screenToWorld(0, 0, 800, 600);
    expect(c.x).toBeCloseTo(600);
    expect(c.y).toBeCloseTo(500);
  });

  it('screenToWorld honours zoom', () => {
    const cam = new Camera();
    cam.snapTo(1000, 800);
    cam.zoom = 2;
    const p = cam.screenToWorld(400 + 100, 300, 800, 600);
    expect(p.x).toBeCloseTo(1050);
    expect(p.y).toBeCloseTo(800);
  });

  it('screenToWorld inverts applyTransform with rotation and zoom', () => {
    const cam = new Camera();
    cam.snapTo(1234, 567);
    cam.zoom = 1.5;
    cam.rotation = 0.1;
    const { ctx, matrix } = recordingCtx();
    cam.applyTransform(ctx, 800, 600);
    const m = matrix();
    for (const [wx, wy] of [
      [1200, 500],
      [1300, 640],
      [1000, 700],
    ]) {
      const sx = m[0] * wx + m[2] * wy + m[4];
      const sy = m[1] * wx + m[3] * wy + m[5];
      const back = cam.screenToWorld(sx, sy, 800, 600);
      expect(back.x).toBeCloseTo(wx, 6);
      expect(back.y).toBeCloseTo(wy, 6);
    }
  });

  it('zoom lerps to target within 1 s', () => {
    const cam = new Camera();
    cam.zoom = 0.6;
    cam.targetZoom = 1;
    for (let i = 0; i < 60; i++) cam.update(cam.x, cam.y, 0, 0, 1 / 60);
    expect(Math.abs(cam.zoom - 1)).toBeLessThan(0.01);
  });

  it('rotation is 0 when trauma is 0', () => {
    const cam = new Camera();
    cam.update(cam.x, cam.y, 0, 0, 0.016);
    expect(cam.rotation).toBe(0);
  });

  it('pulseZoom offsets zoom temporarily and decays', () => {
    const cam = new Camera();
    cam.pulseZoom(-0.06, 0.25);
    cam.update(cam.x, cam.y, 0, 0, 0.01);
    expect(cam.effectiveZoom).toBeLessThan(1);
    for (let i = 0; i < 30; i++) cam.update(cam.x, cam.y, 0, 0, 0.016);
    expect(cam.effectiveZoom).toBeCloseTo(1, 5);
  });

  it('addKick biases shake opposite to the shot angle', () => {
    const cam = new Camera();
    cam.snapTo(0, 0);
    cam.addKick(0, 0.5); // shooting toward +X → camera kicks toward -X
    cam.update(0, 0, 0, 0, 0.001);
    expect(cam.renderX).toBeLessThan(0);
  });

  it('worldToScreen is the inverse of screenToWorld', () => {
    const cam = new Camera();
    cam.snapTo(900, 400);
    cam.zoom = 1.3;
    cam.rotation = -0.07;
    const s = cam.worldToScreen(1000, 520, 800, 600);
    const w = cam.screenToWorld(s.x, s.y, 800, 600);
    expect(w.x).toBeCloseTo(1000, 6);
    expect(w.y).toBeCloseTo(520, 6);
  });
});
