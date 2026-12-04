import { VEST_SPECS, type AmmoType, type BoosterId, type GunId, type ThrowableId, type VestLevel } from '../sim/constants';
import type { LootDrop, PlayerEntity } from '../sim/types';
import { PALETTE } from './palette';
import type { HandPose, HeldKind } from './handPoses';

/**
 * Renders a detailed vector ground-loot token + icon for every pickup category.
 */
export function renderLootToken(ctx: CanvasRenderingContext2D, drop: LootDrop, timeSec: number): void {
  const vestLevel: VestLevel = drop.armorLevel ?? 1;
  const accent =
    drop.kind === 'gun'
      ? PALETTE.lootGun
      : drop.kind === 'ammo'
        ? PALETTE.lootAmmo
        : drop.kind === 'armor'
          ? VEST_SPECS[vestLevel].color
          : drop.kind === 'booster'
            ? PALETTE.lootBooster
            : drop.kind === 'throwable'
              ? PALETTE.lootThrowable
              : PALETTE.lootMed;

  const pulse = 0.5 + 0.5 * Math.sin(timeSec * 4 + drop.x * 0.05);
  const radius = drop.kind === 'gun' ? 17 : 14.5;

  ctx.save();
  ctx.translate(drop.x, drop.y);

  // Subtle outer aura ring
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.25 + pulse * 0.25;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, radius + 2.5 + pulse * 1.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Token base disc
  ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Draw crisp vector icon inside token
  if (drop.kind === 'gun' && drop.gunId) {
    drawGunIcon(ctx, drop.gunId);
  } else if (drop.kind === 'ammo' && drop.ammoType) {
    drawAmmoIcon(ctx, drop.ammoType);
  } else if (drop.kind === 'armor') {
    drawArmorIcon(ctx, vestLevel);
  } else if (drop.kind === 'booster') {
    drawBoosterIcon(ctx, drop.boosterId ?? 'energy');
  } else if (drop.kind === 'bandage') {
    drawBandageIcon(ctx);
  } else if (drop.kind === 'medkit') {
    drawMedkitIcon(ctx);
  } else if (drop.kind === 'throwable') {
    drawThrowableIcon(ctx, drop.throwableId ?? 'frag');
  }

  // Tiny quantity/gun badge pill at bottom-right if stacked or named
  if (drop.kind === 'gun' && drop.gunId) {
    const shortTag =
      drop.gunId === 'shotgun'
        ? 'SG'
        : drop.gunId === 'sniper'
          ? 'SR'
          : drop.gunId.toUpperCase();
    ctx.font = '800 8px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fef08a';
    ctx.fillText(shortTag, 0, radius - 4);
  } else if (drop.kind === 'armor' && vestLevel > 0) {
    ctx.font = '800 8px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = VEST_SPECS[vestLevel].color;
    ctx.fillText(`L${vestLevel}`, 8, 9);
  } else if (drop.amount > 1) {
    ctx.font = '800 8px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(`x${drop.amount}`, 7, 8);
  }

  ctx.restore();
}

function drawGunIcon(ctx: CanvasRenderingContext2D, gunId: GunId): void {
  ctx.save();
  ctx.translate(0, -2);
  ctx.rotate(-0.42);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.2;

  if (gunId === 'pistol') {
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(-7, -4, 15, 4.5); // slide
    ctx.strokeRect(-7, -4, 15, 4.5);
    ctx.fillStyle = '#475569';
    ctx.fillRect(-7, 0.5, 5, 6.5); // grip
    ctx.strokeRect(-7, 0.5, 5, 6.5);
  } else if (gunId === 'smg') {
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(-9, -3.5, 16, 5); // receiver
    ctx.strokeRect(-9, -3.5, 16, 5);
    ctx.fillStyle = '#475569';
    ctx.fillRect(7, -2, 5, 2.5); // barrel
    ctx.fillRect(-2, 1.5, 3.5, 7); // stick mag
    ctx.fillRect(-9, 1.5, 4, 5.5); // grip
  } else if (gunId === 'shotgun') {
    ctx.fillStyle = '#92400e';
    ctx.fillRect(-13, -1.5, 8, 4.5); // stock
    ctx.fillRect(-2, 1.2, 6, 2.5); // pump
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(-6, -3, 19, 3.5); // barrel
    ctx.strokeRect(-6, -3, 19, 3.5);
  } else if (gunId === 'ar') {
    ctx.fillStyle = '#334155';
    ctx.fillRect(-13, -2, 6, 4.5); // stock
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(-7, -3.5, 14, 5); // body
    ctx.strokeRect(-7, -3.5, 14, 5);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(7, -2, 6, 2.5); // barrel
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(-1, 1.5, 4, 6.5); // curved mag proxy
  } else {
    // Sniper
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-13, -1.5, 6, 4); // stock
    ctx.fillStyle = '#64748b';
    ctx.fillRect(-7, -2.5, 11, 4); // receiver
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(4, -1.5, 11, 2); // long barrel
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(-4, -5.5, 8, 2.5); // scope
  }
  ctx.restore();
}

