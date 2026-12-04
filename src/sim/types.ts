import type { AmmoType, BoosterId, FighterSkinId, GunId, MapId, ThrowableId, VestLevel } from './constants';

export type MatchPhase = 'LOBBY' | 'FLIGHT_DROP' | 'ACTIVE' | 'MATCH_OVER';

export type BotTier = 'casual' | 'standard' | 'sharp';
export type BotState = 'PARACHUTE' | 'LOOT' | 'ROTATE_TO_ZONE' | 'COMBAT' | 'HEAL';

export interface PlayerInput {
  seq: number;
  moveX: number;
  moveY: number;
  aimAngle: number;
  fire: boolean;
  dash: boolean;
  reload: boolean;
  interact: boolean;
  jump: boolean;
  selectSlot: number | null; // 0..5
}

export interface GunSlot {
  id: GunId;
  ammoInMag: number;
}

export interface PlayerInventory {
  guns: [GunSlot | null, GunSlot | null];
  activeSlot: number; // 0:Gun1, 1:Gun2, 2:Fists, 3:Throwable, 4:Bandage, 5:Medkit, 6:EnergyDrink, 7:Painkiller
  ammo: Record<AmmoType, number>;
  throwableType: ThrowableId;
  throwableCount: number;
  bandages: number;
  medkits: number;
  energyDrinks: number;
  painkillers: number;
}

export interface PlayerEntity {
  id: string;
  name: string;
  color: string;
  skin: FighterSkinId;
  isBot: boolean;
  botTier?: BotTier;
  botState?: BotState;
  botDecisionTimer?: number;
  botStrafeDir?: number;
  botStrafeTimer?: number;
  botTargetId?: string | null;
  botStuckPos?: { x: number; y: number };
  botStuckTimer?: number;
  botUnstuckTimer?: number;
  botUnstuckAngle?: number;
  botAimAngle?: number;
  botSpotTimer?: number;

  x: number;
  y: number;
  vx: number;
  vy: number;
  aimAngle: number;
  hp: number;
  armor: number;
  armorLevel: VestLevel;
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
  dashDirX: number;
  dashDirY: number;

  fireCooldown: number;
  reloadTimer: number;
  reloadSlot: number | null;

  healTimer: number;
  healSlot: number | null; // 4 or 5

  bushRevealTimer: number;
  lastDamagedById: string | null;
  lastDamagedTimer: number;
  lastProcessedSeq: number;

  inventory: PlayerInventory;
}

export interface WallRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'wall' | 'container' | 'bunker';
  color?: string;
}

export interface RockCircle {
  id: string;
  x: number;
  y: number;
  r: number;
}

export interface BushCircle {
  id: string;
  x: number;
  y: number;
  r: number;
}

export interface CrateProp {
  id: string;
  x: number;
  y: number;
  size: number; // half-extent * 2 (AABB centered at x,y)
  hp: number;
  maxHp: number;
  hitFlash: number;
  poiBias?: string;
}

export interface BarrelProp {
  id: string;
  x: number;
  y: number;
  r: number;
  hp: number;
  maxHp: number;
  detonateTimer: number; // >0 when triggered in chain reaction
  hitFlash: number;
  triggeredById: string | null;
}

export type LootKind = 'gun' | 'ammo' | 'armor' | 'bandage' | 'medkit' | 'throwable' | 'booster';

export interface LootDrop {
  id: string;
  x: number;
  y: number;
  kind: LootKind;
  gunId?: GunId;
  ammoInMag?: number;
  ammoType?: AmmoType;
  armorAmount?: number;
  armorLevel?: VestLevel;
  throwableId?: ThrowableId;
  boosterId?: BoosterId;
  amount: number;
}

export interface Projectile {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  distanceTraveled: number;
  maxRange: number;
  color: string;
}

export interface ThrownGrenade {
  id: string;
  ownerId: string;
  kind: ThrowableId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  fuseTimer: number;
}

export interface SmokeCloud {
  id: string;
  x: number;
  y: number;
  r: number;
  timer: number;
  maxTimer: number;
}

export interface StormState {
  phase: number; // 1..5
  subState: 'WAIT' | 'SHRINK' | 'CLOSED';
  timer: number;
  activeX: number;
  activeY: number;
  activeR: number;
  startX: number;
  startY: number;
  startR: number;
  nextX: number;
  nextY: number;
  nextR: number;
  dps: number;
}

export interface FlightPath {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  elapsed: number;
  duration: number;
  planeX: number;
  planeY: number;
  angle: number;
}

export interface PoiLabel {
  name: string;
  x: number;
  y: number;
}

export interface LandZone {
  id: string;
  shape: 'circle' | 'rect';
  x: number;
  y: number;
  r?: number;
  w?: number;
  h?: number;
}

export interface WaterZone {
  id: string;
  shape: 'circle' | 'capsule';
  x: number;
  y: number;
  r: number;
  x2?: number;
  y2?: number;
}

export interface BridgeRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  horizontal: boolean;
}

export interface MapData {
  seed: number;
  mapId: MapId;
  baseTerrain: 'land' | 'water';
  landZones: LandZone[];
  waterZones: WaterZone[];
  bridges: BridgeRect[];
  walls: WallRect[];
  rocks: RockCircle[];
  bushes: BushCircle[];
  pois: PoiLabel[];
  flightPath: FlightPath;
}

export type ImpactMaterial = 'stone' | 'rock' | 'wood' | 'metal';

export type SimEvent =
  | { type: 'SHOT_FIRED'; x: number; y: number; angle: number; weaponId: string; ownerId: string }
  | { type: 'HIT_CONFIRMED'; attackerId: string; x: number; y: number; hpDamage: number; armorBroken: boolean; isKill: boolean }
  | { type: 'DAMAGE_TAKEN'; victimId: string; sourceAngle: number; amount: number }
  | { type: 'PROJECTILE_IMPACT'; x: number; y: number; angle: number; material: ImpactMaterial }
  | { type: 'CRATE_BROKEN'; x: number; y: number }
  | { type: 'EXPLOSION'; x: number; y: number; radius: number }
  | { type: 'DASH'; x: number; y: number; playerId: string }
  | { type: 'ELIMINATED'; victimId: string; victimName: string; killerId: string | null; killerName: string; weaponId: string; placement: number }
  | { type: 'MATCH_OVER'; winnerId: string | null; winnerName: string };

export interface WorldState {
  tick: number;
  elapsed: number;
  phase: MatchPhase;
  aliveCount: number;
  seed: number;
  map: MapData;
  storm: StormState;
  players: PlayerEntity[];
  crates: CrateProp[];
  barrels: BarrelProp[];
  lootDrops: LootDrop[];
  projectiles: Projectile[];
  grenades: ThrownGrenade[];
  smokes: SmokeCloud[];
  events: SimEvent[];
  nextEntitySeq: number;
}
