import {
  AMMO_CAPS,
  AMMO_PICKUP_AMOUNT,
  BANDAGE_CAP,
  ENERGY_DRINK_CAP,
  MEDKIT_CAP,
  PAINKILLER_CAP,
  PICKUP_RADIUS,
  THROWABLE_CAP,
  VEST_SPECS,
  WEAPON_SPECS,
  WORLD_SIZE,
  type AmmoType,
  type GunId,
  type ThrowableId,
  type VestLevel,
} from './constants';
import type { SeededRng } from './rng';
import type { LootDrop, PlayerEntity, WallRect } from './types';

export function spawnCrateLoot(
  x: number,
  y: number,
  poiBias: string | undefined,
  rng: SeededRng,
  nextId: () => string,
): LootDrop[] {
  const drops: LootDrop[] = [];

  // Roll 1: Weapon + ammo
  const gunId = rollGunId(poiBias, rng);
  const gunSpec = WEAPON_SPECS[gunId];
  drops.push({
    id: nextId(),
    x: clampLootCoord(x - 16),
    y: clampLootCoord(y + rng.range(-10, 10)),
    kind: 'gun',
    gunId,
    ammoInMag: gunSpec.magSize,
    amount: 1,
  });

  if (gunSpec.ammoType) {
    drops.push({
      id: nextId(),
      x: clampLootCoord(x + 16),
      y: clampLootCoord(y + rng.range(-10, 10)),
      kind: 'ammo',
      ammoType: gunSpec.ammoType,
      amount: AMMO_PICKUP_AMOUNT[gunSpec.ammoType],
    });
  }

  // Roll 2: Utility (Lv1/Lv2/Lv3 vests, meds, boosters, throwables)
  if (rng.next() < 0.82) {
    const utilRoll = rng.next();
    const ux = clampLootCoord(x + rng.range(-18, 18));
    const uy = clampLootCoord(y + rng.range(-18, 18));

    if (utilRoll < 0.18) {
      drops.push({ id: nextId(), x: ux, y: uy, kind: 'armor', armorLevel: 1, armorAmount: VEST_SPECS[1].maxArmor, amount: 1 });
    } else if (utilRoll < 0.30) {
      drops.push({ id: nextId(), x: ux, y: uy, kind: 'armor', armorLevel: 2, armorAmount: VEST_SPECS[2].maxArmor, amount: 1 });
    } else if (utilRoll < 0.36) {
      drops.push({ id: nextId(), x: ux, y: uy, kind: 'armor', armorLevel: 3, armorAmount: VEST_SPECS[3].maxArmor, amount: 1 });
    } else if (utilRoll < 0.56) {
      drops.push({ id: nextId(), x: ux, y: uy, kind: 'bandage', amount: 2 });
    } else if (utilRoll < 0.66) {
      drops.push({ id: nextId(), x: ux, y: uy, kind: 'medkit', amount: 1 });
    } else if (utilRoll < 0.82) {
      drops.push({ id: nextId(), x: ux, y: uy, kind: 'booster', boosterId: 'energy', amount: 1 });
    } else if (utilRoll < 0.90) {
      drops.push({ id: nextId(), x: ux, y: uy, kind: 'booster', boosterId: 'painkiller', amount: 1 });
    } else {
      const throwableId: ThrowableId = rng.next() < 0.68 ? 'frag' : 'smoke';
      drops.push({ id: nextId(), x: ux, y: uy, kind: 'throwable', throwableId, amount: 1 });
    }
  }

  return drops;
}

