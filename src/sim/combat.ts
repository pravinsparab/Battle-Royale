import {
  BANDAGE_DURATION,
  BANDAGE_HEAL,
  BARREL_BLAST_RADIUS,
  BARREL_CHAIN_DELAY,
  BARREL_MAX_DAMAGE,
  BARREL_MIN_DAMAGE,
  BUSH_COMBAT_REVEAL_DURATION,
  ENERGY_DRINK_BOOST,
  ENERGY_DRINK_DURATION,
  FRAG_FUSE,
  FRAG_MAX_DAMAGE,
  FRAG_MIN_DAMAGE,
  FRAG_RADIUS,
  MAX_BOOST,
  MAX_HP,
  MEDKIT_DURATION,
  MEDKIT_HEAL,
  PAINKILLER_BOOST,
  PAINKILLER_DURATION,
  PLAYER_RADIUS,
  SMOKE_DURATION,
  SMOKE_FUSE,
  SMOKE_RADIUS,
  VEST_SPECS,
  WEAPON_SPECS,
  WORLD_SIZE,
} from './constants';
import { spawnCrateLoot, spawnDeathLoot } from './loot';
import type { StaticSpatialIndex } from './movement';
import type { SeededRng } from './rng';
import type { SpatialGrid } from './spatialGrid';
import type {
  BarrelProp,
  CrateProp,
  ImpactMaterial,
  PlayerEntity,
  PlayerInput,
  Projectile,
  WallRect,
  WorldState,
} from './types';

export interface CombatContext {
  world: WorldState;
  rng: SeededRng;
  staticIndex: StaticSpatialIndex;
  cratesGrid: SpatialGrid<CrateProp>;
  barrelsGrid: SpatialGrid<BarrelProp>;
  playersGrid: SpatialGrid<PlayerEntity>;
  nextId: (prefix: string) => string;
}

export function stepPlayerActions(
  player: PlayerEntity,
  input: PlayerInput,
  dt: number,
  ctx: CombatContext,
): void {
  if (!player.alive || player.inPlane || player.isParachuting) return;

  if (player.fireCooldown > 0) player.fireCooldown = Math.max(0, player.fireCooldown - dt);
  if (player.lastDamagedTimer > 0) {
    player.lastDamagedTimer = Math.max(0, player.lastDamagedTimer - dt);
    if (player.lastDamagedTimer === 0) player.lastDamagedById = null;
  }

  // Slot selection (0..7)
  if (input.selectSlot !== null && input.selectSlot >= 0 && input.selectSlot <= 7) {
    switchSlot(player, input.selectSlot);
  }

  // Players cannot fire, swing melee, throw grenades, reload, or heal/boost while swimming in water
  if (player.inWater) {
    player.healTimer = 0;
    player.healSlot = null;
    player.reloadTimer = 0;
    player.reloadSlot = null;
    return;
  }

  // Active heal / booster channel
  if (player.healTimer > 0) {
    player.healTimer = Math.max(0, player.healTimer - dt);
    if (player.healTimer === 0 && player.healSlot !== null) {
      completeHeal(player, player.healSlot);
      player.healSlot = null;
    }
    return;
  }

  // Start healing/boosting if slot 4..7 is active & fire pressed
  if (player.inventory.activeSlot >= 4 && player.inventory.activeSlot <= 7 && input.fire) {
    startHeal(player, player.inventory.activeSlot);
    return;
  }

  // Active reload timer
  if (player.reloadTimer > 0) {
    player.reloadTimer = Math.max(0, player.reloadTimer - dt);
    if (player.reloadTimer === 0 && player.reloadSlot !== null) {
      completeReload(player, player.reloadSlot);
      player.reloadSlot = null;
    }
    return;
  }

  const slot = player.inventory.activeSlot;
  if ((slot === 0 || slot === 1) && input.reload) {
    tryStartReload(player, slot);
    return;
  }

  if (!input.fire || player.fireCooldown > 0) return;

  if (slot === 3) {
    tryThrowGrenade(player, ctx);
    return;
  }

  if (slot === 2 || ((slot === 0 || slot === 1) && !player.inventory.guns[slot])) {
    performMeleeSwing(player, ctx);
    return;
  }

  if (slot === 0 || slot === 1) {
    const gun = player.inventory.guns[slot];
    if (!gun) return;
    if (gun.ammoInMag <= 0) {
      tryStartReload(player, slot);
      return;
    }
    fireGun(player, slot, ctx);
  }
}

