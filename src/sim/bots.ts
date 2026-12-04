import { BUSH_REVEAL_RADIUS, FLIGHT_DURATION, getVisionRange, MAX_HP, WEAPON_SPECS } from './constants';
import type { StaticSpatialIndex } from './movement';
import type { SeededRng } from './rng';
import type { SpatialGrid } from './spatialGrid';
import { isOutsideStorm } from './storm';
import type { BotTier, CrateProp, MapData, PlayerEntity, PlayerInput, WorldState } from './types';
import { findNearestDryPoint, isPointInWater } from './water';

interface TierParams {
  reactionDelay: number;
  aimErrorRad: number;
  dashChance: number;
}

const TIER_PARAMS: Record<BotTier, TierParams> = {
  casual: { reactionDelay: 0.34, aimErrorRad: (9.5 * Math.PI) / 180, dashChance: 0.2 },
  standard: { reactionDelay: 0.24, aimErrorRad: (5.0 * Math.PI) / 180, dashChance: 0.6 },
  sharp: { reactionDelay: 0.17, aimErrorRad: (2.2 * Math.PI) / 180, dashChance: 0.9 },
};

export function computeBotInput(
  bot: PlayerEntity,
  dt: number,
  world: WorldState,
  staticIndex: StaticSpatialIndex,
  cratesGrid: SpatialGrid<CrateProp>,
  playersGrid: SpatialGrid<PlayerEntity>,
  rng: SeededRng,
): PlayerInput {
  const input: PlayerInput = {
    seq: ++bot.lastProcessedSeq,
    moveX: 0,
    moveY: 0,
    aimAngle: bot.aimAngle,
    fire: false,
    dash: false,
    reload: false,
    interact: false,
    jump: false,
    selectSlot: null,
  };

  if (!bot.alive) return input;

  // Parachute drop decision: stagger jumps evenly across the flight window
  if (bot.inPlane) {
    const targetDropTime = 1.2 + ((parseInt(bot.id.replace(/\D/g, ''), 10) || 1) % 9) * (FLIGHT_DURATION / 11);
    if (world.map.flightPath.elapsed >= targetDropTime) {
      input.jump = true;
    }
    return input;
  }

  if (bot.isParachuting) {
    const dx = world.storm.nextX - bot.x;
    const dy = world.storm.nextY - bot.y;
    const a = Math.atan2(dy, dx);
    input.moveX = Math.cos(a);
    input.moveY = Math.sin(a);
    return input;
  }

  const tier = TIER_PARAMS[bot.botTier ?? 'standard'];
  bot.botDecisionTimer = (bot.botDecisionTimer ?? 0) - dt;
  bot.botStrafeTimer = (bot.botStrafeTimer ?? 0) - dt;
  bot.botStuckTimer = (bot.botStuckTimer ?? 0) + dt;
  if ((bot.botUnstuckTimer ?? 0) > 0) bot.botUnstuckTimer = Math.max(0, (bot.botUnstuckTimer ?? 0) - dt);

  // Stuck detector
  if (bot.botStuckTimer >= 0.6) {
    const prev = bot.botStuckPos ?? { x: bot.x, y: bot.y };
    if (Math.hypot(bot.x - prev.x, bot.y - prev.y) < 8) {
      bot.botUnstuckTimer = 0.5;
      bot.botUnstuckAngle = bot.aimAngle + (rng.next() > 0.5 ? Math.PI * 0.65 : -Math.PI * 0.65);
      if (bot.dashCooldown <= 0 && rng.next() < 0.4) input.dash = true;
    }
    bot.botStuckPos = { x: bot.x, y: bot.y };
    bot.botStuckTimer = 0;
  }

  // Spot nearest visible enemy
  const enemy = findNearestVisibleEnemy(bot, world, playersGrid);
  if (enemy) {
    if (bot.botTargetId !== enemy.id) {
      bot.botTargetId = enemy.id;
      bot.botSpotTimer = tier.reactionDelay;
    }
  } else {
    bot.botTargetId = null;
  }
  if ((bot.botSpotTimer ?? 0) > 0) bot.botSpotTimer = Math.max(0, (bot.botSpotTimer ?? 0) - dt);

  // State transition priorities
  const outside = isOutsideStorm(bot.x, bot.y, world.storm);
  const nearEdge =
    Math.hypot(bot.x - world.storm.activeX, bot.y - world.storm.activeY) > world.storm.activeR - 95;
  const hasGun = bot.inventory.guns[0] !== null || bot.inventory.guns[1] !== null;

  const canDirectHeal = bot.hp < 45 && (bot.inventory.bandages > 0 || bot.inventory.medkits > 0);
  const canBoostHeal = bot.hp < 85 && bot.boost < 35 && (bot.inventory.energyDrinks > 0 || bot.inventory.painkillers > 0);
  const safeToConsume = !enemy || Math.hypot(enemy.x - bot.x, enemy.y - bot.y) > 270;

  if (outside || (nearEdge && world.storm.subState === 'SHRINK')) {
    bot.botState = 'ROTATE_TO_ZONE';
  } else if ((canDirectHeal || canBoostHeal) && safeToConsume) {
    bot.botState = 'HEAL';
  } else if (enemy && (hasGun || Math.hypot(enemy.x - bot.x, enemy.y - bot.y) < 120)) {
    bot.botState = 'COMBAT';
  } else {
    bot.botState = 'LOOT';
  }

  // Execute active state
  let desiredMoveAngle = bot.aimAngle;
  let shouldMove = true;

  if (bot.inWater) {
    const dry = findNearestDryPoint(bot.x, bot.y, world.map);
    desiredMoveAngle = Math.atan2(dry.y - bot.y, dry.x - bot.x);
    shouldMove = true;
  } else if (bot.botState === 'HEAL') {
    const desiredSlot =
      bot.hp < 45 && bot.inventory.medkits > 0
        ? 5
        : bot.hp < 45 && bot.inventory.bandages > 0
          ? 4
          : bot.inventory.painkillers > 0
            ? 7
            : 6;
    if (bot.inventory.activeSlot !== desiredSlot) input.selectSlot = desiredSlot;
    else input.fire = true;
    shouldMove = desiredSlot >= 6;
  } else if (bot.botState === 'ROTATE_TO_ZONE') {
    desiredMoveAngle = Math.atan2(world.storm.nextY - bot.y, world.storm.nextX - bot.x);
    if (enemy && hasGun && (bot.botSpotTimer ?? 0) <= 0) {
      selectBestGun(bot, Math.hypot(enemy.x - bot.x, enemy.y - bot.y), input);
      aimAndFireAt(bot, enemy, tier, input, rng);
    }
  } else if (bot.botState === 'COMBAT' && enemy) {
    const dist = Math.hypot(enemy.x - bot.x, enemy.y - bot.y);
    selectBestGun(bot, dist, input);

    const optRange = getOptimalRange(bot);
    const toEnemyAngle = Math.atan2(enemy.y - bot.y, enemy.x - bot.x);

    if ((bot.botStrafeTimer ?? 0) <= 0) {
      bot.botStrafeDir = rng.next() > 0.5 ? 1 : -1;
      bot.botStrafeTimer = rng.range(0.9, 1.5);
    }
    const strafe = (bot.botStrafeDir ?? 1) * (Math.PI * 0.48);

    if (dist > optRange + 55) desiredMoveAngle = toEnemyAngle + strafe * 0.45;
    else if (dist < optRange - 55) desiredMoveAngle = toEnemyAngle + Math.PI - strafe * 0.45;
    else desiredMoveAngle = toEnemyAngle + strafe;

    if (bot.hp < 50 && bot.dashCooldown <= 0 && rng.next() < tier.dashChance * dt * 2) {
      input.dash = true;
    }

    if ((bot.botSpotTimer ?? 0) <= 0) {
      aimAndFireAt(bot, enemy, tier, input, rng);
    }
  } else {
    // LOOT
    const target = findLootOrCrateTarget(bot, world, cratesGrid);
    if (target) {
      desiredMoveAngle = Math.atan2(target.y - bot.y, target.x - bot.x);
      if (target.isCrate && Math.hypot(target.x - bot.x, target.y - bot.y) < 120) {
        if (!hasGun && bot.inventory.activeSlot !== 2) input.selectSlot = 2;
        input.aimAngle = desiredMoveAngle;
        input.fire = true;
      } else {
        input.aimAngle = desiredMoveAngle;
      }
      if (!hasGun && bot.inventory.guns[0]) input.selectSlot = 0;
    } else {
      desiredMoveAngle = Math.atan2(world.storm.nextY - bot.y, world.storm.nextX - bot.x);
      input.aimAngle = desiredMoveAngle;
    }
  }

  if ((bot.botUnstuckTimer ?? 0) > 0 && bot.botUnstuckAngle !== undefined) {
    desiredMoveAngle = bot.botUnstuckAngle;
  }

  if (shouldMove) {
    const steered = steerWithWhiskers(
      bot.x,
      bot.y,
      desiredMoveAngle,
      staticIndex,
      cratesGrid,
      world.map,
      !bot.inWater,
    );
    input.moveX = Math.cos(steered);
    input.moveY = Math.sin(steered);
  }

  // Opportunistic reload when idle
  const slot = bot.inventory.activeSlot;
  if (
    bot.botState !== 'COMBAT' &&
    (slot === 0 || slot === 1) &&
    bot.inventory.guns[slot] &&
    bot.inventory.guns[slot]!.ammoInMag < WEAPON_SPECS[bot.inventory.guns[slot]!.id].magSize
  ) {
    input.reload = true;
  }

  if (bot.hp >= MAX_HP && (bot.inventory.activeSlot === 4 || bot.inventory.activeSlot === 5)) {
    input.selectSlot = bot.inventory.guns[0] ? 0 : bot.inventory.guns[1] ? 1 : 2;
  }

  return input;
}

