import { computeBotInput } from './bots';
import { applyDamageToPlayer, stepGrenadesAndBarrels, stepPlayerActions, stepProjectiles, type CombatContext } from './combat';
import {
  AVATAR_COLORS,
  BOOST_DECAY_PER_SEC,
  BOOST_HIGH_REGEN,
  BOOST_LOW_REGEN,
  BOT_NAMES,
  FIGHTER_SKINS,
  FIXED_DT,
  FLIGHT_AUTO_EJECT,
  FLIGHT_MIN_JUMP_TIME,
  MATCH_CONTENDERS,
  MAX_HP,
  PARACHUTE_DURATION,
  type FighterSkinId,
  type MapId,
} from './constants';
import { tryPickupLoot } from './loot';
import { generateWorld } from './mapGen';
import { resolvePlayerPairs, stepPlayerMovement, type StaticSpatialIndex } from './movement';
import { SeededRng } from './rng';
import { SpatialGrid } from './spatialGrid';
import { createInitialStorm, isOutsideStorm, stepStorm } from './storm';
import type {
  BarrelProp,
  BotTier,
  CrateProp,
  PlayerEntity,
  PlayerInput,
  RockCircle,
  WallRect,
  WorldState,
} from './types';

export interface LobbyContender {
  id: string;
  name: string;
  color: string;
  skin?: FighterSkinId;
}

export class SimulationEngine {
  readonly world: WorldState;
  private readonly rng: SeededRng;
  private readonly staticIndex: StaticSpatialIndex;
  private readonly cratesGrid = new SpatialGrid<CrateProp>();
  private readonly barrelsGrid = new SpatialGrid<BarrelProp>();
  private readonly playersGrid = new SpatialGrid<PlayerEntity>();

  constructor(seed: number, humanPlayers: LobbyContender[], totalContenders = MATCH_CONTENDERS, mapId: MapId = 'river') {
    this.rng = new SeededRng(seed);
    const generated = generateWorld(seed, mapId);
    const storm = createInitialStorm(this.rng, generated.map);

    this.staticIndex = {
      walls: new SpatialGrid<WallRect>(),
      rocks: new SpatialGrid<RockCircle>(),
    };
    for (const wall of generated.map.walls) {
      this.staticIndex.walls.insertRect(wall, wall.x, wall.y, wall.w, wall.h);
    }
    for (const rock of generated.map.rocks) {
      this.staticIndex.rocks.insertCircle(rock, rock.x, rock.y, rock.r);
    }

    const players: PlayerEntity[] = [];
    for (const human of humanPlayers) {
      players.push(
        createPlayerEntity(
          human.id,
          human.name,
          human.color,
          human.skin ?? 'ranger',
          false,
          generated.map.flightPath.planeX,
          generated.map.flightPath.planeY,
        ),
      );
    }

    const botCount = Math.max(0, totalContenders - humanPlayers.length);
    for (let i = 0; i < botCount; i++) {
      const botId = `bot_${i + 1}`;
      const name = BOT_NAMES[i % BOT_NAMES.length];
      const color = AVATAR_COLORS[i % AVATAR_COLORS.length];
      const skin = FIGHTER_SKINS[i % FIGHTER_SKINS.length].id;
      const roll = this.rng.next();
      const tier: BotTier = roll < 0.5 ? 'casual' : roll < 0.85 ? 'standard' : 'sharp';
      players.push(
        createPlayerEntity(
          botId,
          name,
          color,
          skin,
          true,
          generated.map.flightPath.planeX,
          generated.map.flightPath.planeY,
          tier,
        ),
      );
    }

    this.world = {
      tick: 0,
      elapsed: 0,
      phase: 'FLIGHT_DROP',
      aliveCount: players.length,
      seed,
      map: generated.map,
      storm,
      players,
      crates: generated.crates,
      barrels: generated.barrels,
      lootDrops: [],
      projectiles: [],
      grenades: [],
      smokes: [],
      events: [],
      nextEntitySeq: 1,
    };
  }

  step(humanInputs: Map<string, PlayerInput>, dt = FIXED_DT): void {
    if (this.world.phase === 'MATCH_OVER') return;

    this.world.tick += 1;
    this.world.elapsed += dt;
    this.world.events.length = 0;

    this.rebuildDynamicGrids();
    this.stepFlightPhase(dt);

    const combatCtx: CombatContext = {
      world: this.world,
      rng: this.rng,
      staticIndex: this.staticIndex,
      cratesGrid: this.cratesGrid,
      barrelsGrid: this.barrelsGrid,
      playersGrid: this.playersGrid,
      nextId: (prefix: string) => `${prefix}_${this.world.nextEntitySeq++}`,
    };

    for (const player of this.world.players) {
      if (!player.alive) continue;

      const input = player.isBot
        ? computeBotInput(player, dt, this.world, this.staticIndex, this.cratesGrid, this.playersGrid, this.rng)
        : humanInputs.get(player.id) ?? createIdleInput(player);

      if (!player.isBot) {
        player.lastProcessedSeq = input.seq;
      }

      this.handleParachuteAndDrop(player, input, dt);
      stepPlayerMovement(
        player,
        input,
        dt,
        this.world.map,
        this.staticIndex,
        this.cratesGrid,
        this.barrelsGrid,
        this.world.events,
      );
      stepPlayerActions(player, input, dt, combatCtx);
      tryPickupLoot(player, this.world.lootDrops, input.interact);
      stepBoostRegeneration(player, dt);
    }

    resolvePlayerPairs(this.world.players);
    stepProjectiles(dt, combatCtx);
    stepGrenadesAndBarrels(dt, combatCtx);

    if (this.world.phase === 'ACTIVE') {
      stepStorm(this.world.storm, dt, this.rng, this.world.map);
      for (const player of this.world.players) {
        if (!player.alive || player.inPlane || player.isParachuting) continue;
        if (isOutsideStorm(player.x, player.y, this.world.storm)) {
          applyDamageToPlayer(player, this.world.storm.dps * dt, null, 'storm', false, 0, combatCtx);
        }
      }
    }

    if (this.world.aliveCount <= 1 && this.world.players.length > 1) {
      this.world.phase = 'MATCH_OVER';
      const winner = this.world.players.find((p) => p.alive) ?? null;
      if (winner) winner.placement = 1;
      this.world.events.push({
        type: 'MATCH_OVER',
        winnerId: winner?.id ?? null,
        winnerName: winner?.name ?? 'Nobody',
      });
    }
  }