function switchSlot(player: PlayerEntity, newSlot: number): void {
  if (newSlot === player.inventory.activeSlot) return;
  if ((newSlot === 0 || newSlot === 1) && !player.inventory.guns[newSlot]) return;
  if (newSlot === 3 && player.inventory.throwableCount <= 0) return;
  if (newSlot === 4 && (player.inventory.bandages <= 0 || player.hp >= MAX_HP)) return;
  if (newSlot === 5 && (player.inventory.medkits <= 0 || player.hp >= MAX_HP)) return;
  if (newSlot === 6 && (player.inventory.energyDrinks <= 0 || player.boost >= MAX_BOOST)) return;
  if (newSlot === 7 && (player.inventory.painkillers <= 0 || player.boost >= MAX_BOOST)) return;

  player.inventory.activeSlot = newSlot;
  player.reloadTimer = 0;
  player.reloadSlot = null;
  player.healTimer = 0;
  player.healSlot = null;

  if (newSlot >= 4 && newSlot <= 7) {
    startHeal(player, newSlot);
  }
}

function startHeal(player: PlayerEntity, slot: number): void {
  if (slot === 4 && player.inventory.bandages > 0 && player.hp < MAX_HP) {
    player.healSlot = 4;
    player.healTimer = BANDAGE_DURATION;
  } else if (slot === 5 && player.inventory.medkits > 0 && player.hp < MAX_HP) {
    player.healSlot = 5;
    player.healTimer = MEDKIT_DURATION;
  } else if (slot === 6 && player.inventory.energyDrinks > 0 && player.boost < MAX_BOOST) {
    player.healSlot = 6;
    player.healTimer = ENERGY_DRINK_DURATION;
  } else if (slot === 7 && player.inventory.painkillers > 0 && player.boost < MAX_BOOST) {
    player.healSlot = 7;
    player.healTimer = PAINKILLER_DURATION;
  }
}

function completeHeal(player: PlayerEntity, slot: number): void {
  if (slot === 4 && player.inventory.bandages > 0) {
    player.inventory.bandages -= 1;
    player.hp = Math.min(MAX_HP, player.hp + BANDAGE_HEAL);
  } else if (slot === 5 && player.inventory.medkits > 0) {
    player.inventory.medkits -= 1;
    player.hp = Math.min(MAX_HP, player.hp + MEDKIT_HEAL);
  } else if (slot === 6 && player.inventory.energyDrinks > 0) {
    player.inventory.energyDrinks -= 1;
    player.boost = Math.min(MAX_BOOST, player.boost + ENERGY_DRINK_BOOST);
  } else if (slot === 7 && player.inventory.painkillers > 0) {
    player.inventory.painkillers -= 1;
    player.boost = Math.min(MAX_BOOST, player.boost + PAINKILLER_BOOST);
  }
  // Auto-return to first available gun or fists
  if (player.inventory.guns[0]) player.inventory.activeSlot = 0;
  else if (player.inventory.guns[1]) player.inventory.activeSlot = 1;
  else player.inventory.activeSlot = 2;
}

function tryStartReload(player: PlayerEntity, slot: number): void {
  const gun = player.inventory.guns[slot];
  if (!gun) return;
  const spec = WEAPON_SPECS[gun.id];
  if (!spec.ammoType) return;
  if (gun.ammoInMag >= spec.magSize) return;
  if (player.inventory.ammo[spec.ammoType] <= 0) return;

  player.reloadSlot = slot;
  player.reloadTimer = spec.reloadTime;
}