function findNearestVisibleEnemy(
  bot: PlayerEntity,
  world: WorldState,
  playersGrid: SpatialGrid<PlayerEntity>,
): PlayerEntity | null {
  const visionRadius = Math.min(960, getVisionRange(bot.inventory, false));
  const candidates = playersGrid.queryRadius(bot.x, bot.y, visionRadius);
  let best: PlayerEntity | null = null;
  let bestDistSq = visionRadius * visionRadius;

  for (const other of candidates) {
    if (other.id === bot.id || !other.alive || other.inPlane || other.isParachuting) continue;
    const d2 = (other.x - bot.x) ** 2 + (other.y - bot.y) ** 2;
    if (d2 >= bestDistSq) continue;

    // Respect stealth bushes unless close or recently fired
    if (other.bushRevealTimer <= 0 && d2 > BUSH_REVEAL_RADIUS * BUSH_REVEAL_RADIUS) {
      const hiddenInBush = world.map.bushes.some(
        (b) => Math.hypot(other.x - b.x, other.y - b.y) < b.r - 6,
      );
      if (hiddenInBush) continue;
    }

    bestDistSq = d2;
    best = other;
  }

  return best;
}

function findLootOrCrateTarget(
  bot: PlayerEntity,
  world: WorldState,
  cratesGrid: SpatialGrid<CrateProp>,
): { x: number; y: number; isCrate: boolean } | null {
  const hasGun = bot.inventory.guns[0] !== null || bot.inventory.guns[1] !== null;

  let bestLoot: { x: number; y: number; d2: number } | null = null;
  for (const drop of world.lootDrops) {
    if (drop.kind === 'gun' && bot.inventory.guns[0] && bot.inventory.guns[1]) continue;
    if (drop.kind === 'armor' && (drop.armorLevel ?? 1) <= bot.armorLevel && bot.armor >= 50) continue;
    if (!hasGun && drop.kind !== 'gun') continue;
    const d2 = (drop.x - bot.x) ** 2 + (drop.y - bot.y) ** 2;
    if (d2 < 460 * 460 && (!bestLoot || d2 < bestLoot.d2)) {
      bestLoot = { x: drop.x, y: drop.y, d2 };
    }
  }
  if (bestLoot) return { x: bestLoot.x, y: bestLoot.y, isCrate: false };

  let bestCrate: { x: number; y: number; d2: number } | null = null;
  for (const crate of cratesGrid.queryRadius(bot.x, bot.y, 460)) {
    if (crate.hp <= 0) continue;
    const d2 = (crate.x - bot.x) ** 2 + (crate.y - bot.y) ** 2;
    if (!bestCrate || d2 < bestCrate.d2) {
      bestCrate = { x: crate.x, y: crate.y, d2 };
    }
  }
  if (bestCrate) return { x: bestCrate.x, y: bestCrate.y, isCrate: true };

  return null;
}

