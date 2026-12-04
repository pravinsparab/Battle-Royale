import {
  BASE_MOVE_SPEED,
  BOOST_SPEED_BONUS,
  BOOST_SPEED_THRESHOLD,
  DASH_COOLDOWN,
  DASH_DURATION,
  DASH_SPEED,
  PARACHUTE_STEER_SPEED,
  PLAYER_RADIUS,
  WATER_SPEED_MULTIPLIER,
  WEAPON_SPECS,
  WORLD_SIZE,
} from './constants';
import type { SpatialGrid } from './spatialGrid';
import type {
  BarrelProp,
  CrateProp,
  MapData,
  PlayerEntity,
  PlayerInput,
  RockCircle,
  SimEvent,
  WallRect,
} from './types';
import { isPointInWater } from './water';

export interface StaticSpatialIndex {
  walls: SpatialGrid<WallRect>;
  rocks: SpatialGrid<RockCircle>;
}

export function getEquippedWeaponId(player: PlayerEntity) {
  const slot = player.inventory.activeSlot;
  if (slot === 0 || slot === 1) {
    return player.inventory.guns[slot]?.id ?? 'fists';
  }
  return 'fists';
}

export function stepPlayerMovement(
  player: PlayerEntity,
  input: PlayerInput,
  dt: number,
  map: MapData,
  staticIndex: StaticSpatialIndex,
  cratesGrid: SpatialGrid<CrateProp>,
  barrelsGrid: SpatialGrid<BarrelProp>,
  events: SimEvent[],
): void {
  if (!player.alive) return;

  player.aimAngle = input.aimAngle;
  if (player.dashCooldown > 0) player.dashCooldown = Math.max(0, player.dashCooldown - dt);
  if (player.bushRevealTimer > 0) player.bushRevealTimer = Math.max(0, player.bushRevealTimer - dt);

  if (player.inPlane) {
    player.inWater = false;
    return;
  }

  const norm = normalizeMove(input.moveX, input.moveY);

  if (player.isParachuting) {
    player.inWater = false;
    player.vx = norm.x * PARACHUTE_STEER_SPEED;
    player.vy = norm.y * PARACHUTE_STEER_SPEED;
    player.x = clampWorld(player.x + player.vx * dt);
    player.y = clampWorld(player.y + player.vy * dt);
    return;
  }

  player.inWater = isPointInWater(player.x, player.y, map);

  if (player.inWater) {
    // Cancel active dash, heal, or reload while swimming
    player.dashTimer = 0;
    player.healTimer = 0;
    player.healSlot = null;
    player.reloadTimer = 0;
    player.reloadSlot = null;
  }

  // Trigger tactical dash (dry land / bridge only)
  if (!player.inWater && input.dash && player.dashCooldown <= 0 && player.dashTimer <= 0) {
    player.dashTimer = DASH_DURATION;
    player.dashCooldown = DASH_COOLDOWN;
    if (norm.x !== 0 || norm.y !== 0) {
      player.dashDirX = norm.x;
      player.dashDirY = norm.y;
    } else {
      player.dashDirX = Math.cos(player.aimAngle);
      player.dashDirY = Math.sin(player.aimAngle);
    }
    // Dash cancels active heal & active reload
    player.healTimer = 0;
    player.healSlot = null;
    player.reloadTimer = 0;
    player.reloadSlot = null;
    events.push({ type: 'DASH', x: player.x, y: player.y, playerId: player.id });
  }

  if (player.dashTimer > 0) {
    player.dashTimer = Math.max(0, player.dashTimer - dt);
    player.vx = player.dashDirX * DASH_SPEED;
    player.vy = player.dashDirY * DASH_SPEED;
  } else {
    const weaponId = getEquippedWeaponId(player);
    let speed = BASE_MOVE_SPEED * WEAPON_SPECS[weaponId].speedMultiplier;
    if (player.boost >= BOOST_SPEED_THRESHOLD) {
      speed *= BOOST_SPEED_BONUS;
    }
    if (player.inWater) {
      speed *= WATER_SPEED_MULTIPLIER;
    } else if (player.healTimer > 0) {
      const isBooster = player.healSlot === 6 || player.healSlot === 7;
      speed = BASE_MOVE_SPEED * (isBooster ? 0.65 : 0.45);
    } else {
      if (input.fire && player.fireCooldown > 0) speed *= 0.85;
      if (player.reloadTimer > 0) speed *= 0.82;
    }
    player.vx = norm.x * speed;
    player.vy = norm.y * speed;
  }

  player.x = clampWorld(player.x + player.vx * dt);
  player.y = clampWorld(player.y + player.vy * dt);

  resolveStaticAndPropCollisions(player, staticIndex, cratesGrid, barrelsGrid);
  player.inWater = isPointInWater(player.x, player.y, map);
}

