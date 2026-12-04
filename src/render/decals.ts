export type DecalKind = 'tombstone' | 'scorch';

export const DECAL_TTL: Record<DecalKind, number> = { tombstone: 20, scorch: 30 };

const MAX_DECALS = 64;
const FADE_TIME = 2;
const DEFAULT_RADIUS: Record<DecalKind, number> = { tombstone: 14, scorch: 30 };

interface Decal {
  kind: DecalKind;
  x: number;
  y: number;
  color: string;
  radius: number;
  age: number;
}

/** Short-lived ground marks (tombstones, scorch marks) drawn under players. */
export class TransientDecals {
  private decals: Decal[] = [];

  get count(): number {
    return this.decals.length;
  }

  add(kind: DecalKind, x: number, y: number, color: string, radius: number = DEFAULT_RADIUS[kind]): void {
    this.decals.push({ kind, x, y, color, radius, age: 0 });
    if (this.decals.length > MAX_DECALS) this.decals.shift();
  }

  update(dt: number): void {
    for (const d of this.decals) d.age += dt;
    this.decals = this.decals.filter((d) => d.age < DECAL_TTL[d.kind]);
  }

  clear(): void {
    this.decals = [];
  }

  render(ctx: CanvasRenderingContext2D, left: number, top: number, right: number, bottom: number): void {
    for (const d of this.decals) {
      const r = d.radius;
      if (d.x + r < left || d.x - r > right || d.y + r < top || d.y - r > bottom) continue;
      const remaining = DECAL_TTL[d.kind] - d.age;
      const fade = Math.min(1, remaining / FADE_TIME);
      ctx.save();
      ctx.globalAlpha = fade * (d.kind === 'scorch' ? 0.45 : 0.85);
      ctx.translate(d.x, d.y);
      if (d.kind === 'scorch') {
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
        g.addColorStop(0, d.color);
        g.addColorStop(0.6, d.color);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
      } else {
        ctx.fillStyle = '#0f172a';
      }
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      if (d.kind === 'tombstone') {
        const k = r * 0.5;
        ctx.strokeStyle = d.color;
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-k, -k);
        ctx.lineTo(k, k);
        ctx.moveTo(k, -k);
        ctx.lineTo(-k, k);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}
