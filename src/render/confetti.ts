const SLOWMO_SCALE = 0.35;
const SLOWMO_HOLD = 1.2;
const SLOWMO_END = 2.0;
const WINNER_ZOOM = 1.35;

/** End-of-match winner slow-mo + zoom timeline (render-time only). */
export class VictoryCelebration {
  private startedAt = 0;
  private running = false;
  winnerColor = '#ffffff';
  isLocalWinner = false;

  start(winnerColor: string, isLocalWinner: boolean, now: number): void {
    this.running = true;
    this.startedAt = now;
    this.winnerColor = winnerColor;
    this.isLocalWinner = isLocalWinner;
  }

  timeScale(now: number): number {
    if (!this.running) return 1;
    const t = now - this.startedAt;
    if (t < SLOWMO_HOLD) return SLOWMO_SCALE;
    if (t >= SLOWMO_END) return 1;
    return SLOWMO_SCALE + (1 - SLOWMO_SCALE) * ((t - SLOWMO_HOLD) / (SLOWMO_END - SLOWMO_HOLD));
  }

  zoomTarget(now: number): number {
    if (!this.running) return 1;
    return now - this.startedAt < SLOWMO_END ? WINNER_ZOOM : 1;
  }

  get active(): boolean {
    return this.running;
  }

  reset(): void {
    this.running = false;
  }
}

const PIECES = 160;
const GRAVITY = 260;
const LIFE = 4;

/** Screen-space confetti: 160 spinning rects falling from the top edge under gravity. */
export class ConfettiBurst {
  private x = new Float32Array(PIECES);
  private y = new Float32Array(PIECES);
  private vx = new Float32Array(PIECES);
  private vy = new Float32Array(PIECES);
  private rot = new Float32Array(PIECES);
  private vrot = new Float32Array(PIECES);
  private life = new Float32Array(PIECES);
  private colors: string[] = new Array(PIECES).fill('#ffffff');
  private n = 0;

  burst(winnerColor: string, viewW: number): void {
    const palette = [winnerColor, '#facc15', '#ffffff'];
    this.n = PIECES;
    for (let i = 0; i < PIECES; i++) {
      this.x[i] = Math.random() * viewW;
      this.y[i] = -Math.random() * 40;
      this.vx[i] = (Math.random() * 2 - 1) * 60;
      this.vy[i] = 40 + Math.random() * 120;
      this.rot[i] = Math.random() * Math.PI * 2;
      this.vrot[i] = (Math.random() * 2 - 1) * 8;
      this.life[i] = LIFE * (0.7 + Math.random() * 0.3);
      this.colors[i] = palette[i % palette.length];
    }
  }

  update(dt: number): void {
    for (let i = this.n - 1; i >= 0; i--) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.removeAt(i);
        continue;
      }
      this.vy[i] += GRAVITY * dt;
      this.x[i] += this.vx[i] * dt;
      this.y[i] += this.vy[i] * dt;
      this.rot[i] += this.vrot[i] * dt;
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < this.n; i++) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, this.life[i]);
      ctx.translate(this.x[i], this.y[i]);
      ctx.rotate(this.rot[i]);
      ctx.fillStyle = this.colors[i];
      ctx.fillRect(-4, -2, 8, 4);
      ctx.restore();
    }
  }

  get count(): number {
    return this.n;
  }

  /** Mean vertical position (diagnostic for tests). */
  meanY(): number {
    let s = 0;
    for (let i = 0; i < this.n; i++) s += this.y[i];
    return this.n ? s / this.n : 0;
  }

  clear(): void {
    this.n = 0;
  }

  private removeAt(i: number): void {
    const last = this.n - 1;
    this.x[i] = this.x[last];
    this.y[i] = this.y[last];
    this.vx[i] = this.vx[last];
    this.vy[i] = this.vy[last];
    this.rot[i] = this.rot[last];
    this.vrot[i] = this.vrot[last];
    this.life[i] = this.life[last];
    this.colors[i] = this.colors[last];
    this.n = last;
  }
}