function completeReload(player: PlayerEntity, slot: number): void {
  const gun = player.inventory.guns[slot];
  if (!gun) return;
  const spec = WEAPON_SPECS[gun.id];
  if (!spec.ammoType) return;

  const needed = spec.magSize - gun.ammoInMag;
  const available = player.inventory.ammo[spec.ammoType];
  const loaded = Math.min(needed, available);
  gun.ammoInMag += loaded;
  player.inventory.ammo[spec.ammoType] -= loaded;
}

function fireGun(player: PlayerEntity, slot: number, ctx: CombatContext): void {
  const gun = player.inventory.guns[slot];
  if (!gun) return;
  const spec = WEAPON_SPECS[gun.id];

  gun.ammoInMag -= 1;
  player.fireCooldown = spec.fireInterval;
  player.bushRevealTimer = BUSH_COMBAT_REVEAL_DURATION;

  const isMoving = Math.hypot(player.vx, player.vy) > 15;
  const spreadDeg = spec.baseSpreadDeg + (isMoving ? spec.moveBloomDeg : 0);
  const spreadRad = (spreadDeg * Math.PI) / 180;

  const muzzleDist = PLAYER_RADIUS + 10;
  const mx = player.x + Math.cos(player.aimAngle) * muzzleDist;
  const my = player.y + Math.sin(player.aimAngle) * muzzleDist;

  for (let i = 0; i < spec.pellets; i++) {
    const offset = ctx.rng.range(-spreadRad, spreadRad);
    const angle = player.aimAngle + offset;
    const vx = Math.cos(angle) * spec.projectileSpeed;
    const vy = Math.sin(angle) * spec.projectileSpeed;

    ctx.world.projectiles.push({
      id: ctx.nextId('proj'),
      ownerId: player.id,
      x: mx,
      y: my,
      prevX: player.x,
      prevY: player.y,
      vx,
      vy,
      radius: spec.bulletRadius,
      damage: spec.damage,
      distanceTraveled: 0,
      maxRange: spec.maxRange,
      color: spec.color,
    });
  }

  ctx.world.events.push({
    type: 'SHOT_FIRED',
    x: mx,
    y: my,
    angle: player.aimAngle,
    weaponId: gun.id,
    ownerId: player.id,
  });

  if (gun.ammoInMag === 0) {
    tryStartReload(player, slot);
  }
}

function performMeleeSwing(player: PlayerEntity, ctx: CombatContext): void {
  const spec = WEAPON_SPECS.fists;
  player.fireCooldown = spec.fireInterval;
  player.bushRevealTimer = BUSH_COMBAT_REVEAL_DURATION;

  const reach = spec.maxRange;
  const halfArc = (spec.baseSpreadDeg * Math.PI) / 360;

  // Hit crates in melee arc
  const nearCrates = ctx.cratesGrid.queryRadius(player.x, player.y, reach + 24);
  for (const crate of nearCrates) {
    if (crate.hp <= 0) continue;
    const dx = crate.x - player.x;
    const dy = crate.y - player.y;
    const dist = Math.hypot(dx, dy);
    if (dist > reach + crate.size * 0.5) continue;
    if (Math.abs(normalizeAngleDiff(Math.atan2(dy, dx), player.aimAngle)) <= halfArc + 0.35) {
      damageCrate(crate, spec.damage, ctx);
    }
  }

  // Hit barrels
  const nearBarrels = ctx.barrelsGrid.queryRadius(player.x, player.y, reach + 20);
  for (const barrel of nearBarrels) {
    if (barrel.hp <= 0) continue;
    const dx = barrel.x - player.x;
    const dy = barrel.y - player.y;
    if (Math.hypot(dx, dy) > reach + barrel.r) continue;
    if (Math.abs(normalizeAngleDiff(Math.atan2(dy, dx), player.aimAngle)) <= halfArc + 0.3) {
      damageBarrel(barrel, spec.damage, player.id);
    }
  }

  // Hit players
  const nearPlayers = ctx.playersGrid.queryRadius(player.x, player.y, reach + PLAYER_RADIUS);
  for (const target of nearPlayers) {
    if (target.id === player.id || !target.alive || target.inPlane || target.isParachuting) continue;
    const dx = target.x - player.x;
    const dy = target.y - player.y;
    if (Math.hypot(dx, dy) > reach + PLAYER_RADIUS) continue;
    if (Math.abs(normalizeAngleDiff(Math.atan2(dy, dx), player.aimAngle)) <= halfArc) {
      applyDamageToPlayer(target, spec.damage, player.id, 'fists', true, Math.atan2(-dy, -dx), ctx);
    }
  }

  ctx.world.events.push({
    type: 'SHOT_FIRED',
    x: player.x,
    y: player.y,
    angle: player.aimAngle,
    weaponId: 'fists',
    ownerId: player.id,
  });
}