export function spawnDeathLoot(
  player: PlayerEntity,
  walls: WallRect[],
  rng: SeededRng,
  nextId: () => string,
): LootDrop[] {
  const candidates: Omit<LootDrop, 'id' | 'x' | 'y'>[] = [];

  for (const gun of player.inventory.guns) {
    if (!gun) continue;
    candidates.push({ kind: 'gun', gunId: gun.id, ammoInMag: gun.ammoInMag, amount: 1 });
  }

  for (const ammoType of ['light', 'shells', 'rifle', 'heavy'] as AmmoType[]) {
    const qty = Math.floor(player.inventory.ammo[ammoType] * 0.5);
    if (qty > 0) {
      candidates.push({ kind: 'ammo', ammoType, amount: qty });
    }
  }

  if (player.inventory.bandages > 0) {
    candidates.push({ kind: 'bandage', amount: player.inventory.bandages });
  }
  if (player.inventory.medkits > 0) {
    candidates.push({ kind: 'medkit', amount: player.inventory.medkits });
  }
  if (player.inventory.energyDrinks > 0) {
    candidates.push({ kind: 'booster', boosterId: 'energy', amount: player.inventory.energyDrinks });
  }
  if (player.inventory.painkillers > 0) {
    candidates.push({ kind: 'booster', boosterId: 'painkiller', amount: player.inventory.painkillers });
  }
  if (player.inventory.throwableCount > 0) {
    candidates.push({
      kind: 'throwable',
      throwableId: player.inventory.throwableType,
      amount: player.inventory.throwableCount,
    });
  }
  if (player.armor > 0 && player.armorLevel > 0) {
    candidates.push({
      kind: 'armor',
      armorLevel: player.armorLevel,
      armorAmount: Math.max(25, Math.round(player.armor)),
      amount: 1,
    });
  }

  return candidates.map((item, idx) => {
    const angle = (idx / Math.max(1, candidates.length)) * Math.PI * 2 + rng.range(-0.2, 0.2);
    const dist = rng.range(26, 44);
    let lx = clampLootCoord(player.x + Math.cos(angle) * dist);
    let ly = clampLootCoord(player.y + Math.sin(angle) * dist);
    // Avoid dropping inside solid walls
    for (const wall of walls) {
      if (lx > wall.x - 10 && lx < wall.x + wall.w + 10 && ly > wall.y - 10 && ly < wall.y + wall.h + 10) {
        lx = clampLootCoord(player.x);
        ly = clampLootCoord(player.y);
        break;
      }
    }
    return { id: nextId(), x: lx, y: ly, ...item };
  });
}

export function tryPickupLoot(
  player: PlayerEntity,
  lootDrops: LootDrop[],
  manualInteract: boolean,
): LootDrop | null {
  if (!player.alive || player.inPlane || player.isParachuting) return null;

  let nearestGun: LootDrop | null = null;
  let nearestGunDistSq = PICKUP_RADIUS * PICKUP_RADIUS;

  for (let i = lootDrops.length - 1; i >= 0; i--) {
    const drop = lootDrops[i];
    const dx = drop.x - player.x;
    const dy = drop.y - player.y;
    const d2 = dx * dx + dy * dy;
    if (d2 > PICKUP_RADIUS * PICKUP_RADIUS) continue;

    if (drop.kind !== 'gun') {
      if (applyUtilityPickup(player, drop)) {
        lootDrops.splice(i, 1);
      }
      continue;
    }

    // Gun auto-fill into empty primary slot
    const emptySlot = player.inventory.guns[0] === null ? 0 : player.inventory.guns[1] === null ? 1 : -1;
    if (emptySlot !== -1 && drop.gunId) {
      player.inventory.guns[emptySlot] = {
        id: drop.gunId,
        ammoInMag: drop.ammoInMag ?? WEAPON_SPECS[drop.gunId].magSize,
      };
      if (player.inventory.activeSlot === 2) {
        player.inventory.activeSlot = emptySlot;
      }
      lootDrops.splice(i, 1);
      continue;
    }

    if (d2 < nearestGunDistSq) {
      nearestGunDistSq = d2;
      nearestGun = drop;
    }
  }

  // Manual swap when both gun slots are full
  if (manualInteract && nearestGun && nearestGun.gunId) {
    const swapSlot = player.inventory.activeSlot === 1 ? 1 : 0;
    const oldGun = player.inventory.guns[swapSlot];
    player.inventory.guns[swapSlot] = {
      id: nearestGun.gunId,
      ammoInMag: nearestGun.ammoInMag ?? WEAPON_SPECS[nearestGun.gunId].magSize,
    };
    player.inventory.activeSlot = swapSlot;
    player.reloadTimer = 0;
    player.reloadSlot = null;

    if (oldGun) {
      nearestGun.gunId = oldGun.id;
      nearestGun.ammoInMag = oldGun.ammoInMag;
      nearestGun.x = player.x;
      nearestGun.y = player.y;
    } else {
      const idx = lootDrops.indexOf(nearestGun);
      if (idx !== -1) lootDrops.splice(idx, 1);
    }
    return nearestGun;
  }

  return nearestGun;
}

