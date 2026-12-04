import {
  BUSH_REVEAL_RADIUS,
  ENERGY_DRINK_DURATION,
  getVisionRange,
  PAINKILLER_DURATION,
  PARACHUTE_DURATION,
  PLAYER_RADIUS,
  VEST_SPECS,
  WEAPON_SPECS,
  type VestLevel,
} from '../sim/constants';
import type { BushCircle, SimEvent } from '../sim/types';
import type { SnapshotPlayer, WorldSnapshot } from '../net/transport';
import { drawHeldItemInHands, renderLootToken } from './itemIcons';
import { PALETTE } from './palette';
import { drawFighterBody } from './playerSkins';

export interface VisualParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface VisualRing {
  x: number;
  y: number;
  startR: number;
  endR: number;
  color: string;
  life: number;
  maxLife: number;
}

export class EffectsPool {
  particles: VisualParticle[] = [];
  rings: VisualRing[] = [];
  hitmarkerTimer = 0;
  hitmarkerColor = '#ffffff';
  damageArcTimer = 0;
  damageArcAngle = 0;

  ingestEvents(events: SimEvent[], localPlayerId: string): void {
    for (const ev of events) {
      if (ev.type === 'SHOT_FIRED' && ev.weaponId !== 'fists') {
        this.particles.push({
          x: ev.x,
          y: ev.y,
          vx: Math.cos(ev.angle) * 60,
          vy: Math.sin(ev.angle) * 60,
          r: ev.weaponId === 'shotgun' ? 9 : 6,
          color: '#fef08a',
          life: 0.08,
          maxLife: 0.08,
        });
      } else if (ev.type === 'CRATE_BROKEN') {
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + Math.random() * 0.5;
          const sp = 70 + Math.random() * 90;
          this.particles.push({
            x: ev.x,
            y: ev.y,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp,
            r: 4 + Math.random() * 3,
            color: PALETTE.crateFill,
            life: 0.35,
            maxLife: 0.35,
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
        for (let i = 0; i < 14; i++) {
          const a = Math.random() * Math.PI * 2;
          const sp = 80 + Math.random() * 190;
          this.particles.push({
            x: ev.x,
            y: ev.y,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp,
            r: 5 + Math.random() * 6,
            color: i % 2 === 0 ? '#ef4444' : '#fde047',
            life: 0.45,
            maxLife: 0.45,
          });
        }
      } else if (ev.type === 'DASH') {
        this.rings.push({
          x: ev.x,
          y: ev.y,
          startR: PLAYER_RADIUS,
          endR: PLAYER_RADIUS + 14,
          color: 'rgba(255,255,255,0.65)',
          life: 0.22,
          maxLife: 0.22,
        });
      } else if (ev.type === 'HIT_CONFIRMED' && ev.attackerId === localPlayerId) {
        this.hitmarkerTimer = 0.14;
        this.hitmarkerColor = ev.isKill ? '#ef4444' : ev.armorBroken ? '#38bdf8' : '#ffffff';
      } else if (ev.type === 'DAMAGE_TAKEN' && ev.victimId === localPlayerId && ev.amount >= 2) {
        this.damageArcTimer = 0.38;
        this.damageArcAngle = ev.sourceAngle;
      }
    }
  }

  update(dt: number): void {
    if (this.hitmarkerTimer > 0) this.hitmarkerTimer = Math.max(0, this.hitmarkerTimer - dt);
    if (this.damageArcTimer > 0) this.damageArcTimer = Math.max(0, this.damageArcTimer - dt);

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.92;
      p.vy *= 0.92;
      if (p.life <= 0) this.particles.splice(i, 1);
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) this.rings.splice(i, 1);
    }
  }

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
      ctx.restore();
    }

    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = p.life / p.maxLife;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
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

