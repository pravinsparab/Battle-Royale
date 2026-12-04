import type { SnapshotPlayer } from '../net/transport';
import type { WeaponId } from '../sim/constants';
import type { SimEvent } from '../sim/types';

export const AIM_TURN_RATE = 25;
export const STRIDE_LENGTH = 34;
export const HIT_FLASH_TIME = 0.08;
export const DAMAGE_PIP_WINDOW = 3;
export const STALE_RESET_SEC = 0.5;
export const RECOIL_KICK: Record<WeaponId, number> = { fists: 0, pistol: 3, smg: 2, shotgun: 7, ar: 3, sniper: 9 };

const DELETE_AFTER_SEC = 5;
const TWO_PI = Math.PI * 2;
const RECOIL_DECAY = 18;
const KNOCK_DECAY = 20;
const KNOCK_MAGNITUDE = 2;
const THROW_TIME = 0.3;
const LAND_TIME = 0.3;
const DASH_TRAIL_MAX = 4;
const DASH_TRAIL_SPACING = 0.03;
const DASH_TRAIL_LIFE = 0.2;
const LEAN_SPEED = 260;
/** Per-frame position jump treated as a teleport (respawn, snapshot correction): re-seed, no stride. */
export const TELEPORT_DIST = 120;

function normalizeAngle(a: number): number {
  let r = a % TWO_PI;
  if (r > Math.PI) r -= TWO_PI;
  else if (r <= -Math.PI) r += TWO_PI;
  return r;
}

/** Move `current` toward `target` along the shortest arc by at most `maxStep`; result in (-PI, PI]. */
export function approachAngle(current: number, target: number, maxStep: number): number {
  const diff = normalizeAngle(target - current);
  if (Math.abs(diff) <= maxStep) return normalizeAngle(target);
  return normalizeAngle(current + Math.sign(diff) * maxStep);
}

export interface AnimState {
  id: string;
  x: number;
  y: number;
  smoothAim: number;
  speed: number;
  moveAngle: number;
  walkPhase: number;
  strideAcc: number;
  lean: number;
  squash: number;
  recoil: number;
  hitFlash: number;
  knockX: number;
  knockY: number;
  lastDamagedAt: number;
  throwT: number;
  landT: number;
  canopyFoldT: number;
  dashTrail: { x: number; y: number; age: number }[];
  lastSeen: number;
  prevThrowables: number;
  prevParachuting: boolean;
  prevArmor: number;
  prevHealing: boolean;
  color: string;
}

export interface AnimCallbacks {
  onFootstep?(x: number, y: number, inWater: boolean, id: string): void;
  onLand?(x: number, y: number, id: string): void;
  onArmorBreak?(x: number, y: number, id: string): void;
  onHealComplete?(x: number, y: number, id: string): void;
}

/** Per-player cosmetic animation state, derived from interpolated snapshot positions. Times are seconds. */
export class PlayerAnimator {
  private readonly states = new Map<string, AnimState>();
  private readonly prevHp = new Map<string, number>();

  constructor(private readonly cb: AnimCallbacks = {}) {}

  get(id: string): AnimState | undefined {
    return this.states.get(id);
  }

  lastPosition(id: string): { x: number; y: number; color: string } | undefined {
    const s = this.states.get(id);
    return s ? { x: s.x, y: s.y, color: s.color } : undefined;
  }

  /** Colour of the closest tracked player within `maxDist` of a point, if any. */
  colorNear(x: number, y: number, maxDist: number): string | undefined {
    let best: string | undefined;
    let bestD = maxDist;
    for (const s of this.states.values()) {
      const d = Math.hypot(s.x - x, s.y - y);
      if (d <= bestD) {
        bestD = d;
        best = s.color;
      }
    }
    return best;
  }

  reset(): void {
    this.states.clear();
    this.prevHp.clear();
  }

  update(players: SnapshotPlayer[], dt: number, now: number): void {
    for (const p of players) {
      let s = this.states.get(p.id);
      if (!s || now - s.lastSeen > STALE_RESET_SEC) {
        s = this.freshState(p, now);
        this.states.set(p.id, s);
        this.prevHp.set(p.id, p.hp);
        continue;
      }
      this.step(s, p, dt, now);
    }
    for (const [id, s] of this.states) {
      if (now - s.lastSeen > DELETE_AFTER_SEC) {
        this.states.delete(id);
        this.prevHp.delete(id);
      }
    }
  }