  private stepFlightPhase(dt: number): void {
    const fp = this.world.map.flightPath;
    if (fp.elapsed >= fp.duration) {
      if (this.world.phase === 'FLIGHT_DROP') {
        this.world.phase = 'ACTIVE';
      }
      return;
    }

    fp.elapsed = Math.min(fp.duration, fp.elapsed + dt);
    const t = fp.elapsed / fp.duration;
    fp.planeX = fp.startX + (fp.endX - fp.startX) * t;
    fp.planeY = fp.startY + (fp.endY - fp.startY) * t;

    let anyInPlane = false;
    for (const p of this.world.players) {
      if (p.inPlane) {
        p.x = fp.planeX;
        p.y = fp.planeY;
        anyInPlane = true;
      }
    }

    if (!anyInPlane || fp.elapsed >= fp.duration) {
      this.world.phase = 'ACTIVE';
    }
  }

  private handleParachuteAndDrop(player: PlayerEntity, input: PlayerInput, dt: number): void {
    const fp = this.world.map.flightPath;
    if (player.inPlane) {
      const canManualJump = input.jump && fp.elapsed >= FLIGHT_MIN_JUMP_TIME;
      const forceAutoJump = fp.elapsed >= FLIGHT_AUTO_EJECT;
      if (canManualJump || forceAutoJump) {
        player.inPlane = false;
        player.isParachuting = true;
        player.parachuteTimer = PARACHUTE_DURATION;
        player.x = fp.planeX;
        player.y = fp.planeY;
      }
      return;
    }

    if (player.isParachuting) {
      player.parachuteTimer = Math.max(0, player.parachuteTimer - dt);
      if (player.parachuteTimer === 0) {
        player.isParachuting = false;
      }
    }
  }

  private rebuildDynamicGrids(): void {
    this.cratesGrid.clear();
    for (const c of this.world.crates) {
      if (c.hp > 0) this.cratesGrid.insertBounds(c, c.x - c.size / 2, c.y - c.size / 2, c.x + c.size / 2, c.y + c.size / 2);
    }

    this.barrelsGrid.clear();
    for (const b of this.world.barrels) {
      if (b.hp > 0) this.barrelsGrid.insertCircle(b, b.x, b.y, b.r);
    }

    this.playersGrid.clear();
    for (const p of this.world.players) {
      if (p.alive && !p.inPlane && !p.isParachuting) {
        this.playersGrid.insertCircle(p, p.x, p.y, 20);
      }
    }
  }
}

function createPlayerEntity(
  id: string,
  name: string,
  color: string,
  skin: FighterSkinId,
  isBot: boolean,
  startX: number,
  startY: number,
  botTier?: BotTier,
): PlayerEntity {
  return {
    id,
    name,
    color,
    skin,
    isBot,
    botTier,
    botState: isBot ? 'PARACHUTE' : undefined,
    x: startX,
    y: startY,
    vx: 0,
    vy: 0,
    aimAngle: 0,
    hp: MAX_HP,
    armor: 0,
    armorLevel: 0,
    boost: 0,
    alive: true,
    kills: 0,
    damageDealt: 0,
    placement: 1,
    inPlane: true,
    isParachuting: false,
    parachuteTimer: 0,
    inWater: false,
    dashTimer: 0,
    dashCooldown: 0,
    dashDirX: 1,
    dashDirY: 0,
    fireCooldown: 0,
    reloadTimer: 0,
    reloadSlot: null,
    healTimer: 0,
    healSlot: null,
    bushRevealTimer: 0,
    lastDamagedById: null,
    lastDamagedTimer: 0,
    lastProcessedSeq: 0,
    inventory: {
      guns: [null, null],
      activeSlot: 2, // Fists
      ammo: { light: 0, shells: 0, rifle: 0, heavy: 0 },
      throwableType: 'frag',
      throwableCount: 0,
      bandages: 0,
      medkits: 0,
      energyDrinks: 0,
      painkillers: 0,
    },
  };
}

function stepBoostRegeneration(player: PlayerEntity, dt: number): void {
  if (!player.alive || player.inPlane || player.isParachuting || player.boost <= 0) return;

  if (player.hp < MAX_HP) {
    const regenRate = player.boost >= 50 ? BOOST_HIGH_REGEN : BOOST_LOW_REGEN;
    player.hp = Math.min(MAX_HP, player.hp + regenRate * dt);
  }
  player.boost = Math.max(0, player.boost - BOOST_DECAY_PER_SEC * dt);
}

function createIdleInput(player: PlayerEntity): PlayerInput {
  return {
    seq: player.lastProcessedSeq,
    moveX: 0,
    moveY: 0,
    aimAngle: player.aimAngle,
    fire: false,
    dash: false,
    reload: false,
    interact: false,
    jump: false,
    selectSlot: null,
  };
}
