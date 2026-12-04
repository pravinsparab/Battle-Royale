import { VEST_SPECS, type AmmoType, type BoosterId, type GunId, type ThrowableId, type VestLevel } from '../sim/constants';
import type { LootDrop } from '../sim/types';
import { PALETTE } from './palette';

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

/**
 * Renders detailed top-down weapon or held item silhouette in a player's hands.
 */
export function drawHeldItemInHands(
  ctx: CanvasRenderingContext2D,
  activeSlot: number,
  gunId: GunId | null,
  throwableType: ThrowableId,
  playerColor: string,
): void {
  if (gunId) {
    ctx.save();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;

    if (gunId === 'pistol') {
      ctx.fillStyle = '#334155';
      ctx.fillRect(12, -3, 14, 6);
      ctx.strokeRect(12, -3, 14, 6);
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(14, -2, 10, 4);
    } else if (gunId === 'smg') {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(10, -4, 17, 8);
      ctx.strokeRect(10, -4, 17, 8);
      ctx.fillStyle = '#64748b';
      ctx.fillRect(27, -2, 5, 4); // barrel tip
      ctx.fillStyle = '#475569';
      ctx.fillRect(16, 4, 4, 5); // side mag
    } else if (gunId === 'shotgun') {
      ctx.fillStyle = '#78350f'; // wood stock
      ctx.fillRect(7, -3.5, 9, 7);
      ctx.fillStyle = '#334155';
      ctx.fillRect(14, -3, 19, 6);
      ctx.strokeRect(14, -3, 19, 6);
      ctx.fillStyle = '#92400e';
      ctx.fillRect(21, -4, 7, 8); // pump grip
    } else if (gunId === 'ar') {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(8, -3.5, 19, 7);
      ctx.strokeRect(8, -3.5, 19, 7);
      ctx.fillStyle = '#475569';
      ctx.fillRect(27, -2, 8, 4); // rifle barrel
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(17, 3.5, 4, 4.5); // mag accent
    } else {
      // Sniper
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(7, -3.5, 16, 7);
      ctx.strokeRect(7, -3.5, 16, 7);
      ctx.fillStyle = '#475569';
      ctx.fillRect(23, -1.8, 17, 3.6); // long precision barrel
      ctx.strokeRect(23, -1.8, 17, 3.6);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(13, -4.5, 9, 3); // scope highlight
    }

    // Two hands gripping weapon
    ctx.fillStyle = playerColor;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(14, 7, 5, 0, Math.PI * 2);
    ctx.arc(23, -4.5, 4.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Non-gun held items (Fists, Grenade, Bandage, Medkit)
  if (activeSlot === 3) {
    ctx.fillStyle = throwableType === 'smoke' ? '#94a3b8' : '#16a34a';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(20, 4, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (activeSlot === 4 || activeSlot === 5) {
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.6;
    ctx.fillRect(15, -6, 9, 12);
    ctx.strokeRect(15, -6, 9, 12);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(18.5, -3.5, 2, 7);
    ctx.fillRect(16, -1, 7, 2);
  } else if (activeSlot === 6 || activeSlot === 7) {
    ctx.fillStyle = activeSlot === 6 ? '#0ea5e9' : '#f97316';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.6;
    ctx.fillRect(16, -5, 8, 10);
    ctx.strokeRect(16, -5, 8, 10);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(18.5, -2.5, 3, 5);
  }

  ctx.fillStyle = playerColor;
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(17, 9, 5.5, 0, Math.PI * 2);
  ctx.arc(17, -9, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}