  ingestEvents(events: SimEvent[], now: number): void {
    for (const ev of events) {
      if (ev.type === 'SHOT_FIRED') {
        const s = this.states.get(ev.ownerId);
        const kick = (RECOIL_KICK as Record<string, number>)[ev.weaponId];
        if (s && kick !== undefined) s.recoil = kick;
      } else if (ev.type === 'DAMAGE_TAKEN') {
        const s = this.states.get(ev.victimId);
        if (!s) continue;
        s.hitFlash = HIT_FLASH_TIME;
        s.lastDamagedAt = now;
        s.knockX = Math.cos(ev.sourceAngle + Math.PI) * KNOCK_MAGNITUDE;
        s.knockY = Math.sin(ev.sourceAngle + Math.PI) * KNOCK_MAGNITUDE;
      } else if (ev.type === 'ELIMINATED') {
        const s = this.states.get(ev.victimId);
        if (s) {
          s.recoil = 0;
          s.dashTrail = [];
        }
      }
    }
  }

  private freshState(p: SnapshotPlayer, now: number): AnimState {
    return {
      id: p.id,
      x: p.x,
      y: p.y,
      smoothAim: p.aimAngle,
      speed: 0,
      moveAngle: p.aimAngle,
      walkPhase: 0,
      strideAcc: 0,
      lean: 0,
      squash: 0,
      recoil: 0,
      hitFlash: 0,
      knockX: 0,
      knockY: 0,
      lastDamagedAt: -Infinity,
      throwT: 0,
      landT: 0,
      canopyFoldT: 0,
      dashTrail: [],
      lastSeen: now,
      prevThrowables: p.inventory.throwableCount,
      prevParachuting: p.isParachuting,
      prevArmor: p.armor,
      prevHealing: p.healTimer > 0,
      color: p.color,
    };
  }

  private step(s: AnimState, p: SnapshotPlayer, dt: number, now: number): void {
    const dx = p.x - s.x;
    const dy = p.y - s.y;
    const rawDist = Math.hypot(dx, dy);
    const teleported = rawDist > TELEPORT_DIST;
    const dist = teleported ? 0 : rawDist;
    s.x = p.x;
    s.y = p.y;
    s.color = p.color;
    s.lastSeen = now;
    s.speed = dt > 0 ? dist / dt : 0;
    if (dist > 0.01) s.moveAngle = Math.atan2(dy, dx);

    s.smoothAim = approachAngle(s.smoothAim, p.aimAngle, AIM_TURN_RATE * dt);

    const grounded = p.alive && !p.isParachuting && !p.inPlane;
    if (grounded) {
      s.walkPhase = (s.walkPhase + (dist / STRIDE_LENGTH) * TWO_PI) % (TWO_PI * 1000);
      s.strideAcc += dist;
      while (s.strideAcc >= STRIDE_LENGTH) {
        s.strideAcc -= STRIDE_LENGTH;
        this.cb.onFootstep?.(p.x, p.y, p.inWater, p.id);
      }
    }

    const leanTarget = grounded ? Math.min(1, s.speed / LEAN_SPEED) : 0;
    s.lean += (leanTarget - s.lean) * (1 - Math.exp(-12 * dt));

    // Timers and decays.
    s.recoil *= Math.exp(-RECOIL_DECAY * dt);
    if (s.recoil < 0.001) s.recoil = 0;
    const knockDecay = Math.exp(-KNOCK_DECAY * dt);
    s.knockX *= knockDecay;
    s.knockY *= knockDecay;
    s.hitFlash = Math.max(0, s.hitFlash - dt);
    s.throwT = Math.max(0, s.throwT - dt);
    s.landT = Math.max(0, s.landT - dt);
    s.canopyFoldT = Math.max(0, s.canopyFoldT - dt);
    s.squash = s.landT / LAND_TIME;

    // Edge-triggered transitions.
    if (s.prevParachuting && !p.isParachuting) {
      s.landT = LAND_TIME;
      s.canopyFoldT = LAND_TIME;
      s.squash = 1;
      if (p.alive) this.cb.onLand?.(p.x, p.y, p.id);
    }
    s.prevParachuting = p.isParachuting;

    if (p.inventory.throwableCount < s.prevThrowables) s.throwT = THROW_TIME;
    s.prevThrowables = p.inventory.throwableCount;

    if (s.prevArmor > 0 && p.armor <= 0) this.cb.onArmorBreak?.(p.x, p.y, p.id);
    s.prevArmor = p.armor;

    const healing = p.healTimer > 0;
    const hpBefore = this.prevHp.get(p.id) ?? p.hp;
    if (s.prevHealing && !healing && p.alive && p.hp > hpBefore) this.cb.onHealComplete?.(p.x, p.y, p.id);
    s.prevHealing = healing;
    this.prevHp.set(p.id, p.hp);

    // Dash afterimage trail.
    for (const pt of s.dashTrail) pt.age += dt;
    s.dashTrail = s.dashTrail.filter((pt) => pt.age <= DASH_TRAIL_LIFE);
    if (p.dashTimer > 0) {
      const last = s.dashTrail[s.dashTrail.length - 1];
      if (!last || last.age >= DASH_TRAIL_SPACING) {
        s.dashTrail.push({ x: p.x, y: p.y, age: 0 });
        if (s.dashTrail.length > DASH_TRAIL_MAX) s.dashTrail.shift();
      }
    }
  }
}
