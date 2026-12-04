import { SeededRng } from '../sim/rng';

export type CanvasFactory = (w: number, h: number) => HTMLCanvasElement | OffscreenCanvas;

export const defaultCanvasFactory: CanvasFactory = (w, h) => {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};

/** Minimal 2D context surface shared by HTMLCanvasElement and OffscreenCanvas contexts. */
interface SpriteCtx {
  fillStyle: string | CanvasGradient | CanvasPattern;
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): CanvasGradient;
  createRadialGradient(
    x0: number, y0: number, r0: number, x1: number, y1: number, r1: number,
  ): CanvasGradient;
  fillRect(x: number, y: number, w: number, h: number): void;
  strokeStyle?: string | CanvasGradient | CanvasPattern;
  lineWidth?: number;
  lineCap?: CanvasLineCap;
  beginPath?(): void;
  moveTo?(x: number, y: number): void;
  bezierCurveTo?(a: number, b: number, c: number, d: number, e: number, f: number): void;
  stroke?(): void;
}

const CAUSTIC_SIZE = 128;

export class SpriteCache {
  private readonly sprites = new Map<string, CanvasImageSource>();

  constructor(private readonly factory: CanvasFactory = defaultCanvasFactory) {}

  get size(): number {
    return this.sprites.size;
  }

  clear(): void {
    this.sprites.clear();
  }

  /** Horizontal trail pointing +X: transparent at x=0 to colour at the head (right edge). */
  getTrail(color: string, length: number, width: number): CanvasImageSource {
    const key = `trail|${color}|${length}|${width}`;
    let s = this.sprites.get(key);
    if (!s) {
      const w = Math.max(1, Math.ceil(length));
      const h = Math.max(1, Math.ceil(width));
      const canvas = this.factory(w, h);
      const ctx = canvas.getContext('2d') as SpriteCtx | null;
      if (ctx) {
        const grad = ctx.createLinearGradient(0, 0, w, 0);
        grad.addColorStop(0, 'rgba(255,255,255,0)');
        grad.addColorStop(1, color);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      }
      s = canvas;
      this.sprites.set(key, s);
    }
    return s;
  }

  /** Radial glow: colour at centre fading to transparent at the radius. */
  getGlow(color: string, radius: number): CanvasImageSource {
    const key = `glow|${color}|${radius}`;
    let s = this.sprites.get(key);
    if (!s) {
      const d = Math.max(1, Math.ceil(radius * 2));
      const canvas = this.factory(d, d);
      const ctx = canvas.getContext('2d') as SpriteCtx | null;
      if (ctx) {
        const grad = ctx.createRadialGradient(d / 2, d / 2, 0, d / 2, d / 2, d / 2);
        grad.addColorStop(0, color);
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, d, d);
      }
      s = canvas;
      this.sprites.set(key, s);
    }
    return s;
  }

  /** Seamlessly tiling 128x128 tile of soft white curved strokes (water caustics). */
  getCausticTile(): CanvasImageSource {
    const key = 'caustic';
    let s = this.sprites.get(key);
    if (!s) {
      const canvas = this.factory(CAUSTIC_SIZE, CAUSTIC_SIZE);
      const ctx = canvas.getContext('2d') as SpriteCtx | null;
      if (ctx && ctx.beginPath && ctx.moveTo && ctx.bezierCurveTo && ctx.stroke) {
        const rng = new SeededRng(1234);
        ctx.strokeStyle = 'rgba(255,255,255,0.12)';
        ctx.lineCap = 'round';
        for (let i = 0; i < 14; i++) {
          const x = rng.range(0, CAUSTIC_SIZE);
          const y = rng.range(0, CAUSTIC_SIZE);
          const len = rng.range(18, 40);
          const a = rng.range(0, Math.PI * 2);
          const bend = rng.range(-14, 14);
          const ex = Math.cos(a) * len;
          const ey = Math.sin(a) * len;
          ctx.lineWidth = rng.range(1.5, 3);
          // Draw wrapped copies so the tile repeats without seams.
          for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
              const ox = x + dx * CAUSTIC_SIZE;
              const oy = y + dy * CAUSTIC_SIZE;
              ctx.beginPath();
              ctx.moveTo(ox, oy);
              ctx.bezierCurveTo(ox + ex * 0.3 - ey * bend / len, oy + ey * 0.3 + ex * bend / len,
                ox + ex * 0.7 + ey * bend / len, oy + ey * 0.7 - ex * bend / len, ox + ex, oy + ey);
              ctx.stroke();
            }
          }
        }
      }
      s = canvas;
      this.sprites.set(key, s);
    }
    return s;
  }
}
