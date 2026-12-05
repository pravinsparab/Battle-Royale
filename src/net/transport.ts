import type { FighterSkinId, MapId } from '../sim/constants';
import type { LobbyContender } from '../sim/engine';
import type {
  BarrelProp,
  CrateProp,
  LootDrop,
  MatchPhase,
  PlayerEntity,
  PlayerInput,
  Projectile,
  SimEvent,
  SmokeCloud,
  StormState,
  ThrownGrenade,
  WorldState,
} from '../sim/types';

export interface SnapshotPlayer {
  id: string;
  name: string;
  color: string;
  skin: FighterSkinId;
  isBot: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  aimAngle: number;
  hp: number;
  armor: number;
  armorLevel: number;
  boost: number;
  alive: boolean;
  kills: number;
  damageDealt: number;
  placement: number;
  inPlane: boolean;
  isParachuting: boolean;
  parachuteTimer: number;
  inWater: boolean;
  dashTimer: number;
  dashCooldown: number;
  reloadTimer: number;
  healTimer: number;
  bushRevealTimer: number;
  lastProcessedSeq: number;
  inventory: PlayerEntity['inventory'];
}

export interface WorldSnapshot {
  tick: number;
  elapsed: number;
  phase: MatchPhase;
  aliveCount: number;
  seed: number;
  mapId: MapId;
  planeX: number;
  planeY: number;
  planeAngle: number;
  planeElapsed: number;
  storm: StormState;
  players: SnapshotPlayer[];
  crates: CrateProp[];
  barrels: BarrelProp[];
  lootDrops: LootDrop[];
  projectiles: Projectile[];
  grenades: ThrownGrenade[];
  smokes: SmokeCloud[];
}

export interface TransportCallbacks {
  onLobbyPeers?: (peers: LobbyContender[], hostId: string) => void;
  onMatchStart?: (seed: number, mapId: MapId, mapContenders: LobbyContender[]) => void;
  onSnapshot?: (snapshot: WorldSnapshot, timestampMs: number) => void;
  onEvents?: (events: SimEvent[]) => void;
  onHostDisconnected?: (reason: string) => void;
}

export interface GameTransport {
  readonly localPlayerId: string;
  readonly isHost: boolean;
  sendInput(input: PlayerInput): void;
  startMatch?(): void;
  tick(dtSeconds: number): void;
  destroy(): void;
}

const AOI_RADIUS_SQ = 1850 * 1850;

export function buildWorldSnapshot(world: WorldState, focusX?: number, focusY?: number): WorldSnapshot {
  const inAoi = (x: number, y: number) => {
    if (focusX === undefined || focusY === undefined) return true;
    const dx = x - focusX;
    const dy = y - focusY;
    return dx * dx + dy * dy <= AOI_RADIUS_SQ;
  };

  const players: SnapshotPlayer[] = [];
  for (const p of world.players) {
    // Always include alive players for minimap/spectate consistency when <=25, or filter distant dead
    if (!p.alive && !inAoi(p.x, p.y)) continue;
    players.push({
      id: p.id,
      name: p.name,
      color: p.color,
      skin: p.skin,
      isBot: p.isBot,
      x: Math.round(p.x * 10) / 10,
      y: Math.round(p.y * 10) / 10,
      vx: Math.round(p.vx),
      vy: Math.round(p.vy),
      aimAngle: Math.round(p.aimAngle * 1000) / 1000,
      hp: Math.round(p.hp),
      armor: Math.round(p.armor),
      armorLevel: p.armorLevel,
      boost: Math.round(p.boost),
      alive: p.alive,
      kills: p.kills,
      damageDealt: p.damageDealt,
      placement: p.placement,
      inPlane: p.inPlane,
      isParachuting: p.isParachuting,
      parachuteTimer: Math.round(p.parachuteTimer * 100) / 100,
      inWater: p.inWater,
      dashTimer: Math.round(p.dashTimer * 100) / 100,
      dashCooldown: Math.round(p.dashCooldown * 100) / 100,
      reloadTimer: Math.round(p.reloadTimer * 100) / 100,
      healTimer: Math.round(p.healTimer * 100) / 100,
      bushRevealTimer: Math.round(p.bushRevealTimer * 100) / 100,
      lastProcessedSeq: p.lastProcessedSeq,
      inventory: {
        guns: [
          p.inventory.guns[0] ? { ...p.inventory.guns[0] } : null,
          p.inventory.guns[1] ? { ...p.inventory.guns[1] } : null,
        ],
        activeSlot: p.inventory.activeSlot,
        ammo: { ...p.inventory.ammo },
        throwableType: p.inventory.throwableType,
        throwableCount: p.inventory.throwableCount,
        bandages: p.inventory.bandages,
        medkits: p.inventory.medkits,
        energyDrinks: p.inventory.energyDrinks,
        painkillers: p.inventory.painkillers,
      },
    });
  }

  return {
    tick: world.tick,
    elapsed: world.elapsed,
    phase: world.phase,
    aliveCount: world.aliveCount,
    seed: world.seed,
    mapId: world.map.mapId,
    planeX: world.map.flightPath.planeX,
    planeY: world.map.flightPath.planeY,
    planeAngle: world.map.flightPath.angle,
    planeElapsed: world.map.flightPath.elapsed,
    storm: { ...world.storm },
    players,
    crates: world.crates.filter((c) => inAoi(c.x, c.y)),
    barrels: world.barrels.filter((b) => inAoi(b.x, b.y)),
    lootDrops: world.lootDrops.filter((l) => inAoi(l.x, l.y)),
    projectiles: world.projectiles.filter((pr) => inAoi(pr.x, pr.y)),
    grenades: world.grenades.filter((g) => inAoi(g.x, g.y)),
    smokes: world.smokes.filter((s) => inAoi(s.x, s.y)),
  };
}

/** Merges high-frequency client frame inputs without dropping unconsumed one-shot actions. */
export function mergePendingPlayerInput(prev: PlayerInput | null | undefined, next: PlayerInput): PlayerInput {
  if (!prev) return next;
  return {
    ...next,
    dash: prev.dash || next.dash,
    reload: prev.reload || next.reload,
    interact: prev.interact || next.interact,
    jump: prev.jump || next.jump,
    selectSlot: next.selectSlot !== null ? next.selectSlot : prev.selectSlot,
  };
}

/** Clears one-shot edge actions after a simulation tick consumes them. */
export function clearPlayerInputEdges(input: PlayerInput): PlayerInput {
  return {
    ...input,
    dash: false,
    reload: false,
    interact: false,
    jump: false,
    selectSlot: null,
  };
}