function drawAmmoIcon(ctx: CanvasRenderingContext2D, ammoType: AmmoType): void {
  ctx.save();
  if (ammoType === 'shells') {
    for (const dx of [-3.5, 3.5]) {
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(dx - 2.5, -6, 5, 9);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(dx - 2.5, 3, 5, 3);
    }
  } else if (ammoType === 'heavy') {
    for (const dx of [-3.5, 3.5]) {
      ctx.fillStyle = '#d97706';
      ctx.fillRect(dx - 2, -2, 4, 8);
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.moveTo(dx - 2, -2);
      ctx.lineTo(dx, -7);
      ctx.lineTo(dx + 2, -2);
      ctx.fill();
    }
  } else {
    const color = ammoType === 'rifle' ? '#84cc16' : '#fbbf24';
    for (const dx of [-4.5, 0, 4.5]) {
      ctx.fillStyle = color;
      ctx.fillRect(dx - 1.5, -3, 3, 8);
      ctx.fillStyle = '#fef3c7';
      ctx.beginPath();
      ctx.moveTo(dx - 1.5, -3);
      ctx.lineTo(dx, -6.5);
      ctx.lineTo(dx + 1.5, -3);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawArmorIcon(ctx: CanvasRenderingContext2D, level: VestLevel): void {
  ctx.save();
  const fill = level === 3 ? '#1e293b' : level === 2 ? '#2563eb' : '#38bdf8';
  const trim = level === 3 ? '#facc15' : level === 2 ? '#93c5fd' : '#e0f2fe';
  ctx.fillStyle = fill;
  ctx.strokeStyle = trim;
  ctx.lineWidth = level === 3 ? 1.8 : 1.4;
  ctx.beginPath();
  ctx.moveTo(-6, -7);
  ctx.lineTo(-2.5, -7);
  ctx.lineTo(-1.5, -4);
  ctx.lineTo(1.5, -4);
  ctx.lineTo(2.5, -7);
  ctx.lineTo(6, -7);
  ctx.lineTo(7, -1);
  ctx.lineTo(5.5, 7);
  ctx.lineTo(-5.5, 7);
  ctx.lineTo(-7, -1);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (level >= 2) {
    ctx.fillStyle = level === 3 ? '#facc15' : '#bfdbfe';
    ctx.fillRect(-3.5, -1, 7, 3);
  }
  if (level === 3) {
    ctx.fillStyle = '#fde047';
    ctx.fillRect(-4.5, 3, 9, 2);
  }
  ctx.restore();
}

function drawBoosterIcon(ctx: CanvasRenderingContext2D, boosterId: BoosterId): void {
  ctx.save();
  if (boosterId === 'energy') {
    // Energy Drink Can
    ctx.fillStyle = '#0ea5e9';
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 1.2;
    ctx.fillRect(-4, -6.5, 8, 13);
    ctx.strokeRect(-4, -6.5, 8, 13);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(-4, -6.5, 8, 2);
    // Lightning bolt
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.moveTo(1, -3);
    ctx.lineTo(-2, 0.5);
    ctx.lineTo(0.2, 0.5);
    ctx.lineTo(-1, 4.5);
    ctx.lineTo(2.2, 0);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fill();
  } else {
    // Painkiller Bottle
    ctx.fillStyle = '#f97316';
    ctx.strokeStyle = '#ffedd5';
    ctx.lineWidth = 1.2;
    ctx.fillRect(-5, -4, 10, 10.5);
    ctx.strokeRect(-5, -4, 10, 10.5);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-3.5, -7, 7, 3);
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(-1, -1.5, 2, 6);
    ctx.fillRect(-3, 0.5, 6, 2);
  }
  ctx.restore();
}

function drawBandageIcon(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.rotate(-0.45);
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1;
  ctx.fillRect(-7, -3.5, 14, 7);
  ctx.strokeRect(-7, -3.5, 14, 7);
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(-1.5, -2.5, 3, 5);
  ctx.fillRect(-2.5, -1.5, 5, 3);
  ctx.restore();
}

function drawMedkitIcon(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.2;
  ctx.fillRect(-7.5, -5, 15, 11);
  ctx.strokeRect(-7.5, -5, 15, 11);
  ctx.fillRect(-3, -7.5, 6, 2.5); // handle
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(-1.5, -3, 3, 7);
  ctx.fillRect(-3.5, -1, 7, 3);
  ctx.restore();
}

function drawThrowableIcon(ctx: CanvasRenderingContext2D, kind: ThrowableId): void {
  ctx.save();
  if (kind === 'frag') {
    ctx.fillStyle = '#16a34a';
    ctx.strokeStyle = '#052e16';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(0, 1, 5.5, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(-2, -7, 4, 2.5);
    ctx.strokeStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(3.5, -5.5, 2, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#94a3b8';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.2;
    ctx.fillRect(-4.5, -6, 9, 12);
    ctx.strokeRect(-4.5, -6, 9, 12);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(-4.5, -1, 9, 3);
  }
  ctx.restore();
}

const OUTLINE = '#0f172a';

function gunPart(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string, highlight?: string): void {
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
  ctx.strokeRect(x, y, w, h);
  if (highlight) {
    ctx.fillStyle = highlight;
    ctx.fillRect(x + 0.5, y + 0.5, w - 1, 1);
  }
}

interface MagRect {
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
}

/**
 * Draws the gun silhouette in gun-local space (hands excluded). Returns the mag rect + colour for the
 * reload drop; `hideMag` omits a separately drawn magazine while the dropping one is shown.
 */
function drawGunBody(ctx: CanvasRenderingContext2D, gunId: GunId, hideMag = false): MagRect {
  if (gunId === 'pistol') {
    gunPart(ctx, 12, -3, 14, 6, '#334155', '#94a3b8'); // slide
    gunPart(ctx, 14, -1.5, 10, 3, '#94a3b8'); // lighter inner tone
    gunPart(ctx, 12, 1.5, 4, 5, '#1e293b'); // grip
    gunPart(ctx, 24, -4, 2, 1.5, '#cbd5e1'); // front sight
    return { x: 12.5, y: 3, w: 3, h: 3, fill: '#1e293b' };
  }
  if (gunId === 'smg') {
    gunPart(ctx, 6, -2.5, 5, 5, '#475569'); // folded stock
    gunPart(ctx, 10, -4, 17, 8, '#1e293b', '#64748b');
    gunPart(ctx, 27, -2, 5, 4, '#64748b'); // barrel
    gunPart(ctx, 12, 3, 3.5, 4, '#1e293b'); // grip
    if (!hideMag) gunPart(ctx, 16, 4, 4, 6, '#475569'); // side mag
    gunPart(ctx, 22, -5.5, 3, 1.5, '#cbd5e1'); // sight
    return { x: 16, y: 4, w: 4, h: 6, fill: '#475569' };
  }
  if (gunId === 'shotgun') {
    gunPart(ctx, 5, -3.5, 10, 7, '#78350f', '#b45309'); // wood stock
    gunPart(ctx, 14, -3, 19, 6, '#334155', '#94a3b8');
    gunPart(ctx, 21, -4, 7, 8, '#92400e', '#d97706'); // wood pump
    gunPart(ctx, 31, -4.5, 2, 1.5, '#cbd5e1'); // bead sight
    return { x: 15, y: 3, w: 3, h: 3, fill: '#b91c1c' };
  }
  if (gunId === 'ar') {
    gunPart(ctx, 4, -3, 5, 6, '#334155'); // stock
    gunPart(ctx, 8, -3.5, 19, 7, '#1e293b', '#64748b');
    gunPart(ctx, 27, -2, 8, 4, '#475569', '#94a3b8'); // barrel
    if (!hideMag) gunPart(ctx, 17, 3.5, 4, 5, '#f59e0b'); // mag
    gunPart(ctx, 12, -5.5, 6, 2, '#cbd5e1'); // carry-sight
    return { x: 17, y: 3.5, w: 4, h: 5, fill: '#f59e0b' };
  }
  // sniper
  gunPart(ctx, 3, -3, 6, 6, '#1e293b'); // stock
  gunPart(ctx, 7, -3.5, 16, 7, '#1e293b', '#64748b');
  gunPart(ctx, 23, -1.8, 17, 3.6, '#475569', '#94a3b8'); // long barrel
  gunPart(ctx, 12, -6.5, 12, 3, '#38bdf8', '#e0f2fe'); // scope tube
  gunPart(ctx, 14, -4, 2, 1.5, '#64748b'); // mount
  return { x: 14, y: 3.5, w: 3, h: 4, fill: '#1e293b' };
}

function drawHand(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  ctx.fillStyle = color;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

/**
 * Renders detailed top-down weapon or held item silhouette in a player's hands.
 */
export function drawHeldItemInHands(
  ctx: CanvasRenderingContext2D,
  kind: HeldKind,
  gunId: GunId | null,
  throwableType: ThrowableId,
  playerColor: string,
  pose: HandPose,
  reloadProgress: number | null = null,
  boosterId?: BoosterId,
): void {
  if (gunId && kind === gunId) {
    const dropping = reloadProgress !== null && reloadProgress < 0.5;
    ctx.save();
    ctx.translate(pose.gunOffsetX, 0);
    ctx.rotate(pose.gunTilt);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.5;
    const mag = drawGunBody(ctx, gunId, dropping);
    if (dropping) {
      ctx.save();
      ctx.globalAlpha = 1 - reloadProgress;
      ctx.fillStyle = mag.fill;
      ctx.fillRect(mag.x, mag.y + 8 * reloadProgress, mag.w, mag.h);
      ctx.restore();
    }
    ctx.restore();

    ctx.save();
    drawHand(ctx, pose.back.x, pose.back.y, 4.8, playerColor);
    drawHand(ctx, pose.front.x, pose.front.y, 4.8, playerColor);
    ctx.restore();
    return;
  }

  ctx.save();
  // Items held between the hands follow the hand midpoint (heal orbit, poses).
  const mx = (pose.front.x + pose.back.x) / 2;
  const my = (pose.front.y + pose.back.y) / 2;
  if (kind === 'med') {
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.6;
    ctx.fillRect(mx - 2, my - 6, 9, 12);
    ctx.strokeRect(mx - 2, my - 6, 9, 12);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(mx + 1.5, my - 3.5, 2, 7);
    ctx.fillRect(mx - 1, my - 1, 7, 2);
  } else if (kind === 'booster') {
    ctx.fillStyle = boosterId === 'painkiller' ? '#f97316' : '#0ea5e9';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.6;
    ctx.fillRect(mx - 1, my - 5, 8, 10);
    ctx.strokeRect(mx - 1, my - 5, 8, 10);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(mx + 1.5, my - 2.5, 3, 5);
  }
  drawHand(ctx, pose.back.x, pose.back.y, 5.5, playerColor);
  drawHand(ctx, pose.front.x, pose.front.y, 5.5, playerColor);
  if (kind === 'throwable') {
    // Drawn after the hands so the grenade sits in the palm, not under it.
    ctx.fillStyle = throwableType === 'smoke' ? '#94a3b8' : '#16a34a';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(pose.front.x + 2, pose.front.y, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

const SLOT_BOX = 36;

/** Hotbar glyph for a slot, centred in a 36×36 box (caller scales for DPR). */
export function drawSlotIcon(ctx: CanvasRenderingContext2D, slot: number, inv: PlayerEntity['inventory']): void {
  ctx.save();
  ctx.translate(SLOT_BOX / 2, SLOT_BOX / 2);
  ctx.scale(1.25, 1.25);
  if (slot === 0 || slot === 1) {
    const g = inv.guns[slot];
    if (g) drawGunIcon(ctx, g.id);
  } else if (slot === 2) {
    drawFistGlyph(ctx);
  } else if (slot === 3) {
    drawThrowableIcon(ctx, inv.throwableType);
  } else if (slot === 4) {
    drawBandageIcon(ctx);
  } else if (slot === 5) {
    drawMedkitIcon(ctx);
  } else {
    drawBoosterIcon(ctx, slot === 6 ? 'energy' : 'painkiller');
  }
  ctx.restore();
}

/** Small kill-feed glyph for the eliminating weapon/cause, drawn into a 22×12 box. */
export function drawKillFeedIcon(ctx: CanvasRenderingContext2D, weaponId: string): void {
  ctx.save();
  ctx.translate(11, 6);
  ctx.scale(0.55, 0.55);
  if (weaponId === 'pistol' || weaponId === 'smg' || weaponId === 'shotgun' || weaponId === 'ar' || weaponId === 'sniper') {
    ctx.rotate(0.42); // undo the token tilt so the gun reads horizontally
    drawGunIcon(ctx, weaponId);
  } else if (weaponId === 'frag' || weaponId === 'smoke') {
    drawThrowableIcon(ctx, weaponId);
  } else if (weaponId === 'storm') {
    ctx.strokeStyle = '#a855f7';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.stroke();
  } else if (weaponId === 'fists') {
    drawFistGlyph(ctx);
  } else {
    // Explosions / unknown causes: a burst star
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 10 : 4.5;
      const a = (i / 10) * Math.PI * 2;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawFistGlyph(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#e2e8f0';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(-4, 0, 5, 0, Math.PI * 2);
  ctx.arc(5, -1, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}
