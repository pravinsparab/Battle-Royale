import type { GunId } from '../sim/constants';

export type HeldKind = GunId | 'fists' | 'throwable' | 'med' | 'booster';

export interface PoseInput {
  recoil: number;
  reloadProgress: number | null;
  throwT: number;
  healProgress: number | null;
  walkPhase: number;
  speed01: number;
}

export interface HandPose {
  front: { x: number; y: number };
  back: { x: number; y: number };
  gunOffsetX: number;
  gunTilt: number;
  oneHanded: boolean;
}

const RELOAD_MAX_TILT = (15 * Math.PI) / 180;
const MUZZLE: Record<GunId, number> = { pistol: 26, smg: 32, shotgun: 33, ar: 35, sniper: 40 };

/** Slots: 0/1 guns, 2 fists, 3 throwable, 4/5 med, 6/7 boosters. */
export function heldKindForSlot(activeSlot: number, gunId: GunId | null): HeldKind {
  if (activeSlot === 0 || activeSlot === 1) return gunId ?? 'fists';
  if (activeSlot === 3) return 'throwable';
  if (activeSlot === 4 || activeSlot === 5) return 'med';
  if (activeSlot === 6 || activeSlot === 7) return 'booster';
  return 'fists';
}

/** Local +X of the barrel tip, matching the silhouette drawn in itemIcons. */
export function muzzleOffset(gunId: GunId): number {
  return MUZZLE[gunId];
}

export function getHandPose(kind: HeldKind, input: PoseInput): HandPose {
  const { recoil, reloadProgress, throwT, healProgress, walkPhase, speed01 } = input;

  if (kind === 'fists' || kind === 'throwable' || kind === 'med' || kind === 'booster') {
    const front = { x: 17, y: -9 };
    const back = { x: 17, y: 9 };
    if (kind === 'fists') {
      const bob = Math.sin(walkPhase) * 3 * speed01;
      front.x += bob;
      back.x -= bob;
    } else if (kind === 'throwable') {
      front.y = 4;
      front.x = 20;
      if (throwT > 0) {
        if (throwT < 0.2) front.x += (throwT / 0.2) * 8;
        else front.x -= 6 * (1 - (throwT - 0.2) / 0.8);
      }
    } else if (healProgress !== null) {
      // Item raised toward the body while healing.
      const k = Math.sin(Math.PI * Math.min(1, Math.max(0, healProgress)));
      front.x -= 3 * k;
      back.x -= 3 * k;
    }
    return { front, back, gunOffsetX: 0, gunTilt: 0, oneHanded: false };
  }

  const oneHanded = kind === 'pistol';
  const front = oneHanded ? { x: 22 - recoil, y: 0 } : { x: 23 - recoil, y: -4.5 };
  let back = oneHanded ? { x: 10, y: 9 } : { x: 14 - recoil, y: 7 };
  if (kind === 'shotgun') back = { x: 24 - recoil, y: 6 }; // pump hand rides the gun
  let gunTilt = 0;
  if (reloadProgress !== null) {
    const s = Math.sin(Math.PI * Math.min(1, Math.max(0, reloadProgress)));
    gunTilt = s * RELOAD_MAX_TILT;
    back = { x: back.x - 5 * s, y: back.y - 4 * s };
  }
  return { front, back, gunOffsetX: -recoil, gunTilt, oneHanded };
}
