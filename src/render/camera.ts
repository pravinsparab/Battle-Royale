import { WORLD_SIZE } from '../sim/constants';

const MAX_SHAKE_PX = 11;
const MAX_SHAKE_ROT = 0.035;
const KICK_BIAS = 0.6; // fraction of shake magnitude pushed opposite the shot

export class Camera {
  x = WORLD_SIZE / 2;
  y = WORLD_SIZE / 2;
  trauma = 0;
  zoom = 1;
  targetZoom = 1;
  rotation = 0;
  private shakeX = 0;
  private shakeY = 0;
  private kickX = 0;
  private kickY = 0;
  private pulseDelta = 0;
  private pulseTotal = 0;
  private pulseLeft = 0;

  snapTo(x: number, y: number): void {
    this.x = x;
    this.y = y;
  }

  addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** Trauma plus a directional bias: the view kicks away from the shot direction. */
  addKick(angle: number, amount: number): void {
    this.addTrauma(amount);
    this.kickX = -Math.cos(angle);
    this.kickY = -Math.sin(angle);
  }

  /** Temporary additive zoom offset that eases back to 0 over `seconds`. */
  pulseZoom(delta: number, seconds: number): void {
    this.pulseDelta = delta;
    this.pulseTotal = Math.max(1e-3, seconds);
    this.pulseLeft = this.pulseTotal;
  }

  get effectiveZoom(): number {
    const k = this.pulseLeft > 0 ? this.pulseLeft / this.pulseTotal : 0;
    return Math.max(0.1, this.zoom + this.pulseDelta * k);
  }

  update(targetX: number, targetY: number, aimAngle: number, lookOffsetFactor: number, dt: number): void {
    const lookX = targetX + Math.cos(aimAngle) * lookOffsetFactor;
    const lookY = targetY + Math.sin(aimAngle) * lookOffsetFactor;
    const alpha = 1 - Math.exp(-12 * dt);

    this.x += (lookX - this.x) * alpha;
    this.y += (lookY - this.y) * alpha;

    this.zoom += (this.targetZoom - this.zoom) * (1 - Math.exp(-6 * dt));
    if (this.pulseLeft > 0) this.pulseLeft = Math.max(0, this.pulseLeft - dt);

    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - dt * 2.6);
      const t2 = this.trauma * this.trauma;
      const mag = t2 * MAX_SHAKE_PX;
      this.shakeX = ((Math.random() * 2 - 1) * (1 - KICK_BIAS) + this.kickX * KICK_BIAS) * mag;
      this.shakeY = ((Math.random() * 2 - 1) * (1 - KICK_BIAS) + this.kickY * KICK_BIAS) * mag;
      this.rotation = t2 * MAX_SHAKE_ROT * (Math.random() * 2 - 1);
    } else {
      this.shakeX = 0;
      this.shakeY = 0;
      this.kickX = 0;
      this.kickY = 0;
      this.rotation = 0;
    }
  }

  get renderX(): number {
    return this.x + this.shakeX;
  }

  get renderY(): number {
    return this.y + this.shakeY;
  }

  /** translate(w/2,h/2) · rotate(rotation) · scale(zoom) · translate(-renderX,-renderY) */
  applyTransform(ctx: CanvasRenderingContext2D, viewW: number, viewH: number): void {
    const z = this.effectiveZoom;
    ctx.translate(viewW / 2, viewH / 2);
    ctx.rotate(this.rotation);
    ctx.scale(z, z);
    ctx.translate(-this.renderX, -this.renderY);
  }

  /** Projects a world point to screen px using the same transform as applyTransform. */
  worldToScreen(wx: number, wy: number, viewW: number, viewH: number): { x: number; y: number } {
    const z = this.effectiveZoom;
    const dx = (wx - this.renderX) * z;
    const dy = (wy - this.renderY) * z;
    const c = Math.cos(this.rotation);
    const s = Math.sin(this.rotation);
    return { x: viewW / 2 + dx * c - dy * s, y: viewH / 2 + dx * s + dy * c };
  }

  /** Exact inverse of applyTransform. */
  screenToWorld(sx: number, sy: number, viewW: number, viewH: number): { x: number; y: number } {
    const z = this.effectiveZoom;
    const dx = sx - viewW / 2;
    const dy = sy - viewH / 2;
    const c = Math.cos(-this.rotation);
    const s = Math.sin(-this.rotation);
    return {
      x: (dx * c - dy * s) / z + this.renderX,
      y: (dx * s + dy * c) / z + this.renderY,
    };
  }
}