function tryThrowGrenade(player: PlayerEntity, ctx: CombatContext): void {
  if (player.inventory.throwableCount <= 0) return;

  const kind = player.inventory.throwableType;
  player.inventory.throwableCount -= 1;
  player.fireCooldown = 0.5;
  player.bushRevealTimer = BUSH_COMBAT_REVEAL_DURATION;

  const throwSpeed = 480;
  ctx.world.grenades.push({
    id: ctx.nextId('nade'),
    ownerId: player.id,
    kind,
    x: player.x + Math.cos(player.aimAngle) * (PLAYER_RADIUS + 8),
    y: player.y + Math.sin(player.aimAngle) * (PLAYER_RADIUS + 8),
    vx: Math.cos(player.aimAngle) * throwSpeed,
    vy: Math.sin(player.aimAngle) * throwSpeed,
    fuseTimer: kind === 'frag' ? FRAG_FUSE : SMOKE_FUSE,
  });

  if (player.inventory.throwableCount <= 0) {
    if (player.inventory.guns[0]) player.inventory.activeSlot = 0;
    else if (player.inventory.guns[1]) player.inventory.activeSlot = 1;
    else player.inventory.activeSlot = 2;
  }
}

export function stepProjectiles(dt: number, ctx: CombatContext): void {
  const projs = ctx.world.projectiles;

  for (let i = projs.length - 1; i >= 0; i--) {
    const p = projs[i];
    p.prevX = p.x;
    p.prevY = p.y;
    const stepX = p.vx * dt;
    const stepY = p.vy * dt;
    p.x += stepX;
    p.y += stepY;
    p.distanceTraveled += Math.hypot(stepX, stepY);

    if (
      p.distanceTraveled >= p.maxRange ||
      p.x < 0 ||
      p.x > WORLD_SIZE ||
      p.y < 0 ||
      p.y > WORLD_SIZE
    ) {
      projs.splice(i, 1);
      continue;
    }

    const hit = findEarliestSegmentHit(p, ctx);
    if (!hit) continue;

    if (hit.kind !== 'player') {
      const material: ImpactMaterial =
        hit.kind === 'wall'
          ? hit.wall?.kind === 'container'
            ? 'metal'
            : 'stone'
          : hit.kind === 'rock'
            ? 'rock'
            : hit.kind === 'crate'
              ? 'wood'
              : 'metal';
      ctx.world.events.push({
        type: 'PROJECTILE_IMPACT',
        x: p.prevX + (p.x - p.prevX) * hit.t,
        y: p.prevY + (p.y - p.prevY) * hit.t,
        angle: Math.atan2(p.vy, p.vx),
        material,
      });
    }

    if (hit.kind === 'crate' && hit.crate) {
      damageCrate(hit.crate, p.damage, ctx);
    } else if (hit.kind === 'barrel' && hit.barrel) {
      damageBarrel(hit.barrel, p.damage, p.ownerId);
    } else if (hit.kind === 'player' && hit.player) {
      const sourceAngle = Math.atan2(p.prevY - hit.player.y, p.prevX - hit.player.x);
      applyDamageToPlayer(hit.player, p.damage, p.ownerId, 'gun', true, sourceAngle, ctx);
    }

    projs.splice(i, 1);
  }
}