function selectBestGun(bot: PlayerEntity, dist: number, input: PlayerInput): void {
  const g0 = bot.inventory.guns[0];
  const g1 = bot.inventory.guns[1];
  if (!g0 && !g1) {
    if (bot.inventory.activeSlot !== 2) input.selectSlot = 2;
    return;
  }
  if (g0 && !g1) {
    if (bot.inventory.activeSlot !== 0) input.selectSlot = 0;
    return;
  }
  if (!g0 && g1) {
    if (bot.inventory.activeSlot !== 1) input.selectSlot = 1;
    return;
  }

  // Both guns present: score by range suitability & ammo
  const score = (id: string, ammoInMag: number) => {
    if (ammoInMag <= 0) return -10;
    if (dist < 240 && (id === 'shotgun' || id === 'smg')) return 3;
    if (dist >= 240 && dist < 560 && (id === 'ar' || id === 'smg')) return 3;
    if (dist >= 560 && (id === 'sniper' || id === 'ar')) return 3;
    return 1;
  };
  const s0 = score(g0!.id, g0!.ammoInMag);
  const s1 = score(g1!.id, g1!.ammoInMag);
  const wanted = s1 > s0 ? 1 : 0;
  if (bot.inventory.activeSlot !== wanted) input.selectSlot = wanted;
}