function applyUtilityPickup(player: PlayerEntity, drop: LootDrop): boolean {
  const inv = player.inventory;

  switch (drop.kind) {
    case 'ammo': {
      if (!drop.ammoType) return false;
      const cap = AMMO_CAPS[drop.ammoType];
      if (inv.ammo[drop.ammoType] >= cap) return false;
      inv.ammo[drop.ammoType] = Math.min(cap, inv.ammo[drop.ammoType] + drop.amount);
      return true;
    }
    case 'armor': {
      const dropLevel: VestLevel = drop.armorLevel ?? (drop.armorAmount && drop.armorAmount >= 90 ? 3 : 1);
      const dropAmt = drop.armorAmount ?? VEST_SPECS[dropLevel].maxArmor;
      // Upgrade if higher vest level, or same level with higher durability, or unarmored
      if (player.armor <= 0 || dropLevel > player.armorLevel) {
        player.armorLevel = dropLevel;
        player.armor = Math.min(VEST_SPECS[dropLevel].maxArmor, dropAmt);
        return true;
      }
      if (dropLevel === player.armorLevel && dropAmt > player.armor) {
        player.armor = Math.min(VEST_SPECS[dropLevel].maxArmor, dropAmt);
        return true;
      }
      return false;
    }
    case 'booster': {
      const bid = drop.boosterId ?? 'energy';
      if (bid === 'energy') {
        if (inv.energyDrinks >= ENERGY_DRINK_CAP) return false;
        inv.energyDrinks = Math.min(ENERGY_DRINK_CAP, inv.energyDrinks + drop.amount);
        return true;
      }
      if (inv.painkillers >= PAINKILLER_CAP) return false;
      inv.painkillers = Math.min(PAINKILLER_CAP, inv.painkillers + drop.amount);
      return true;
    }
    case 'bandage': {
      if (inv.bandages >= BANDAGE_CAP) return false;
      inv.bandages = Math.min(BANDAGE_CAP, inv.bandages + drop.amount);
      return true;
    }
    case 'medkit': {
      if (inv.medkits >= MEDKIT_CAP) return false;
      inv.medkits = Math.min(MEDKIT_CAP, inv.medkits + drop.amount);
      return true;
    }
    case 'throwable': {
      const tid = drop.throwableId ?? 'frag';
      if (inv.throwableCount > 0 && inv.throwableType !== tid) {
        return false;
      }
      if (inv.throwableCount >= THROWABLE_CAP) return false;
      inv.throwableType = tid;
      inv.throwableCount = Math.min(THROWABLE_CAP, inv.throwableCount + drop.amount);
      return true;
    }
    default:
      return false;
  }
}

function rollGunId(poiBias: string | undefined, rng: SeededRng): GunId {
  const r = rng.next();
  if (poiBias === 'citadel') {
    if (r < 0.16) return 'pistol';
    if (r < 0.40) return 'smg';
    if (r < 0.60) return 'shotgun';
    if (r < 0.86) return 'ar';
    return 'sniper';
  }
  if (poiBias === 'cargo') {
    if (r < 0.18) return 'pistol';
    if (r < 0.52) return 'smg';
    if (r < 0.84) return 'shotgun';
    if (r < 0.96) return 'ar';
    return 'sniper';
  }
  if (r < 0.30) return 'pistol';
  if (r < 0.58) return 'smg';
  if (r < 0.78) return 'shotgun';
  if (r < 0.94) return 'ar';
  return 'sniper';
}

function clampLootCoord(v: number): number {
  return Math.max(40, Math.min(WORLD_SIZE - 40, v));
}