export function stepGrenadesAndBarrels(dt: number, ctx: CombatContext): void {
  // Grenades
  const nades = ctx.world.grenades;
  for (let i = nades.length - 1; i >= 0; i--) {
    const g = nades[i];
    g.fuseTimer -= dt;
    const nx = g.x + g.vx * dt;
    const ny = g.y + g.vy * dt;

    // Simple wall bounce + drag
    const nearWalls = ctx.staticIndex.walls.queryRadius(nx, ny, 24);
    let bouncedX = false;
    let bouncedY = false;
    for (const w of nearWalls) {
      if (nx > w.x - 6 && nx < w.x + w.w + 6 && g.y > w.y - 6 && g.y < w.y + w.h + 6) bouncedX = true;
      if (g.x > w.x - 6 && g.x < w.x + w.w + 6 && ny > w.y - 6 && ny < w.y + w.h + 6) bouncedY = true;
    }
    if (bouncedX) g.vx = -g.vx * 0.55;
    else g.x = Math.max(12, Math.min(WORLD_SIZE - 12, nx));

    if (bouncedY) g.vy = -g.vy * 0.55;
    else g.y = Math.max(12, Math.min(WORLD_SIZE - 12, ny));

    g.vx *= Math.exp(-2.8 * dt);
    g.vy *= Math.exp(-2.8 * dt);

    if (g.fuseTimer <= 0) {
      if (g.kind === 'frag') {
        detonateExplosion(g.x, g.y, FRAG_RADIUS, FRAG_MAX_DAMAGE, FRAG_MIN_DAMAGE, g.ownerId, 'frag', ctx);
      } else {
        ctx.world.smokes.push({
          id: ctx.nextId('smoke'),
          x: g.x,
          y: g.y,
          r: SMOKE_RADIUS,
          timer: SMOKE_DURATION,
          maxTimer: SMOKE_DURATION,
        });
      }
      nades.splice(i, 1);
    }
  }

  // Smoke clouds
  const smokes = ctx.world.smokes;
  for (let i = smokes.length - 1; i >= 0; i--) {
    smokes[i].timer -= dt;
    if (smokes[i].timer <= 0) smokes.splice(i, 1);
  }

  // Barrel hit flash & chain timers
  for (const b of ctx.world.barrels) {
    if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - dt);
    if (b.detonateTimer > 0) {
      b.detonateTimer -= dt;
      if (b.detonateTimer <= 0 && b.hp <= 0) {
        detonateExplosion(
          b.x,
          b.y,
          BARREL_BLAST_RADIUS,
          BARREL_MAX_DAMAGE,
          BARREL_MIN_DAMAGE,
          b.triggeredById,
          'barrel',
          ctx,
        );
      }
    }
  }
  ctx.world.barrels = ctx.world.barrels.filter((b) => b.hp > 0 || b.detonateTimer > 0);

  for (const c of ctx.world.crates) {
    if (c.hitFlash > 0) c.hitFlash = Math.max(0, c.hitFlash - dt);
  }
  ctx.world.crates = ctx.world.crates.filter((c) => c.hp > 0);
}

export function applyDamageToPlayer(
  victim: PlayerEntity,
  rawDamage: number,
  attackerId: string | null,
  weaponLabel: string,
  useArmor: boolean,
  sourceAngle: number,
  ctx: CombatContext,
): void {
  if (!victim.alive || victim.inPlane || victim.isParachuting) return;

  let hpDamage = rawDamage;
  let armorBroken = false;

  if (useArmor && victim.armor > 0 && victim.armorLevel > 0) {
    const absorption = VEST_SPECS[victim.armorLevel].absorption;
    const absorbed = Math.min(victim.armor, rawDamage * absorption);
    victim.armor -= absorbed;
    hpDamage = rawDamage - absorbed;
    if (victim.armor <= 0) {
      victim.armor = 0;
      victim.armorLevel = 0;
      armorBroken = true;
    }
  }

  victim.hp = Math.max(0, victim.hp - hpDamage);
  if (attackerId && attackerId !== victim.id) {
    victim.lastDamagedById = attackerId;
    victim.lastDamagedTimer = 6.0;
    const attacker = ctx.world.players.find((p) => p.id === attackerId);
    if (attacker) attacker.damageDealt += Math.round(hpDamage);
  }

  ctx.world.events.push({
    type: 'DAMAGE_TAKEN',
    victimId: victim.id,
    sourceAngle,
    amount: hpDamage,
  });

  const isKill = victim.hp <= 0;
  if (attackerId && attackerId !== victim.id) {
    ctx.world.events.push({
      type: 'HIT_CONFIRMED',
      attackerId,
      x: victim.x,
      y: victim.y,
      hpDamage,
      armorBroken,
      isKill,
    });
  }

  if (isKill) {
    eliminatePlayer(victim, attackerId, weaponLabel, ctx);
  }
}

