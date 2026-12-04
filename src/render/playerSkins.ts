import { PLAYER_RADIUS, VEST_SPECS, type FighterSkinId, type VestLevel } from '../sim/constants';

export interface BodyAnim {
  timeSec: number;
  walkPhase: number;
  speed01: number;
  hitFlash: number;
}

const STILL: BodyAnim = { timeSec: 0, walkPhase: 0, speed01: 0, hitFlash: 0 };
const SHOULDER_SWING = 1.5;
const BACKPACK_SWAY = 1;
const HIT_FLASH_MAX = 0.08;

/**
 * Renders top-down tactical fighter gear, vest armor shoulders, backpack, and helmet visor
 * in local rotated coordinates (facing +X). `anim` drives the stride counter-swing and hit flash.
 */
export function drawFighterBody(
  ctx: CanvasRenderingContext2D,
  skin: FighterSkinId,
  color: string,
  armorLevel: VestLevel,
  isLocal: boolean,
  anim: BodyAnim = STILL,
): void {
  const outline = isLocal ? '#ffffff' : '#0b0e14';
  const r = PLAYER_RADIUS;
  const stride = Math.sin(anim.walkPhase) * anim.speed01;
  // Shoulders counter-swing along the facing axis; backpack sways side to side.
  const bobMul = skin === 'juggernaut' ? 1.6 : 1;
  const swing = stride * SHOULDER_SWING * bobMul;
  const sway = stride * BACKPACK_SWAY * bobMul;
  const t = anim.timeSec;

  if (skin === 'ace') {
    // 3-segment scarf trailing -X, swaying with the walk cycle
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    let sx = -r + 2;
    let sy = 0;
    ctx.moveTo(sx, sy);
    for (let i = 1; i <= 3; i++) {
      sx -= 5;
      sy = Math.sin(anim.walkPhase - i * 0.9) * 3 * i * (0.4 + anim.speed01);
      ctx.lineTo(sx, sy);
    }
    ctx.stroke();
    ctx.lineCap = 'butt';
  }

  // 1. Tactical backpack at rear (-X)
  ctx.fillStyle = '#1e293b';
  ctx.strokeStyle = '#0b0e14';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(-r - 4, -9 + sway, 9, 18, 3);
  ctx.fill();
  ctx.stroke();

  // 2. Shoulder pads / Vest armor straps
  const shoulderColor = armorLevel > 0 ? VEST_SPECS[armorLevel].color : '#334155';
  ctx.fillStyle = shoulderColor;
  ctx.strokeStyle = '#0b0e14';
  ctx.lineWidth = 1.8;

  if (skin === 'juggernaut') {
    ctx.beginPath();
    ctx.roundRect(-9 + swing, -r - 3, 18, 7, 3);
    ctx.roundRect(-9 - swing, r - 4, 18, 7, 3);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.ellipse(swing, -r + 2, 9, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(-swing, r - 2, 9, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // 3. Base torso/helmet silhouette
  ctx.fillStyle = color;
  ctx.strokeStyle = outline;
  ctx.lineWidth = isLocal ? 3 : 2.5;
  ctx.beginPath();
  if (skin === 'juggernaut') {
    // Octagonal reinforced armor frame
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  } else if (skin === 'phantom') {
    // Hooded cowl narrowing slightly toward front (+X)
    ctx.moveTo(r + 1, 0);
    ctx.quadraticCurveTo(r - 2, -r + 1, -4, -r + 1);
    ctx.arc(-4, 0, r - 1, -Math.PI / 2, Math.PI / 2, true);
    ctx.quadraticCurveTo(r - 2, r - 1, r + 1, 0);
    ctx.closePath();
  } else {
    ctx.arc(0, 0, r, 0, Math.PI * 2);
  }
  ctx.fill();
  if (anim.hitFlash > 0) {
    ctx.save();
    ctx.globalAlpha = 0.75 * Math.min(1, anim.hitFlash / HIT_FLASH_MAX);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();
  }
  ctx.stroke();

  // 4. Helmet crest / visor / tactical markings (facing +X)
  if (skin === 'ranger') {
    // Dark tactical helmet cap + forward cyan/white visor slit
    ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
    ctx.beginPath();
    ctx.arc(-1, 0, r * 0.72, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.roundRect(6, -8, 6, 16, 2.5);
    ctx.fill();

    // Antenna from (-6,-10) swaying +/-0.2 rad
    ctx.save();
    ctx.translate(-6, -10);
    ctx.rotate(Math.sin(t * 3) * 0.2);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -9);
    ctx.stroke();
    ctx.restore();
  } else if (skin === 'striker') {
    // Sleek glowing volt-lime cyber visor wrap
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(2, 0, r * 0.68, -1.15, 1.15);
    ctx.lineTo(2, 0);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#c8ff00';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(1, 0, r - 4, -0.9, 0.9);
    ctx.stroke();

    // Moving 2px scanline across the visor
    const scanY = ((t * 0.8) % 1) * 14 - 7;
    ctx.fillStyle = 'rgba(200,255,0,0.85)';
    ctx.fillRect(2, scanY, 9, 2);
  } else if (skin === 'phantom') {
    // Stealth cowl seam + twin glowing night-vision optics
    ctx.strokeStyle = 'rgba(11, 14, 20, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-r + 3, 0);
    ctx.lineTo(r - 4, 0);
    ctx.stroke();

    ctx.save();
    ctx.globalAlpha = 0.6 + 0.4 * Math.sin(4 * t);
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(9, -4.5, 2.6, 0, Math.PI * 2);
    ctx.arc(9, 4.5, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (skin === 'juggernaut') {
    // Heavy face shield bar + center rivet plate
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.roundRect(-6, -10, 12, 20, 3);
    ctx.fill();

    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.roundRect(7, -8, 5, 16, 1.5);
    ctx.fill();
  } else if (skin === 'ace') {
    // Flight helmet center racing stripe + pilot goggles
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-r + 4, -2.5, r * 1.4, 5);
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(7, -9, 5.5, 7.5, 2);
    ctx.roundRect(7, 1.5, 5.5, 7.5, 2);
    ctx.fill();
  } else if (skin === 'viper') {
    // Rear aero fins (flicker at 8 Hz) + sharp crimson-eyed mask
    ctx.save();
    ctx.globalAlpha = Math.floor(t * 16) % 2 === 0 ? 1 : 0.55;
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.moveTo(13, 0);
    ctx.lineTo(3, -11);
    ctx.lineTo(3, 11);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#fb7185';
    ctx.beginPath();
    ctx.moveTo(10, -2.5);
    ctx.lineTo(5, -7);
    ctx.lineTo(5, -2.5);
    ctx.moveTo(10, 2.5);
    ctx.lineTo(5, 7);
    ctx.lineTo(5, 2.5);
    ctx.fill();
  }

  // 5. Subtle specular highlight on helmet crown
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, r - 4, Math.PI * 1.05, Math.PI * 1.55);
  ctx.stroke();
}

/**
 * Generates inline SVG markup matching each FighterSkinId for Lobby preview & selector buttons.
 */
export function renderFighterBadgeSvg(skin: FighterSkinId, color: string): string {
  let detail = '';
  if (skin === 'ranger') {
    detail = `<circle cx="-1" cy="0" r="12" fill="rgba(15,23,42,0.45)"/><rect x="6" y="-8" width="6" height="16" rx="2.5" fill="#e2e8f0"/>`;
  } else if (skin === 'striker') {
    detail = `<path d="M 2 -11 A 12 12 0 0 1 2 11 Z" fill="#0f172a"/><path d="M 9 -10 A 14 14 0 0 1 9 10" fill="none" stroke="#c8ff00" stroke-width="3" stroke-linecap="round"/>`;
  } else if (skin === 'phantom') {
    detail = `<line x1="-15" y1="0" x2="14" y2="0" stroke="rgba(11,14,20,0.55)" stroke-width="2"/><circle cx="9" cy="-4.5" r="2.7" fill="#38bdf8"/><circle cx="9" cy="4.5" r="2.7" fill="#38bdf8"/>`;
  } else if (skin === 'juggernaut') {
    detail = `<rect x="-6" y="-10" width="12" height="20" rx="3" fill="#1e293b"/><rect x="7" y="-8" width="5" height="16" rx="1.5" fill="#facc15"/>`;
  } else if (skin === 'ace') {
    detail = `<rect x="-14" y="-2.5" width="24" height="5" fill="#ffffff"/><rect x="7" y="-9" width="5.5" height="7.5" rx="2" fill="#0f172a"/><rect x="7" y="1.5" width="5.5" height="7.5" rx="2" fill="#0f172a"/>`;
  } else {
    detail = `<polygon points="13,0 3,-11 3,11" fill="#0f172a"/><polygon points="10,-2.5 5,-7 5,-2.5" fill="#fb7185"/><polygon points="10,2.5 5,7 5,2.5" fill="#fb7185"/>`;
  }

  const bodyShape =
    skin === 'juggernaut'
      ? `<polygon points="17,-7 7,-17 -7,-17 -17,-7 -17,7 -7,17 7,17 17,7" fill="${color}" stroke="#ffffff" stroke-width="2.6"/>`
      : skin === 'phantom'
        ? `<path d="M 19 0 Q 16 -17 -4 -17 A 17 17 0 1 0 -4 17 Q 16 17 19 0 Z" fill="${color}" stroke="#ffffff" stroke-width="2.6"/>`
        : `<circle cx="0" cy="0" r="18" fill="${color}" stroke="#ffffff" stroke-width="2.8"/>`;

  return `
    <g>
      <rect x="-22" y="-9" width="9" height="18" rx="3" fill="#1e293b" stroke="#0b0e14" stroke-width="2"/>
      <ellipse cx="0" cy="-16" rx="8.5" ry="4.5" fill="#334155" stroke="#0b0e14" stroke-width="1.8"/>
      <ellipse cx="0" cy="16" rx="8.5" ry="4.5" fill="#334155" stroke="#0b0e14" stroke-width="1.8"/>
      ${bodyShape}
      ${detail}
    </g>
  `;
}