export function renderPlayersAndCombat(
  ctx: CanvasRenderingContext2D,
  snap: WorldSnapshot,
  viewer: SnapshotPlayer | undefined,
  bushes: BushCircle[],
  visionRadiusOverride?: number,
): void {
  const visionRadius =
    visionRadiusOverride ??
    (viewer ? getVisionRange(viewer.inventory, viewer.inPlane || viewer.isParachuting) : 1800);
  // Projectiles with tapered trails
  for (const p of snap.projectiles) {
    const tailLen = 24;
    const speed = Math.hypot(p.vx, p.vy) || 1;
    const tx = p.x - (p.vx / speed) * tailLen;
    const ty = p.y - (p.vy / speed) * tailLen;

    const grad = ctx.createLinearGradient(tx, ty, p.x, p.y);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(1, p.color);
    ctx.strokeStyle = grad;
    ctx.lineWidth = p.radius * 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();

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
    renderPlayerAvatar(ctx, p, viewer?.id === p.id, snap.elapsed);
  }

  for (const p of snap.players) {
    if (!p.alive || !p.isParachuting) continue;
    if (isHiddenFromViewer(p, viewer, bushes, visionRadius)) continue;
    renderParachutingPlayer(ctx, p);
  }

  // Smoke clouds above players
  for (const s of snap.smokes) {
    const fade = Math.min(1, s.timer / 1.5);
    ctx.save();
    ctx.globalAlpha = 0.85 * fade;
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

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

function isHiddenFromViewer(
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

function renderPlayerAvatar(ctx: CanvasRenderingContext2D, p: SnapshotPlayer, isLocal: boolean, timeSec: number): void {
  ctx.save();
  ctx.translate(p.x, p.y);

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
  ctx.rotate(p.aimAngle);

  const slot = p.inventory.activeSlot;
  const activeGun = slot === 0 || slot === 1 ? p.inventory.guns[slot]?.id ?? null : null;
  if (!p.inWater) {
    drawHeldItemInHands(ctx, slot, activeGun, p.inventory.throwableType, p.color);
  }
  drawFighterBody(ctx, p.skin ?? 'ranger', p.color, (p.armorLevel ?? 0) as VestLevel, isLocal);

  ctx.restore();

  // Name tag & mini health bar for other players
  if (!isLocal) {
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.fillText(p.name, 0, -PLAYER_RADIUS - 10);
  } else if (p.reloadTimer > 0 || p.healTimer > 0) {
    const isReload = p.reloadTimer > 0;
    const slotId = p.inventory.activeSlot;
    const maxT = isReload
      ? (slotId === 0 || slotId === 1 ? WEAPON_SPECS[p.inventory.guns[slotId]?.id ?? 'pistol'].reloadTime : 1.5)
      : slotId === 5
        ? 3.5
        : slotId === 6
          ? ENERGY_DRINK_DURATION
          : slotId === 7
            ? PAINKILLER_DURATION
            : 1.8;
    const progress = 1 - (isReload ? p.reloadTimer : p.healTimer) / maxT;
    ctx.strokeStyle = isReload ? '#facc15' : slotId >= 6 ? '#f59e0b' : '#22c55e';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, PLAYER_RADIUS + 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
    ctx.stroke();
  }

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

  // Segmented 6-panel tactical parachute canopy
  const canopyR = PLAYER_RADIUS + 11;
  for (let i = 0; i < 6; i++) {
    const a0 = (i / 6) * Math.PI * 2;
    const a1 = ((i + 1) / 6) * Math.PI * 2;
    ctx.fillStyle = i % 2 === 0 ? p.color : '#e2e8f0';
    ctx.globalAlpha = 0.72;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, canopyR, a0, a1);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = '#0b0e14';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, canopyR, 0, Math.PI * 2);
  ctx.stroke();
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
    ctx.save();
    ctx.translate(mouseScreenX, mouseScreenY);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-10, 0);
    ctx.lineTo(-4, 0);
    ctx.moveTo(4, 0);
    ctx.lineTo(10, 0);
    ctx.moveTo(0, -10);
    ctx.lineTo(0, -4);
    ctx.moveTo(0, 4);
    ctx.lineTo(0, 10);
    ctx.stroke();

    if (effects.hitmarkerTimer > 0) {
      ctx.strokeStyle = effects.hitmarkerColor;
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
    ctx.restore();
  }
}