function eliminatePlayer(
  victim: PlayerEntity,
  attackerId: string | null,
  weaponId: string,
  ctx: CombatContext,
): void {
  if (!victim.alive) return;
  victim.alive = false;
  victim.placement = ctx.world.aliveCount;
  ctx.world.aliveCount = Math.max(0, ctx.world.aliveCount - 1);

  let killerName = 'The Storm';
  const effectiveKillerId = attackerId ?? victim.lastDamagedById;
  if (effectiveKillerId && effectiveKillerId !== victim.id) {
    const killer = ctx.world.players.find((p) => p.id === effectiveKillerId);
    if (killer) {
      killer.kills += 1;
      killerName = killer.name;
    }
  } else if (weaponId === 'barrel' || weaponId === 'frag') {
    killerName = victim.name;
  }

  ctx.world.events.push({
    type: 'ELIMINATED',
    victimId: victim.id,
    victimName: victim.name,
    killerId: effectiveKillerId,
    killerName,
    weaponId,
    placement: victim.placement,
  });

  const drops = spawnDeathLoot(victim, ctx.world.map.walls, ctx.rng, () => ctx.nextId('loot'));
  ctx.world.lootDrops.push(...drops);
}

function damageCrate(crate: CrateProp, damage: number, ctx: CombatContext): void {
  if (crate.hp <= 0) return;
  crate.hp -= damage;
  crate.hitFlash = 0.1;
  if (crate.hp <= 0) {
    crate.hp = 0;
    const drops = spawnCrateLoot(crate.x, crate.y, crate.poiBias, ctx.rng, () => ctx.nextId('loot'));
    ctx.world.lootDrops.push(...drops);
    ctx.world.events.push({ type: 'CRATE_BROKEN', x: crate.x, y: crate.y });
  }
}

function damageBarrel(barrel: BarrelProp, damage: number, attackerId: string | null): void {
  if (barrel.hp <= 0) return;
  barrel.hp -= damage;
  barrel.hitFlash = 0.1;
  barrel.triggeredById = attackerId;
  if (barrel.hp <= 0) {
    barrel.hp = 0;
    barrel.detonateTimer = 0.001; // trigger immediately this tick or after chain delay
  }
}

function detonateExplosion(
  x: number,
  y: number,
  radius: number,
  maxDmg: number,
  minDmg: number,
  attackerId: string | null,
  weaponId: string,
  ctx: CombatContext,
): void {
  ctx.world.events.push({ type: 'EXPLOSION', x, y, radius });

  for (const crate of ctx.cratesGrid.queryRadius(x, y, radius + 24)) {
    if (crate.hp <= 0) continue;
    const dist = Math.hypot(crate.x - x, crate.y - y);
    if (dist <= radius + crate.size * 0.5) {
      damageCrate(crate, maxDmg, ctx);
    }
  }

  for (const barrel of ctx.barrelsGrid.queryRadius(x, y, radius + 24)) {
    if (barrel.hp <= 0) continue;
    const dist = Math.hypot(barrel.x - x, barrel.y - y);
    if (dist <= radius + barrel.r) {
      barrel.hp = 0;
      barrel.triggeredById = attackerId;
      barrel.detonateTimer = BARREL_CHAIN_DELAY;
    }
  }

  for (const target of ctx.playersGrid.queryRadius(x, y, radius + PLAYER_RADIUS)) {
    if (!target.alive || target.inPlane || target.isParachuting) continue;
    const dist = Math.hypot(target.x - x, target.y - y);
    if (dist > radius + PLAYER_RADIUS) continue;
    const t = Math.min(1, dist / radius);
    const dmg = maxDmg - (maxDmg - minDmg) * t;
    const srcAngle = Math.atan2(y - target.y, x - target.x);
    applyDamageToPlayer(target, dmg, attackerId, weaponId, true, srcAngle, ctx);
  }
}

