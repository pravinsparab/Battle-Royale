import {
  BANDAGE_DURATION,
  BASE_MOVE_SPEED,
  BUSH_REVEAL_RADIUS,
  ENERGY_DRINK_DURATION,
  getVisionRange,
  MEDKIT_DURATION,
  PAINKILLER_DURATION,
  PARACHUTE_DURATION,
  PLAYER_RADIUS,
  VEST_SPECS,
  WEAPON_SPECS,
  type GunId,
  type VestLevel,
  type WeaponSpec,
} from '../sim/constants';
import type { BushCircle, ImpactMaterial, Projectile, SimEvent } from '../sim/types';
import type { SnapshotPlayer, WorldSnapshot } from '../net/transport';
import { getHandPose, heldKindForSlot, muzzleOffset, type HandPose } from './handPoses';
import { crosshairGapPx } from './indicators';
import { drawHeldItemInHands, renderLootToken } from './itemIcons';
import { PALETTE } from './palette';
import { ParticlePool, SHAPE_CIRCLE, SHAPE_RECT } from './particlePool';
import { DAMAGE_PIP_WINDOW, type AnimState } from './playerAnimator';
import { QUALITY_PRESETS } from './quality';
import { SpriteCache, defaultCanvasFactory, type CanvasFactory } from './spriteCache';
import { drawFighterBody } from './playerSkins';

export interface VisualRing {
  x: number;
  y: number;
  startR: number;
  endR: number;
  color: string;
  life: number;
  maxLife: number;
  /** Draw a "+" at the centre (heal-complete pulse). */
  plus?: boolean;
  /** Draw an "X" at the centre (local kill mark). */
  cross?: boolean;
}

export interface MuzzleFlash {
  x: number;
  y: number;
  angle: number;
  size: number;
  frames: number;
  ownerId: string;
}

export const MUZZLE_FLASH_SIZE: Record<GunId, number> = { pistol: 8, smg: 7, ar: 9, shotgun: 13, sniper: 14 };
const MUZZLE_FLASH_FRAMES = 2;
const MUZZLE_GLOW = '#fde68a';
/** Sim emits SHOT_FIRED this far ahead of the shooter centre (see sim/combat.ts). */
const SIM_MUZZLE_DIST = PLAYER_RADIUS + 10;
const CASING_COLOR = '#d4a017';
const CASING_PORT = 14;
const SHOTGUN_PUMP_DELAY = 0.25;
const WATER_DROPLET = '#bae6fd';
const HEAL_GREEN = '#22c55e';
const ARMOR_CYAN = '#38bdf8';

function isGunId(id: string): id is GunId {
  return id in MUZZLE_FLASH_SIZE;
}

export const IMPACT_STYLE: Record<
  ImpactMaterial,
  { colors: string[]; count: number; shape: 0 | 1; speed: number; additive?: boolean }
> = {
  stone: { colors: ['#94a3b8', '#cbd5e1'], count: 5, shape: SHAPE_RECT, speed: 140 },
  rock: { colors: ['#71717a', '#a1a1aa'], count: 5, shape: SHAPE_CIRCLE, speed: 120 },
  wood: { colors: ['#b4844e', '#8c6234'], count: 6, shape: SHAPE_RECT, speed: 150 },
  metal: { colors: ['#fde68a', '#ffffff'], count: 7, shape: SHAPE_CIRCLE, speed: 260, additive: true },
};

const EXPLOSION_FLASH_LIFE = 0.06;
const TRACER_LINGER = 0.15;
const SNIPER_COLOR = WEAPON_SPECS.sniper.color;

/** Trail length by projectile colour (built from WEAPON_SPECS). */
const TRAIL_LEN_BY_WEAPON: Partial<Record<GunId, number>> = { sniper: 60, ar: 30, smg: 22, pistol: 22, shotgun: 14 };
const TRAIL_LEN_BY_COLOR = new Map<string, number>();
for (const id of Object.keys(TRAIL_LEN_BY_WEAPON) as GunId[]) {
  TRAIL_LEN_BY_COLOR.set(WEAPON_SPECS[id].color, TRAIL_LEN_BY_WEAPON[id]!);
}

/** Tracks sniper bullets (first-seen -> latest position) and lingers a fading line once they vanish. */
export class TracerTracker {
  private live = new Map<string, { x1: number; y1: number; x2: number; y2: number }>();
  private fading: { x1: number; y1: number; x2: number; y2: number; age: number }[] = [];

  update(projectiles: Projectile[], dt: number): void {
    for (const f of this.fading) f.age += dt;
    this.fading = this.fading.filter((f) => f.age < TRACER_LINGER);
    const seen = new Set<string>();
    for (const p of projectiles) {
      if (p.color !== SNIPER_COLOR) continue;
      seen.add(p.id);
      const t = this.live.get(p.id);
      if (t) {
        t.x2 = p.x;
        t.y2 = p.y;
      } else {
        this.live.set(p.id, { x1: p.x, y1: p.y, x2: p.x, y2: p.y });
      }
    }
    for (const [id, t] of this.live) {
      if (!seen.has(id)) {
        this.fading.push({ ...t, age: 0 });
        this.live.delete(id);
      }
    }
  }

  forEachLingering(cb: (x1: number, y1: number, x2: number, y2: number, alpha: number) => void): void {
    for (const f of this.fading) cb(f.x1, f.y1, f.x2, f.y2, Math.max(0, 1 - f.age / TRACER_LINGER));
  }

  clear(): void {
    this.live.clear();
    this.fading = [];
  }
}

export function renderTracers(ctx: CanvasRenderingContext2D, tracers: TracerTracker): void {
  ctx.save();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  tracers.forEachLingering((x1, y1, x2, y2, a) => {
    ctx.globalAlpha = a;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  });
  ctx.restore();
}