export function resolveStaticAndPropCollisions(
  player: PlayerEntity,
  staticIndex: StaticSpatialIndex,
  cratesGrid: SpatialGrid<CrateProp>,
  barrelsGrid: SpatialGrid<BarrelProp>,
): void {
  const queryR = PLAYER_RADIUS + 80;

  const nearWalls = staticIndex.walls.queryRadius(player.x, player.y, queryR);
  for (const wall of nearWalls) {
    resolveCircleAabb(player, wall.x, wall.y, wall.x + wall.w, wall.y + wall.h);
  }

  const nearCrates = cratesGrid.queryRadius(player.x, player.y, queryR);
  for (const crate of nearCrates) {
    if (crate.hp <= 0) continue;
    const half = crate.size / 2;
    resolveCircleAabb(player, crate.x - half, crate.y - half, crate.x + half, crate.y + half);
  }

  const nearRocks = staticIndex.rocks.queryRadius(player.x, player.y, queryR);
  for (const rock of nearRocks) {
    resolveCircleStaticCircle(player, rock.x, rock.y, rock.r);
  }

  const nearBarrels = barrelsGrid.queryRadius(player.x, player.y, queryR);
  for (const barrel of nearBarrels) {
    if (barrel.hp <= 0) continue;
    resolveCircleStaticCircle(player, barrel.x, barrel.y, barrel.r);
  }

  player.x = clampWorld(player.x);
  player.y = clampWorld(player.y);
}

export function resolvePlayerPairs(players: PlayerEntity[]): void {
  const minDist = PLAYER_RADIUS * 2;
  const minDistSq = minDist * minDist;

  for (let i = 0; i < players.length; i++) {
    const a = players[i];
    if (!a.alive || a.inPlane || a.isParachuting) continue;
    for (let j = i + 1; j < players.length; j++) {
      const b = players[j];
      if (!b.alive || b.inPlane || b.isParachuting) continue;

      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= minDistSq) continue;

      const dist = Math.sqrt(d2);
      const nx = dist > 0.001 ? dx / dist : 1;
      const ny = dist > 0.001 ? dy / dist : 0;
      const overlap = (minDist - dist) * 0.5;

      a.x = clampWorld(a.x - nx * overlap);
      a.y = clampWorld(a.y - ny * overlap);
      b.x = clampWorld(b.x + nx * overlap);
      b.y = clampWorld(b.y + ny * overlap);
    }
  }
}

function resolveCircleAabb(
  player: PlayerEntity,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): void {
  const closestX = Math.max(minX, Math.min(player.x, maxX));
  const closestY = Math.max(minY, Math.min(player.y, maxY));
  const dx = player.x - closestX;
  const dy = player.y - closestY;
  const d2 = dx * dx + dy * dy;

  if (d2 >= PLAYER_RADIUS * PLAYER_RADIUS) return;

  if (d2 > 0.0001) {
    const d = Math.sqrt(d2);
    const push = PLAYER_RADIUS - d;
    player.x += (dx / d) * push;
    player.y += (dy / d) * push;
    return;
  }

  // Center is inside AABB: push out via nearest edge
  const left = player.x - minX;
  const right = maxX - player.x;
  const top = player.y - minY;
  const bottom = maxY - player.y;
  const minPen = Math.min(left, right, top, bottom);

  if (minPen === left) player.x = minX - PLAYER_RADIUS;
  else if (minPen === right) player.x = maxX + PLAYER_RADIUS;
  else if (minPen === top) player.y = minY - PLAYER_RADIUS;
  else player.y = maxY + PLAYER_RADIUS;
}

function resolveCircleStaticCircle(
  player: PlayerEntity,
  cx: number,
  cy: number,
  cr: number,
): void {
  const minDist = PLAYER_RADIUS + cr;
  const dx = player.x - cx;
  const dy = player.y - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= minDist * minDist) return;

  const d = Math.sqrt(d2);
  const nx = d > 0.001 ? dx / d : 1;
  const ny = d > 0.001 ? dy / d : 0;
  const push = minDist - d;
  player.x += nx * push;
  player.y += ny * push;
}

function normalizeMove(mx: number, my: number): { x: number; y: number } {
  const cx = Math.max(-1, Math.min(1, mx));
  const cy = Math.max(-1, Math.min(1, my));
  const len = Math.hypot(cx, cy);
  if (len <= 0.001) return { x: 0, y: 0 };
  if (len <= 1) return { x: cx, y: cy };
  return { x: cx / len, y: cy / len };
}

function clampWorld(v: number): number {
  return Math.max(PLAYER_RADIUS, Math.min(WORLD_SIZE - PLAYER_RADIUS, v));
}