interface HitCandidate {
  t: number;
  kind: 'wall' | 'rock' | 'crate' | 'barrel' | 'player';
  wall?: WallRect;
  crate?: CrateProp;
  barrel?: BarrelProp;
  player?: PlayerEntity;
}

function findEarliestSegmentHit(p: Projectile, ctx: CombatContext): HitCandidate | null {
  let best: HitCandidate | null = null;
  const checkBest = (cand: HitCandidate | null) => {
    if (cand && (!best || cand.t < best.t)) best = cand;
  };

  for (const wall of ctx.staticIndex.walls.querySegment(p.prevX, p.prevY, p.x, p.y, p.radius)) {
    const t = segmentAabbT(
      p.prevX,
      p.prevY,
      p.x,
      p.y,
      wall.x - p.radius,
      wall.y - p.radius,
      wall.x + wall.w + p.radius,
      wall.y + wall.h + p.radius,
    );
    if (t !== null) checkBest({ t, kind: 'wall', wall });
  }

  for (const rock of ctx.staticIndex.rocks.querySegment(p.prevX, p.prevY, p.x, p.y, p.radius + 45)) {
    const t = segmentCircleT(p.prevX, p.prevY, p.x, p.y, rock.x, rock.y, rock.r + p.radius);
    if (t !== null) checkBest({ t, kind: 'rock' });
  }

  for (const crate of ctx.cratesGrid.querySegment(p.prevX, p.prevY, p.x, p.y, p.radius + 24)) {
    if (crate.hp <= 0) continue;
    const half = crate.size / 2 + p.radius;
    const t = segmentAabbT(p.prevX, p.prevY, p.x, p.y, crate.x - half, crate.y - half, crate.x + half, crate.y + half);
    if (t !== null) checkBest({ t, kind: 'crate', crate });
  }

  for (const barrel of ctx.barrelsGrid.querySegment(p.prevX, p.prevY, p.x, p.y, p.radius + 20)) {
    if (barrel.hp <= 0) continue;
    const t = segmentCircleT(p.prevX, p.prevY, p.x, p.y, barrel.x, barrel.y, barrel.r + p.radius);
    if (t !== null) checkBest({ t, kind: 'barrel', barrel });
  }

  for (const target of ctx.playersGrid.querySegment(p.prevX, p.prevY, p.x, p.y, p.radius + PLAYER_RADIUS)) {
    if (target.id === p.ownerId || !target.alive || target.inPlane || target.isParachuting) continue;
    const t = segmentCircleT(p.prevX, p.prevY, p.x, p.y, target.x, target.y, PLAYER_RADIUS + p.radius);
    if (t !== null) checkBest({ t, kind: 'player', player: target });
  }

  return best;
}

function segmentCircleT(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  cx: number,
  cy: number,
  r: number,
): number | null {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const fx = x1 - cx;
  const fy = y1 - cy;
  const a = dx * dx + dy * dy;
  if (a < 1e-8) return null;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - r * r;
  if (c <= 0) return 0; // already inside
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : null;
}

function segmentAabbT(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): number | null {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let tmin = 0;
  let tmax = 1;

  if (Math.abs(dx) < 1e-8) {
    if (x1 < minX || x1 > maxX) return null;
  } else {
    const inv = 1 / dx;
    let t1 = (minX - x1) * inv;
    let t2 = (maxX - x1) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  if (Math.abs(dy) < 1e-8) {
    if (y1 < minY || y1 > maxY) return null;
  } else {
    const inv = 1 / dy;
    let t1 = (minY - y1) * inv;
    let t2 = (maxY - y1) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  return tmin;
}

function normalizeAngleDiff(a: number, b: number): number {
  let diff = a - b;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}