export class EffectsPool {
  readonly particles = new ParticlePool(QUALITY_PRESETS.high.maxParticles);
  rings: VisualRing[] = [];
  muzzleFlashes: MuzzleFlash[] = [];
  /** Brief additive white discs at explosion centres. */
  explosionFlashes: { x: number; y: number; r: number; life: number }[] = [];
  /** Mirrors QualityPreset.casings; set by GameRenderer before ingesting events. */
  casingsEnabled = true;
  hitmarkerTimer = 0;
  hitmarkerColor = '#ffffff';
  damageArcTimer = 0;
  damageArcAngle = 0;
  private pendingCasings: { x: number; y: number; angle: number; delay: number; ownerId: string }[] = [];
  /** Set by GameRenderer: true when the shooter is hidden from the viewer (bush / out of vision). */
  isOwnerHidden: ((ownerId: string) => boolean) | null = null;
  private readonly sprites: SpriteCache;

  constructor(factory: CanvasFactory = defaultCanvasFactory) {
    this.sprites = new SpriteCache(factory);
  }

  clear(): void {
    this.particles.clear();
    this.rings = [];
    this.muzzleFlashes = [];
    this.explosionFlashes = [];
    this.pendingCasings = [];
  }

  ingestEvents(events: SimEvent[], localPlayerId: string): void {
    for (const ev of events) {
      if (ev.type === 'SHOT_FIRED' && isGunId(ev.weaponId)) {
        const cos = Math.cos(ev.angle);
        const sin = Math.sin(ev.angle);
        const cx = ev.x - cos * SIM_MUZZLE_DIST;
        const cy = ev.y - sin * SIM_MUZZLE_DIST;
        const off = muzzleOffset(ev.weaponId);
        this.muzzleFlashes.push({
          x: cx + cos * off,
          y: cy + sin * off,
          angle: ev.angle,
          size: MUZZLE_FLASH_SIZE[ev.weaponId],
          frames: MUZZLE_FLASH_FRAMES,
          ownerId: ev.ownerId,
        });
        if (this.casingsEnabled && !this.isOwnerHidden?.(ev.ownerId)) {
          const px = cx + cos * CASING_PORT;
          const py = cy + sin * CASING_PORT;
          if (ev.weaponId === 'shotgun') {
            this.pendingCasings.push({ x: px, y: py, angle: ev.angle, delay: SHOTGUN_PUMP_DELAY, ownerId: ev.ownerId });
          } else {
            this.spawnCasing(px, py, ev.angle);
          }
        }
      } else if (ev.type === 'PROJECTILE_IMPACT') {
        const st = IMPACT_STYLE[ev.material];
        for (let i = 0; i < st.count; i++) {
          const a = ev.angle + Math.PI + (Math.random() * 2 - 1) * 0.9;
          const sp = st.speed * (0.6 + Math.random() * 0.4);
          this.particles.spawn({
            x: ev.x,
            y: ev.y,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp,
            size: 2 + Math.random() * 1.5,
            color: st.colors[i % st.colors.length],
            life: 0.25 + Math.random() * 0.1,
            shape: st.shape,
            rot: a,
            vrot: (Math.random() * 2 - 1) * 10,
            additive: st.additive,
          });
        }
      } else if (ev.type === 'CRATE_BROKEN') {
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + Math.random() * 0.5;
          const sp = 70 + Math.random() * 90;
          this.particles.spawn({
            x: ev.x,
            y: ev.y,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp,
            size: 6,
            color: PALETTE.crateFill,
            life: 0.45,
            shape: SHAPE_RECT,
            rot: Math.random() * Math.PI,
            vrot: (Math.random() * 2 - 1) * 10,
          });
        }
      } else if (ev.type === 'EXPLOSION') {
        this.rings.push({
          x: ev.x,
          y: ev.y,
          startR: 12,
          endR: ev.radius,
          color: '#fb923c',
          life: 0.32,
          maxLife: 0.32,
        });
        this.explosionFlashes.push({ x: ev.x, y: ev.y, r: ev.radius * 0.4, life: EXPLOSION_FLASH_LIFE });
        for (let i = 0; i < 14; i++) {
          const a = Math.random() * Math.PI * 2;
          const sp = 80 + Math.random() * 190;
          this.particles.spawn({
            x: ev.x,
            y: ev.y,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp,
            size: 5 + Math.random() * 6,
            color: i % 2 === 0 ? '#ef4444' : '#fde047',
            life: 0.45,
            additive: true,
          });
        }
        for (let i = 0; i < 8; i++) {
          const a = Math.random() * Math.PI * 2;
          const sp = 30 + Math.random() * 60;
          this.particles.spawn({
            x: ev.x + Math.cos(a) * 6,
            y: ev.y + Math.sin(a) * 6,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp,
            size: 14 + Math.random() * 8,
            color: '#475569',
            life: 2,
            drag: 0.05,
          });
        }
      } else if (ev.type === 'HIT_CONFIRMED' && ev.attackerId === localPlayerId) {
        this.hitmarkerTimer = 0.14;
        this.hitmarkerColor = ev.isKill ? '#ef4444' : ev.armorBroken ? '#38bdf8' : '#ffffff';
      } else if (ev.type === 'DAMAGE_TAKEN' && ev.victimId === localPlayerId && ev.amount >= 2) {
        this.damageArcTimer = 0.38;
        this.damageArcAngle = ev.sourceAngle;
      }
    }
  }

  /** Brass casing flung sideways (to the shooter's right) from the ejection port. */
  private spawnCasing(x: number, y: number, aim: number): void {
    const side = aim + Math.PI / 2;
    const sp = 120 + (Math.random() * 2 - 1) * 40;
    this.particles.spawn({
      x,
      y,
      vx: Math.cos(side) * sp,
      vy: Math.sin(side) * sp,
      size: 3,
      color: CASING_COLOR,
      life: 0.6,
      shape: SHAPE_RECT,
      rot: aim,
      vrot: 15,
    });
  }

  spawnFootstep(x: number, y: number, inWater: boolean, dustColor: string): void {
    const n = inWater ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = inWater ? 40 + Math.random() * 40 : 18 + Math.random() * 22;
      this.particles.spawn({
        x: x + (Math.random() * 2 - 1) * 4,
        y: y + (Math.random() * 2 - 1) * 4,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        size: inWater ? 2.5 : 3 + Math.random() * 2,
        color: inWater ? WATER_DROPLET : dustColor,
        life: inWater ? 0.3 : 0.45,
      });
    }
  }

  spawnLanding(x: number, y: number, dustColor: string): void {
    this.rings.push({
      x,
      y,
      startR: PLAYER_RADIUS * 0.6,
      endR: PLAYER_RADIUS + 22,
      color: dustColor,
      life: 0.35,
      maxLife: 0.35,
    });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.random() * 0.4;
      const sp = 60 + Math.random() * 50;
      this.particles.spawn({
        x: x + Math.cos(a) * PLAYER_RADIUS * 0.6,
        y: y + Math.sin(a) * PLAYER_RADIUS * 0.6,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        size: 4 + Math.random() * 3,
        color: dustColor,
        life: 0.5,
      });
    }
  }

  spawnHitSparks(x: number, y: number, color: string): void {
    for (let i = 0; i < 5; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 90 + Math.random() * 90;
      this.particles.spawn({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        size: 2 + Math.random() * 2,
        color: i === 0 ? '#ffffff' : color,
        life: 0.25,
        drag: 4,
      });
    }
  }

  spawnArmorBreak(x: number, y: number): void {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.random() * 0.5;
      const sp = 80 + Math.random() * 100;
      this.particles.spawn({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        size: 3 + Math.random() * 3,
        color: ARMOR_CYAN,
        life: 0.5,
        drag: 3,
        shape: SHAPE_RECT,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 16,
      });
    }
    this.rings.push({ x, y, startR: PLAYER_RADIUS, endR: PLAYER_RADIUS + 20, color: ARMOR_CYAN, life: 0.35, maxLife: 0.35 });
  }

  spawnDeath(x: number, y: number, color: string): void {
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + Math.random() * 0.6;
      const sp = 70 + Math.random() * 110;
      this.particles.spawn({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        size: 5 + Math.random() * 4,
        color,
        life: 0.7,
        drag: 3,
        shape: SHAPE_RECT,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 14,
      });
    }
    this.rings.push({ x, y, startR: PLAYER_RADIUS * 0.8, endR: PLAYER_RADIUS + 46, color, life: 0.5, maxLife: 0.5 });
  }

  spawnHealPulse(x: number, y: number): void {
    this.rings.push({
      x,
      y,
      startR: PLAYER_RADIUS,
      endR: PLAYER_RADIUS + 16,
      color: HEAL_GREEN,
      life: 0.45,
      maxLife: 0.45,
      plus: true,
    });
  }

  update(dt: number): void {
    if (this.hitmarkerTimer > 0) this.hitmarkerTimer = Math.max(0, this.hitmarkerTimer - dt);
    if (this.damageArcTimer > 0) this.damageArcTimer = Math.max(0, this.damageArcTimer - dt);

    this.particles.update(dt);

    for (let i = this.pendingCasings.length - 1; i >= 0; i--) {
      const c = this.pendingCasings[i];
      c.delay -= dt;
      if (c.delay <= 0) {
        if (!this.isOwnerHidden?.(c.ownerId)) this.spawnCasing(c.x, c.y, c.angle);
        this.pendingCasings.splice(i, 1);
      }
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) this.rings.splice(i, 1);
    }
    for (let i = this.explosionFlashes.length - 1; i >= 0; i--) {
      this.explosionFlashes[i].life -= dt;
      if (this.explosionFlashes[i].life <= 0) this.explosionFlashes.splice(i, 1);
    }
  }

  /** Red expanding ring with an X, marking a local kill at the victim position. */
  spawnKillMark(x: number, y: number): void {
    this.rings.push({ x, y, startR: 8, endR: 34, color: '#ef4444', life: 0.4, maxLife: 0.4, cross: true });
  }

  /** Called once per rendered frame; muzzle flashes count down here. */
  render(ctx: CanvasRenderingContext2D): void {
    for (const r of this.rings) {
      const t = 1 - r.life / r.maxLife;
      const rad = r.startR + (r.endR - r.startR) * t;
      ctx.save();
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 4 * (1 - t) + 1;
      ctx.beginPath();
      ctx.arc(r.x, r.y, rad, 0, Math.PI * 2);
      ctx.stroke();
      if (r.plus) {
        const arm = 5 + 3 * t;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(r.x - arm, r.y - PLAYER_RADIUS - 8);
        ctx.lineTo(r.x + arm, r.y - PLAYER_RADIUS - 8);
        ctx.moveTo(r.x, r.y - PLAYER_RADIUS - 8 - arm);
        ctx.lineTo(r.x, r.y - PLAYER_RADIUS - 8 + arm);
        ctx.stroke();
      }
      if (r.cross) {
        const arm = 5 + 5 * t;
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(r.x - arm, r.y - arm);
        ctx.lineTo(r.x + arm, r.y + arm);
        ctx.moveTo(r.x + arm, r.y - arm);
        ctx.lineTo(r.x - arm, r.y + arm);
        ctx.stroke();
      }
      ctx.restore();
    }

    for (const f of this.explosionFlashes) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.max(0, f.life / EXPLOSION_FLASH_LIFE);
      ctx.drawImage(this.sprites.getGlow('#ffffff', f.r), f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
      ctx.restore();
    }

    this.particles.render(ctx);
    this.renderMuzzleFlashes(ctx);
  }

  private renderMuzzleFlashes(ctx: CanvasRenderingContext2D): void {
    for (let i = this.muzzleFlashes.length - 1; i >= 0; i--) {
      const f = this.muzzleFlashes[i];
      if (this.isOwnerHidden?.(f.ownerId)) {
        f.frames -= 1;
        if (f.frames <= 0) this.muzzleFlashes.splice(i, 1);
        continue;
      }
      const glowR = f.size * 2;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(this.sprites.getGlow(MUZZLE_GLOW, glowR), f.x - glowR, f.y - glowR, glowR * 2, glowR * 2);
      ctx.restore();

      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(f.angle);
      const points = f.size === MUZZLE_FLASH_SIZE.shotgun ? 5 : 4; // shotgun size is unique
      ctx.fillStyle = '#fff7d6';
      ctx.beginPath();
      for (let k = 0; k < points * 2; k++) {
        const a = (k / (points * 2)) * Math.PI * 2;
        // Forward spike (k = 0) stretched along the barrel.
        const outer = k === 0 ? f.size * 1.4 : f.size;
        const rad = k % 2 === 0 ? outer : f.size * 0.35;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      f.frames -= 1;
      if (f.frames <= 0) this.muzzleFlashes.splice(i, 1);
    }
  }
}

