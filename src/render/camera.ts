import { WORLD_SIZE } from '../sim/constants';

export class Camera {
  x = WORLD_SIZE / 2;
  y = WORLD_SIZE / 2;
  trauma = 0;
  private shakeX = 0;
  private shakeY = 0;

  snapTo(x: number, y: number): void {
    this.x = x;
    this.y = y;
  }

  addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  update(targetX: number, targetY: number, aimAngle: number, lookOffsetFactor: number, dt: number): void {
    const lookX = targetX + Math.cos(aimAngle) * lookOffsetFactor;
    const lookY = targetY + Math.sin(aimAngle) * lookOffsetFactor;
    const alpha = 1 - Math.exp(-12 * dt);

    this.x += (lookX - this.x) * alpha;
    this.y += (lookY - this.y) * alpha;

    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - dt * 2.6);
      const mag = this.trauma * this.trauma * 11;
      this.shakeX = (Math.random() * 2 - 1) * mag;
      this.shakeY = (Math.random() * 2 - 1) * mag;
    } else {
      this.shakeX = 0;
      this.shakeY = 0;
    }
  }

  get renderX(): number {
    return this.x + this.shakeX;
  }

  get renderY(): number {
    return this.y + this.shakeY;
  }
}