function getOptimalRange(bot: PlayerEntity): number {
  const slot = bot.inventory.activeSlot;
  const id = slot === 0 || slot === 1 ? bot.inventory.guns[slot]?.id ?? 'fists' : 'fists';
  if (id === 'fists') return 30;
  if (id === 'shotgun') return 170;
  if (id === 'smg') return 260;
  if (id === 'pistol') return 300;
  if (id === 'ar') return 380;
  return 540;
}

function aimAndFireAt(
  bot: PlayerEntity,
  enemy: PlayerEntity,
  tier: TierParams,
  input: PlayerInput,
  rng: SeededRng,
): void {
  const dist = Math.hypot(enemy.x - bot.x, enemy.y - bot.y);
  const slot = bot.inventory.activeSlot;
  const gunId = slot === 0 || slot === 1 ? bot.inventory.guns[slot]?.id ?? 'fists' : 'fists';
  const speed = WEAPON_SPECS[gunId].projectileSpeed || 1000;
  const leadTime = (dist / speed) * 0.65;

  const targetX = enemy.x + enemy.vx * leadTime;
  const targetY = enemy.y + enemy.vy * leadTime;
  const baseAngle = Math.atan2(targetY - bot.y, targetX - bot.x);
  const jitter = rng.range(-tier.aimErrorRad, tier.aimErrorRad);
  input.aimAngle = baseAngle + jitter;
  input.fire = true;
}

function steerWithWhiskers(
  x: number,
  y: number,
  desiredAngle: number,
  staticIndex: StaticSpatialIndex,
  cratesGrid: SpatialGrid<CrateProp>,
  map: MapData,
  avoidWater: boolean,
): number {
  const offsets = [0, 0.49, -0.49, 1.02, -1.02];
  const feelerLen = 72;

  for (const offset of offsets) {
    const a = desiredAngle + offset;
    const tx = x + Math.cos(a) * feelerLen;
    const ty = y + Math.sin(a) * feelerLen;
    if (!isBlocked(tx, ty, staticIndex, cratesGrid, avoidWater ? map : undefined)) {
      return a;
    }
  }
  if (avoidWater) {
    for (const offset of offsets) {
      const a = desiredAngle + offset;
      const tx = x + Math.cos(a) * feelerLen;
      const ty = y + Math.sin(a) * feelerLen;
      if (!isBlocked(tx, ty, staticIndex, cratesGrid)) {
        return a;
      }
    }
  }
  return desiredAngle + Math.PI * 0.75;
}

function isBlocked(
  x: number,
  y: number,
  staticIndex: StaticSpatialIndex,
  cratesGrid: SpatialGrid<CrateProp>,
  avoidWaterMap?: MapData,
): boolean {
  if (x < 32 || y < 32 || x > 3168 || y > 3168) return true;
  if (avoidWaterMap && isPointInWater(x, y, avoidWaterMap)) return true;
  for (const w of staticIndex.walls.queryRadius(x, y, 28)) {
    if (x >= w.x - 16 && x <= w.x + w.w + 16 && y >= w.y - 16 && y <= w.y + w.h + 16) return true;
  }
  for (const r of staticIndex.rocks.queryRadius(x, y, 24)) {
    if (Math.hypot(x - r.x, y - r.y) < r.r + 16) return true;
  }
  for (const c of cratesGrid.queryRadius(x, y, 24)) {
    const h = c.size / 2 + 14;
    if (c.hp > 0 && x >= c.x - h && x <= c.x + h && y >= c.y - h && y <= c.y + h) return true;
  }
  return false;
}
