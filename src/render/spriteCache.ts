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
}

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
}
