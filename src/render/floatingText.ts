const LIFE = 0.7;
const RISE = 40;
const POP_TIME = 0.1;
const POP_SCALE = 1.4;
const MAX_TEXTS = 48;

interface FloatingText {
  text: string;
  x: number;
  y: number;
  color: string;
  size: number;
  age: number;
}

/** Rising, fading world-space text (damage numbers, kill +1). */
export class FloatingTextPool {
  private items: FloatingText[] = [];

  get count(): number {
    return this.items.length;
  }

  spawn(text: string, x: number, y: number, color: string, size = 16): void {
    this.items.push({ text, x, y, color, size, age: 0 });
    if (this.items.length > MAX_TEXTS) this.items.shift();
  }

  update(dt: number): void {
    for (const t of this.items) t.age += dt;
    this.items = this.items.filter((t) => t.age < LIFE);
  }

  /** Current drawn y of the i-th live text (test/inspection helper). */
  yOf(i: number): number {
    const t = this.items[i];
    return t.y - RISE * (t.age / LIFE);
  }

  textOf(i: number): string {
    return this.items[i].text;
  }

  render(ctx: CanvasRenderingContext2D): void {
    if (this.items.length === 0) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const t of this.items) {
      const k = t.age / LIFE;
      const scale = t.age < POP_TIME ? POP_SCALE - (POP_SCALE - 1) * (t.age / POP_TIME) : 1;
      ctx.globalAlpha = Math.min(1, (1 - k) * 2);
      ctx.font = `bold ${Math.round(t.size * scale)}px system-ui, sans-serif`;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(15,23,42,0.9)';
      const y = t.y - RISE * k;
      ctx.strokeText(t.text, t.x, y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, y);
    }
    ctx.restore();
  }

  clear(): void {
    this.items = [];
  }
}