export function renderPropsAndLoot(
  ctx: CanvasRenderingContext2D,
  snap: WorldSnapshot,
  left: number,
  top: number,
  right: number,
  bottom: number,
): void {
  // Loot drops
  for (const drop of snap.lootDrops) {
    if (drop.x < left - 40 || drop.x > right + 40 || drop.y < top - 40 || drop.y > bottom + 40) continue;
    renderLootToken(ctx, drop, snap.elapsed);
  }

  // Crates (layered planks, corner brackets & damage cracks)
  for (const c of snap.crates) {
    if (c.hp <= 0) continue;
    const h = c.size / 2;
    if (c.x + h < left || c.x - h > right || c.y + h < top || c.y - h > bottom) continue;

    ctx.fillStyle = PALETTE.shadow;
    ctx.fillRect(c.x - h + 4, c.y - h + 4, c.size, c.size);

    ctx.fillStyle = c.hitFlash > 0 ? '#fef3c7' : PALETTE.crateFill;
    ctx.fillRect(c.x - h, c.y - h, c.size, c.size);

    // Inner recessed wood panel
    ctx.fillStyle = c.hitFlash > 0 ? '#fde68a' : '#9c6e3b';
    ctx.fillRect(c.x - h + 5, c.y - h + 5, c.size - 10, c.size - 10);

    // Diagonal brace & plank seams
    ctx.strokeStyle = PALETTE.cratePlank;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(c.x - h + 5, c.y - h + 5);
    ctx.lineTo(c.x + h - 5, c.y + h - 5);
    ctx.moveTo(c.x + h - 5, c.y - h + 5);
    ctx.lineTo(c.x - h + 5, c.y + h - 5);
    ctx.stroke();

    // Corner metal brackets
    ctx.fillStyle = '#475569';
    for (const [bx, by] of [
      [c.x - h + 1, c.y - h + 1],
      [c.x + h - 6, c.y - h + 1],
      [c.x - h + 1, c.y + h - 6],
      [c.x + h - 6, c.y + h - 6],
    ]) {
      ctx.fillRect(bx, by, 5, 5);
    }

    // Damage fracture lines when < 60% HP
    if (c.hp < c.maxHp * 0.6) {
      ctx.strokeStyle = '#1c1917';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(c.x - h + 3, c.y - 2);
      ctx.lineTo(c.x - 2, c.y + 4);
      ctx.lineTo(c.x + 8, c.y - 3);
      ctx.stroke();
    }

    ctx.strokeStyle = PALETTE.crateBorder;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(c.x - h, c.y - h, c.size, c.size);
  }

  // Explosive Barrels (ribbed drum + hazard diamond)
  for (const b of snap.barrels) {
    if (b.hp <= 0) continue;
    if (b.x + b.r < left || b.x - b.r > right || b.y + b.r < top || b.y - b.r > bottom) continue;

    ctx.fillStyle = PALETTE.shadow;
    ctx.beginPath();
    ctx.arc(b.x + 4, b.y + 4, b.r, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = b.hitFlash > 0 ? '#fecaca' : PALETTE.barrelFill;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fill();

    // Inner metallic rim + highlight
    ctx.strokeStyle = '#991b1b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r * 0.72, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = PALETTE.barrelBorder;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.stroke();

    // Warning diamond center
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.moveTo(b.x, b.y - 7);
    ctx.lineTo(b.x + 7, b.y);
    ctx.lineTo(b.x, b.y + 7);
    ctx.lineTo(b.x - 7, b.y);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#7f1d1d';
    ctx.fillRect(b.x - 1, b.y - 4, 2, 5);
    ctx.fillRect(b.x - 1, b.y + 2, 2, 2);
  }
}

let spriteCache: SpriteCache | null = null;
/** Alive player with the most kills (>= 1); ties go to the earlier index. */
export function killLeaderId(players: SnapshotPlayer[]): string | null {
  let best: SnapshotPlayer | null = null;
  for (const p of players) {
    if (!p.alive || p.kills < 1) continue;
    if (!best || p.kills > best.kills) best = p;
  }
  return best ? best.id : null;
}

export function shouldShowHealthPip(anim: AnimState | undefined, now: number): boolean {
  return !!anim && now - anim.lastDamagedAt <= DAMAGE_PIP_WINDOW;
}

function sprites(): SpriteCache {
  return (spriteCache ??= new SpriteCache(defaultCanvasFactory));
}

export function renderPlayersAndCombat(
  ctx: CanvasRenderingContext2D,
  snap: WorldSnapshot,
  viewer: SnapshotPlayer | undefined,
  bushes: BushCircle[],
  visionRadiusOverride: number | undefined,
  anims: (id: string) => AnimState | undefined,
  timeSec: number,
): void {
  const leaderId = killLeaderId(snap.players);
  const visionRadius =
    visionRadiusOverride ??
    (viewer ? getVisionRange(viewer.inventory, viewer.inPlane || viewer.isParachuting) : 1800);
  // Projectiles with tapered trails
  for (const p of snap.projectiles) {
    const tailLen = TRAIL_LEN_BY_COLOR.get(p.color) ?? 24;
    const trail = sprites().getTrail(p.color, tailLen, p.radius * 1.4);
    const th = Math.max(1, Math.ceil(p.radius * 1.4));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.atan2(p.vy, p.vx));
    ctx.drawImage(trail, -tailLen, -th / 2, tailLen, th);
    ctx.restore();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius * 0.75, 0, Math.PI * 2);
    ctx.fill();
  }

  // Grenades
  for (const g of snap.grenades) {
    ctx.save();
    ctx.translate(g.x, g.y);
    ctx.fillStyle = PALETTE.shadow;
    ctx.beginPath();
    ctx.arc(2, 3, 7, 0, Math.PI * 2);
    ctx.fill();

    if (g.kind === 'frag') {
      ctx.fillStyle = '#16a34a';
      ctx.strokeStyle = '#052e16';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#facc15';
      ctx.fillRect(-2, -8, 4, 3);
    } else {
      ctx.fillStyle = '#94a3b8';
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2;
      ctx.fillRect(-5, -7, 10, 14);
      ctx.strokeRect(-5, -7, 10, 14);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(-5, -1.5, 10, 3);
    }
    ctx.restore();
  }

  // Ground players first, parachuting players above
  for (const p of snap.players) {
    if (!p.alive || p.inPlane || p.isParachuting) continue;
    if (isHiddenFromViewer(p, viewer, bushes, visionRadius)) continue;
    const anim = anims(p.id);
    if (anim) renderDashGhosts(ctx, anim, p.color);
    renderPlayerAvatar(ctx, p, anim, viewer?.id === p.id, timeSec, leaderId);
    if (anim && anim.canopyFoldT > 0) renderCanopyFold(ctx, p, anim.canopyFoldT);
  }

  for (const p of snap.players) {
    if (!p.alive || !p.isParachuting) continue;
    if (isHiddenFromViewer(p, viewer, bushes, visionRadius)) continue;
    renderParachutingPlayer(ctx, p);
  }

  // Smoke clouds above players: 12 drifting puffs, offsets seeded from the smoke id
  for (const s of snap.smokes) renderSmokeCloud(ctx, s, timeSec);

  // Drop plane
  if (snap.phase === 'FLIGHT_DROP') {
    ctx.save();
    ctx.translate(snap.planeX, snap.planeY);
    ctx.rotate(snap.planeAngle);

    // Ground shadow
    ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
    ctx.fillRect(-38, 22, 76, 14);

    // Swept main wings + tail fin
    ctx.fillStyle = '#cbd5e1';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(10, -44);
    ctx.lineTo(18, -44);
    ctx.lineTo(4, 0);
    ctx.lineTo(18, 44);
    ctx.lineTo(10, 44);
    ctx.lineTo(-10, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Tail stabilizer
    ctx.fillRect(-36, -18, 10, 36);
    ctx.strokeRect(-36, -18, 10, 36);

    // Twin engine pods
    ctx.fillStyle = '#475569';
    ctx.fillRect(4, -25, 14, 7);
    ctx.fillRect(4, 18, 14, 7);

    // Fuselage & cockpit glass
    ctx.fillStyle = '#f1f5f9';
    ctx.beginPath();
    ctx.roundRect(-38, -9, 78, 18, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.roundRect(22, -5.5, 12, 11, 4);
    ctx.fill();
    ctx.restore();
  }
}

export function isHiddenFromViewer(
  target: SnapshotPlayer,
  viewer: SnapshotPlayer | undefined,
  bushes: BushCircle[],
  visionRadius: number,
): boolean {
  if (!viewer || target.id === viewer.id) return false;
  const dist = Math.hypot(target.x - viewer.x, target.y - viewer.y);
  if (dist > visionRadius + PLAYER_RADIUS) return true;
  if (target.bushRevealTimer <= 0 && dist > BUSH_REVEAL_RADIUS) {
    if (bushes.some((b) => Math.hypot(target.x - b.x, target.y - b.y) < b.r - 6)) return true;
  }
  return false;
}

const LAND_SQUASH_TIME = 0.3;
const CANOPY_FOLD_TIME = 0.3;
const DASH_GHOST_LIFE = 0.2;
const LEAN_MAX = 0.07;
const HEAL_ORBIT_R = 4;
const HEAL_ORBIT_HZ = 6;

/** Fading single-colour silhouettes left behind by a dash. */
function renderDashGhosts(ctx: CanvasRenderingContext2D, anim: AnimState, color: string): void {
  if (anim.dashTrail.length === 0) return;
  ctx.save();
  ctx.fillStyle = color;
  for (const pt of anim.dashTrail) {
    const a = 0.35 * (1 - pt.age / DASH_GHOST_LIFE);
    if (a <= 0) continue;
    ctx.globalAlpha = a;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, PLAYER_RADIUS, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function healDuration(slot: number): number {
  if (slot === 5) return MEDKIT_DURATION;
  if (slot === 6) return ENERGY_DRINK_DURATION;
  if (slot === 7) return PAINKILLER_DURATION;
  return BANDAGE_DURATION;
}

function activeGunId(p: SnapshotPlayer): GunId | null {
  const slot = p.inventory.activeSlot;
  return slot === 0 || slot === 1 ? p.inventory.guns[slot]?.id ?? null : null;
}

/** 0..1 reload progress for the active gun, or null when not reloading. */
function reloadProgressOf(p: SnapshotPlayer): number | null {
  const gun = activeGunId(p);
  if (!gun || p.reloadTimer <= 0) return null;
  const t = WEAPON_SPECS[gun].reloadTime;
  return t > 0 ? Math.min(1, Math.max(0, 1 - p.reloadTimer / t)) : null;
}

/** Bandage/medkit wrap: the front hand orbits r = 4 at 6 Hz while healing. */
function applyHealOrbit(pose: HandPose, timeSec: number): void {
  const a = timeSec * HEAL_ORBIT_HZ * Math.PI * 2;
  pose.front = { x: pose.front.x + Math.cos(a) * HEAL_ORBIT_R, y: pose.front.y + Math.sin(a) * HEAL_ORBIT_R };
}

function renderPlayerAvatar(
  ctx: CanvasRenderingContext2D,
  p: SnapshotPlayer,
  anim: AnimState | undefined,
  isLocal: boolean,
  timeSec: number,
  leaderId: string | null,
): void {
  const aim = anim ? anim.smoothAim : p.aimAngle;
  const speed01 = anim ? Math.min(1, Math.max(0, anim.speed / BASE_MOVE_SPEED)) : 0;
  const walkPhase = anim?.walkPhase ?? 0;

  ctx.save();
  ctx.translate(p.x + (anim?.knockX ?? 0), p.y + (anim?.knockY ?? 0));

  // Expanding swim ripple rings when in water
  if (p.inWater) {
    const wave1 = (timeSec * 1.4) % 1;
    const wave2 = (timeSec * 1.4 + 0.5) % 1;
    for (const w of [wave1, wave2]) {
      ctx.strokeStyle = `rgba(186, 230, 253, ${(1 - w) * 0.7})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, PLAYER_RADIUS + 4 + w * 14, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else {
    if (isLocal) {
      // Local halo under the shadow
      ctx.save();
      ctx.globalAlpha = 0.2;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(0, 0, PLAYER_RADIUS + 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // Drop shadow on dry land / bridge
    ctx.fillStyle = PALETTE.shadow;
    ctx.beginPath();
    ctx.arc(4, 4, PLAYER_RADIUS, 0, Math.PI * 2);
    ctx.fill();
  }

  // Armor rim if active (color & max durability scaled by Vest Lv.1 / Lv.2 / Lv.3)
  if (p.armor > 0 && p.armorLevel > 0) {
    const vest = VEST_SPECS[(p.armorLevel as VestLevel) || 1];
    ctx.strokeStyle = vest.color;
    ctx.lineWidth = p.armorLevel >= 3 ? 3.8 : 3;
    ctx.beginPath();
    ctx.arc(0, 0, PLAYER_RADIUS + 4, 0, Math.PI * 2 * Math.min(1, p.armor / vest.maxArmor));
    ctx.stroke();
  }

  // Subtle amber boost-regen indicator arc
  if (p.boost > 0 && p.hp < 100) {
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.78)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, PLAYER_RADIUS + 7, -Math.PI * 0.85, -Math.PI * 0.15);
    ctx.stroke();
  }

  // Body & rotated weapon/hands + fighter helmet/armor skin
  ctx.save();
  if (anim) {
    // Squash along the move axis at speed (0.94 at full speed).
    const moveSquash = 1 - 0.06 * speed01;
    if (moveSquash < 1) {
      ctx.rotate(anim.moveAngle);
      ctx.scale(moveSquash, 1);
      ctx.rotate(-anim.moveAngle);
    }
    // Landing squash 0.85 -> 1 over landT; idle breathing.
    let uniform = anim.landT > 0 ? 0.85 + 0.15 * (1 - anim.landT / LAND_SQUASH_TIME) : 1;
    if (speed01 < 0.1) uniform *= 1 + 0.015 * Math.sin(2 * Math.PI * 0.6 * timeSec);
    if (uniform !== 1) ctx.scale(uniform, uniform);
  }
  // Lean toward the strafe (lateral) component of motion.
  const strafe = anim ? Math.sin(anim.moveAngle - aim) * anim.lean : 0;
  ctx.rotate(aim + LEAN_MAX * strafe);

  const slot = p.inventory.activeSlot;
  const activeGun = activeGunId(p);
  if (!p.inWater) {
    const kind = heldKindForSlot(slot, activeGun);
    const reloadProgress = reloadProgressOf(p);
    const healing = p.healTimer > 0 && (kind === 'med' || kind === 'booster');
    const pose = getHandPose(kind, {
      recoil: anim?.recoil ?? 0,
      reloadProgress,
      throwT: anim?.throwT ?? 0,
      healProgress: healing ? Math.min(1, Math.max(0, 1 - p.healTimer / healDuration(slot))) : null,
      walkPhase,
      speed01,
    });
    if (healing && kind === 'med') applyHealOrbit(pose, timeSec);
    drawHeldItemInHands(
      ctx,
      kind,
      activeGun,
      p.inventory.throwableType,
      p.color,
      pose,
      reloadProgress,
      slot === 7 ? 'painkiller' : 'energy',
    );
  }
  drawFighterBody(ctx, p.skin ?? 'ranger', p.color, (p.armorLevel ?? 0) as VestLevel, isLocal, {
    timeSec,
    walkPhase,
    speed01,
    hitFlash: anim?.hitFlash ?? 0,
  });
  if (p.armorLevel > 0) drawVestPlates(ctx, p.armorLevel as VestLevel);

  ctx.restore();

  // Name pill, crown and health pip for other players
  if (!isLocal) {
    drawNameTag(ctx, p, p.id === leaderId);
    if (shouldShowHealthPip(anim, timeSec)) drawHealthPip(ctx, p);
  } else if (p.reloadTimer > 0 || p.healTimer > 0) {
    const isReload = p.reloadTimer > 0;
    const slotId = p.inventory.activeSlot;
    const maxT = isReload
      ? slotId === 0 || slotId === 1
        ? WEAPON_SPECS[p.inventory.guns[slotId]?.id ?? 'pistol'].reloadTime
        : 1.5
      : healDuration(slotId);
    const progress = 1 - (isReload ? p.reloadTimer : p.healTimer) / maxT;
    ctx.strokeStyle = isReload ? '#facc15' : slotId >= 6 ? '#f59e0b' : '#22c55e';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, PLAYER_RADIUS + 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
    ctx.stroke();
  }

  ctx.restore();
}

const PIP_W = 30;
const PIP_H = 3;
const NAME_Y = -PLAYER_RADIUS - 10;

function drawVestPlates(ctx: CanvasRenderingContext2D, level: VestLevel): void {
  const r = PLAYER_RADIUS;
  const color = VEST_SPECS[level].color;
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = '#0b0e14';
  ctx.lineWidth = 1.2;
  // Lv1: two shoulder plates
  ctx.beginPath();
  ctx.roundRect(-3, -r + 3, 8, 5, 2);
  ctx.roundRect(-3, r - 8, 8, 5, 2);
  ctx.fill();
  ctx.stroke();
  // Lv2: plus a back plate
  if (level >= 2) {
    ctx.beginPath();
    ctx.roundRect(-r + 1, -5, 5, 10, 2);
    ctx.fill();
    ctx.stroke();
  }
  // Lv3: plus a gold-edged collar ring
  if (level >= 3) {
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, r - 3, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function drawNameTag(ctx: CanvasRenderingContext2D, p: SnapshotPlayer, crowned: boolean): void {
  ctx.save();
  ctx.font = '600 11px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const textW = ctx.measureText(p.name).width;
  const crownW = crowned ? 12 : 0;
  const padX = 6;
  const w = textW + crownW + padX * 2;
  const h = 15;
  const x0 = -w / 2;
  ctx.fillStyle = 'rgba(15,23,42,0.6)';
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x0, NAME_Y - h / 2, w, h, h / 2);
  ctx.fill();
  ctx.stroke();
  let tx = x0 + padX;
  if (crowned) {
    // 3-point crown
    const cx = tx;
    const cy = NAME_Y;
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.moveTo(cx, cy + 3);
    ctx.lineTo(cx, cy - 3);
    ctx.lineTo(cx + 3, cy);
    ctx.lineTo(cx + 5, cy - 4);
    ctx.lineTo(cx + 7, cy);
    ctx.lineTo(cx + 10, cy - 3);
    ctx.lineTo(cx + 10, cy + 3);
    ctx.closePath();
    ctx.fill();
    tx += crownW;
  }
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.fillText(p.name, tx, NAME_Y + 0.5);
  ctx.restore();
}

function drawHealthPip(ctx: CanvasRenderingContext2D, p: SnapshotPlayer): void {
  const y = NAME_Y + 10;
  const x0 = -PIP_W / 2;
  const hpRatio = Math.min(1, Math.max(0, p.hp / 100));
  ctx.save();
  ctx.fillStyle = 'rgba(15,23,42,0.7)';
  ctx.fillRect(x0 - 1, y - 1, PIP_W + 2, PIP_H + 2);
  // green (ratio 1) to red (ratio 0)
  ctx.fillStyle = `hsl(${Math.round(hpRatio * 120)}, 75%, 48%)`;
  ctx.fillRect(x0, y, PIP_W * hpRatio, PIP_H);
  if (p.armorLevel > 0 && p.armor > 0) {
    const vest = VEST_SPECS[p.armorLevel as VestLevel];
    ctx.fillStyle = vest.color;
    ctx.fillRect(x0, y + PIP_H + 1, PIP_W * Math.min(1, p.armor / vest.maxArmor), 2);
  }
  ctx.restore();
}

/** Segmented 6-panel tactical parachute canopy centred on the origin. */
function drawCanopy(ctx: CanvasRenderingContext2D, color: string, alpha: number): void {
  const canopyR = PLAYER_RADIUS + 11;
  for (let i = 0; i < 6; i++) {
    const a0 = (i / 6) * Math.PI * 2;
    const a1 = ((i + 1) / 6) * Math.PI * 2;
    ctx.fillStyle = i % 2 === 0 ? color : '#e2e8f0';
    ctx.globalAlpha = 0.72 * alpha;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, canopyR, a0, a1);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = '#0b0e14';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, canopyR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/** After touchdown the canopy keeps drawing, shrinking and fading over canopyFoldT. */
function renderCanopyFold(ctx: CanvasRenderingContext2D, p: SnapshotPlayer, canopyFoldT: number): void {
  const k = Math.min(1, canopyFoldT / CANOPY_FOLD_TIME);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.scale(k, k);
  drawCanopy(ctx, p.color, k);
  ctx.restore();
}

function renderParachutingPlayer(ctx: CanvasRenderingContext2D, p: SnapshotPlayer): void {
  const progress = 1 - p.parachuteTimer / PARACHUTE_DURATION;
  const scale = 1.75 - 0.75 * progress;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath();
  ctx.arc(14 * (1 - progress), 18 * (1 - progress), PLAYER_RADIUS, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(scale, scale);

  // Miniature fighter under canopy
  ctx.save();
  ctx.scale(0.72, 0.72);
  drawFighterBody(ctx, p.skin ?? 'ranger', p.color, 0, false);
  ctx.restore();

  drawCanopy(ctx, p.color, 1);
  ctx.restore();
}

export function renderScreenOverlays(
  ctx: CanvasRenderingContext2D,
  viewW: number,
  viewH: number,
  mouseScreenX: number,
  mouseScreenY: number,
  effects: EffectsPool,
  viewer: SnapshotPlayer | undefined,
  crosshair?: CrosshairInfo,
  hideCrosshair = false,
): void {
  // Damage direction vignette arc
  if (effects.damageArcTimer > 0) {
    ctx.save();
    ctx.translate(viewW / 2, viewH / 2);
    ctx.rotate(effects.damageArcAngle);
    ctx.globalAlpha = Math.min(0.85, effects.damageArcTimer * 2);
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(0, 0, Math.min(viewW, viewH) * 0.28, -0.55, 0.55);
    ctx.stroke();
    ctx.restore();
  }

  // Crosshair + Hitmarker
  if (viewer && viewer.alive && !viewer.inPlane) {
    if (!hideCrosshair) {
      ctx.save();
      ctx.translate(mouseScreenX, mouseScreenY);
      drawCrosshair(ctx, crosshair);
      if (effects.hitmarkerTimer > 0) drawHitmarker(ctx, effects.hitmarkerColor);
      ctx.restore();
    } else if (effects.hitmarkerTimer > 0) {
      ctx.save();
      ctx.translate(viewW / 2, viewH / 2);
      drawHitmarker(ctx, effects.hitmarkerColor);
      ctx.restore();
    }
  }
}

function drawHitmarker(ctx: CanvasRenderingContext2D, color: string): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(-8, -8);
  ctx.lineTo(-3, -3);
  ctx.moveTo(8, -8);
  ctx.lineTo(3, -3);
  ctx.moveTo(-8, 8);
  ctx.lineTo(-3, 3);
  ctx.moveTo(8, 8);
  ctx.lineTo(3, 3);
  ctx.stroke();
}

export interface CrosshairInfo {
  spec: WeaponSpec | null;
  moving: boolean;
  recoil01: number;
  distPx: number;
  scoped: boolean;
}

const CROSSHAIR_TICK = 6;

function drawCrosshair(ctx: CanvasRenderingContext2D, info: CrosshairInfo | undefined): void {
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.lineWidth = 2;
  if (info && !info.spec) {
    // Fists: a dot
    ctx.beginPath();
    ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  if (info?.scoped) {
    // Sniper scope reticle: circle, centre dot, 4 long hairlines
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, Math.PI * 2);
    ctx.moveTo(-60, 0);
    ctx.lineTo(-8, 0);
    ctx.moveTo(8, 0);
    ctx.lineTo(60, 0);
    ctx.moveTo(0, -60);
    ctx.lineTo(0, -8);
    ctx.moveTo(0, 8);
    ctx.lineTo(0, 60);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 1.8, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const gap = info?.spec ? crosshairGapPx(info.spec, info.moving, info.recoil01, info.distPx) : 4;
  ctx.beginPath();
  ctx.moveTo(-gap - CROSSHAIR_TICK, 0);
  ctx.lineTo(-gap, 0);
  ctx.moveTo(gap, 0);
  ctx.lineTo(gap + CROSSHAIR_TICK, 0);
  ctx.moveTo(0, -gap - CROSSHAIR_TICK);
  ctx.lineTo(0, -gap);
  ctx.moveTo(0, gap);
  ctx.lineTo(0, gap + CROSSHAIR_TICK);
  ctx.stroke();
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const SMOKE_PUFFS = 12;
const SMOKE_DRIFT = 6;

export function renderSmokeCloud(
  ctx: CanvasRenderingContext2D,
  s: { id: string; x: number; y: number; r: number; timer: number },
  timeSec: number,
): void {
  const fade = Math.min(1, s.timer / 1.5);
  let seed = hashString(String(s.id)) || 1;
  const rnd = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  ctx.save();
  // Flat base disc guarantees full occlusion over the whole radius.
  ctx.globalAlpha = 0.85 * fade;
  ctx.fillStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < SMOKE_PUFFS; i++) {
    // Keep puff + drift inside s.r so the covered area is unchanged.
    const puffR = s.r * (0.35 + rnd() * 0.15);
    const maxOff = Math.max(0, s.r - puffR - SMOKE_DRIFT);
    const ang = rnd() * Math.PI * 2;
    const dist = i === 0 ? 0 : Math.sqrt(rnd()) * maxOff;
    const alpha = 0.55 + rnd() * 0.25;
    // Drift on a single axis-bounded sin so |drift| <= SMOKE_DRIFT overall.
    const dph = timeSec + i;
    const x = s.x + Math.cos(ang) * dist + (Math.sin(dph) * SMOKE_DRIFT) / Math.SQRT2;
    const y = s.y + Math.sin(ang) * dist + (Math.cos(dph * 0.9 + i) * SMOKE_DRIFT) / Math.SQRT2;
    ctx.globalAlpha = alpha * fade;
    ctx.beginPath();
    ctx.arc(x, y, puffR, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
