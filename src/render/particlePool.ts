export const SHAPE_CIRCLE = 0;
export const SHAPE_RECT = 1;

export interface ParticleSpawn {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  /** Per-second velocity multiplier (default 0.006, about the old 0.92 per 60fps frame). */
  drag?: number;
  shape?: 0 | 1;
  rot?: number;
  vrot?: number;
  additive?: boolean;
}

const DEFAULT_DRAG = 0.006;

export type ParticleVisit = (
  x: number,
  y: number,
  size: number,
  alpha: number,
  color: string,
  shape: number,
  rot: number,
  additive: boolean,
) => void;

/** Struct-of-arrays particle pool: fixed capacity, swap-remove, oldest-overwrite on overflow. */
export class ParticlePool {
  private cap = 0;
  private n = 0;
  private seqCounter = 0; // monotonically increasing spawn order
  private px = new Float32Array(0);
  private py = new Float32Array(0);
  private vx = new Float32Array(0);
  private vy = new Float32Array(0);
  private size = new Float32Array(0);
  private life = new Float32Array(0);
  private maxLife = new Float32Array(0);
  private drag = new Float32Array(0);
  private rot = new Float32Array(0);
  private vrot = new Float32Array(0);
  private seq = new Float64Array(0);
  private shape = new Uint8Array(0);
  private additive = new Uint8Array(0);
  private color: string[] = [];
  private batches = new Map<string, number[]>();

  constructor(capacity: number) {
    this.alloc(capacity, null);
  }

  get count(): number {
    return this.n;
  }

  get capacity(): number {
    return this.cap;
  }

  setCapacity(n: number): void {
    const next = Math.max(1, Math.floor(n));
    if (next === this.cap) return;
    this.alloc(next, this);
  }

  private alloc(capacity: number, old: ParticlePool | null): void {
    const cap = Math.max(1, Math.floor(capacity));
    const f = () => new Float32Array(cap);
    const prev = old
      ? {
          n: old.n,
          px: old.px, py: old.py, vx: old.vx, vy: old.vy, size: old.size, life: old.life,
          maxLife: old.maxLife, drag: old.drag, rot: old.rot, vrot: old.vrot,
          seq: old.seq, shape: old.shape, additive: old.additive, color: old.color,
        }
      : null;
    this.cap = cap;
    this.px = f(); this.py = f(); this.vx = f(); this.vy = f(); this.size = f(); this.life = f();
    this.maxLife = f(); this.drag = f(); this.rot = f(); this.vrot = f();
    this.seq = new Float64Array(cap);
    this.shape = new Uint8Array(cap);
    this.additive = new Uint8Array(cap);
    this.color = new Array<string>(cap).fill('');
    this.n = 0;
    if (prev) {
      // Keep the most recently stored particles that fit.
      const keep = Math.min(prev.n, cap);
      for (let i = 0; i < keep; i++) {
        this.px[i] = prev.px[i]; this.py[i] = prev.py[i];
        this.vx[i] = prev.vx[i]; this.vy[i] = prev.vy[i];
        this.size[i] = prev.size[i]; this.life[i] = prev.life[i]; this.maxLife[i] = prev.maxLife[i];
        this.drag[i] = prev.drag[i]; this.rot[i] = prev.rot[i]; this.vrot[i] = prev.vrot[i];
        this.seq[i] = prev.seq[i]; this.shape[i] = prev.shape[i]; this.additive[i] = prev.additive[i]; this.color[i] = prev.color[i];
      }
      this.n = keep;
    }
  }

  spawn(p: ParticleSpawn): void {
    let i: number;
    if (this.n < this.cap) {
      i = this.n++;
    } else {
      // Full: overwrite the oldest particle (smallest spawn sequence).
      i = 0;
      let best = this.seq[0];
      for (let j = 1; j < this.n; j++) {
        if (this.seq[j] < best) {
          best = this.seq[j];
          i = j;
        }
      }
    }
    this.seq[i] = this.seqCounter++;
    this.px[i] = p.x;
    this.py[i] = p.y;
    this.vx[i] = p.vx;
    this.vy[i] = p.vy;
    this.size[i] = p.size;
    this.life[i] = p.life;
    this.maxLife[i] = p.life;
    this.drag[i] = p.drag ?? DEFAULT_DRAG;
    this.rot[i] = p.rot ?? 0;
    this.vrot[i] = p.vrot ?? 0;
    this.shape[i] = p.shape ?? SHAPE_CIRCLE;
    this.additive[i] = p.additive ? 1 : 0;
    this.color[i] = p.color;
  }

  update(dt: number): void {
    for (let i = this.n - 1; i >= 0; i--) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.removeAt(i);
        continue;
      }
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      this.rot[i] += this.vrot[i] * dt;
      const d = this.drag[i] === 1 ? 1 : Math.pow(this.drag[i], dt);
      this.vx[i] *= d;
      this.vy[i] *= d;
    }
  }

  private removeAt(i: number): void {
    const last = --this.n;
    if (i !== last) {
      this.px[i] = this.px[last]; this.py[i] = this.py[last];
      this.vx[i] = this.vx[last]; this.vy[i] = this.vy[last];
      this.size[i] = this.size[last]; this.life[i] = this.life[last]; this.maxLife[i] = this.maxLife[last];
      this.drag[i] = this.drag[last]; this.rot[i] = this.rot[last]; this.vrot[i] = this.vrot[last];
      this.seq[i] = this.seq[last]; this.shape[i] = this.shape[last]; this.additive[i] = this.additive[last]; this.color[i] = this.color[last];
    }
    this.color[last] = '';
  }

  forEach(cb: ParticleVisit): void {
    for (let i = 0; i < this.n; i++) {
      cb(
        this.px[i], this.py[i], this.size[i], this.life[i] / this.maxLife[i],
        this.color[i], this.shape[i], this.rot[i], this.additive[i] === 1,
      );
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    if (this.n === 0) return;
    const batches = this.batches;
    for (const arr of batches.values()) arr.length = 0;
    for (let i = 0; i < this.n; i++) {
      const bucket = Math.max(1, Math.round((this.life[i] / this.maxLife[i]) * 4));
      const key = `${this.additive[i]}|${bucket}|${this.color[i]}`;
      let arr = batches.get(key);
      if (!arr) {
        arr = [];
        batches.set(key, arr);
      }
      arr.push(i);
    }

    const prevAlpha = ctx.globalAlpha;
    const prevOp = ctx.globalCompositeOperation;
    for (const [key, arr] of batches) {
      if (arr.length === 0) {
        batches.delete(key); // drop stale keys so the map doesn't grow unbounded
        continue;
      }
      const first = arr[0];
      ctx.globalCompositeOperation = this.additive[first] ? 'lighter' : 'source-over';
      ctx.globalAlpha = Math.max(1, Math.round((this.life[first] / this.maxLife[first]) * 4)) / 4;
      ctx.fillStyle = this.color[first];
      ctx.beginPath();
      for (const i of arr) {
        const x = this.px[i];
        const y = this.py[i];
        const s = this.size[i];
        if (this.shape[i] === SHAPE_RECT) {
          const c = Math.cos(this.rot[i]) * s;
          const sn = Math.sin(this.rot[i]) * s;
          // Square of half-extent s, rotated by rot.
          ctx.moveTo(x - c + sn, y - sn - c);
          ctx.lineTo(x + c + sn, y + sn - c);
          ctx.lineTo(x + c - sn, y + sn + c);
          ctx.lineTo(x - c - sn, y - sn + c);
          ctx.closePath();
        } else {
          ctx.moveTo(x + s, y);
          ctx.arc(x, y, s, 0, Math.PI * 2);
        }
      }
      ctx.fill();
    }
    ctx.globalAlpha = prevAlpha;
    ctx.globalCompositeOperation = prevOp;
  }

  clear(): void {
    this.n = 0;
  }
}
