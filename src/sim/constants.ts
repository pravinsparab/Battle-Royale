export const WORLD_SIZE = 3200;
export const TILE_SIZE = 80;
export const GRID_CELL_SIZE = 160;
export const GRID_COLS = WORLD_SIZE / GRID_CELL_SIZE; // 20
export const TICK_RATE = 20;
export const FIXED_DT = 1 / TICK_RATE; // 0.05s

export const UTILITY_VISION_TILES = 4.5;
export const AIRBORNE_VISION_RANGE = 1800;

export const MATCH_CONTENDERS = 25;
export const FLIGHT_DURATION = 12.0;
export const FLIGHT_AUTO_EJECT = 11.5;
export const FLIGHT_MIN_JUMP_TIME = 0.8;
export const PARACHUTE_DURATION = 1.6;
export const PARACHUTE_STEER_SPEED = 140;

export const PLAYER_RADIUS = 18;
export const BASE_MOVE_SPEED = 220;
export const WATER_SPEED_MULTIPLIER = 0.68;
export const DASH_SPEED = 620;
export const DASH_DURATION = 0.16;
export const DASH_COOLDOWN = 3.5;

export const MAX_HP = 100;
export const MAX_ARMOR = 120;
export const ARMOR_ABSORPTION = 0.5;

export type VestLevel = 0 | 1 | 2 | 3;

export interface VestSpec {
  readonly level: VestLevel;
  readonly label: string;
  readonly maxArmor: number;
  readonly absorption: number;
  readonly color: string;
}

export const VEST_SPECS: Record<VestLevel, VestSpec> = {
  0: { level: 0, label: 'None', maxArmor: 0, absorption: 0, color: '#64748b' },
  1: { level: 1, label: 'Lv.1 Vest', maxArmor: 50, absorption: 0.35, color: '#38bdf8' },
  2: { level: 2, label: 'Lv.2 Vest', maxArmor: 80, absorption: 0.50, color: '#3b82f6' },
  3: { level: 3, label: 'Lv.3 Vest', maxArmor: 120, absorption: 0.65, color: '#facc15' },
};

export const MAX_BOOST = 100;
export const BOOST_DECAY_PER_SEC = 2.0;
export const BOOST_LOW_REGEN = 2.5;
export const BOOST_HIGH_REGEN = 5.0;
export const BOOST_SPEED_THRESHOLD = 75;
export const BOOST_SPEED_BONUS = 1.06;

export type BoosterId = 'energy' | 'painkiller';
export const ENERGY_DRINK_BOOST = 40;
export const ENERGY_DRINK_DURATION = 1.2;
export const ENERGY_DRINK_CAP = 4;

export const PAINKILLER_BOOST = 70;
export const PAINKILLER_DURATION = 2.0;
export const PAINKILLER_CAP = 2;

export const PICKUP_RADIUS = 32;
export const BUSH_REVEAL_RADIUS = 110;
export const BUSH_COMBAT_REVEAL_DURATION = 1.2;

export const CRATE_HP = 60;
export const BARREL_HP = 45;
export const BARREL_RADIUS = 18;
export const BARREL_BLAST_RADIUS = 155;
export const BARREL_MAX_DAMAGE = 95;
export const BARREL_MIN_DAMAGE = 25;
export const BARREL_CHAIN_DELAY = 0.1;

export const FRAG_FUSE = 1.6;
export const FRAG_RADIUS = 140;
export const FRAG_MAX_DAMAGE = 85;
export const FRAG_MIN_DAMAGE = 20;

export const SMOKE_FUSE = 0.8;
export const SMOKE_RADIUS = 130;
export const SMOKE_DURATION = 7.5;

export type GunId = 'pistol' | 'smg' | 'shotgun' | 'ar' | 'sniper';
export type WeaponId = 'fists' | GunId;
export type AmmoType = 'light' | 'shells' | 'rifle' | 'heavy';
export type ThrowableId = 'frag' | 'smoke';

export interface WeaponSpec {
  readonly id: WeaponId;
  readonly label: string;
  readonly damage: number;
  readonly pellets: number;
  readonly fireInterval: number; // seconds
  readonly projectileSpeed: number;
  readonly maxRange: number;
  readonly magSize: number;
  readonly reloadTime: number;
  readonly baseSpreadDeg: number;
  readonly moveBloomDeg: number;
  readonly speedMultiplier: number;
  readonly visionTiles: number;
  readonly ammoType: AmmoType | null;
  readonly bulletRadius: number;
  readonly color: string;
}

export const WEAPON_SPECS: Record<WeaponId, WeaponSpec> = {
  fists: {
    id: 'fists',
    label: 'Fists',
    damage: 24,
    pellets: 1,
    fireInterval: 0.4,
    projectileSpeed: 0,
    maxRange: 44,
    magSize: 0,
    reloadTime: 0,
    baseSpreadDeg: 60,
    moveBloomDeg: 0,
    speedMultiplier: 1.0,
    visionTiles: 3,
    ammoType: null,
    bulletRadius: 0,
    color: '#e2e8f0',
  },
  pistol: {
    id: 'pistol',
    label: 'Pistol',
    damage: 16,
    pellets: 1,
    fireInterval: 0.2,
    projectileSpeed: 1050,
    maxRange: 650,
    magSize: 12,
    reloadTime: 1.1,
    baseSpreadDeg: 2.0,
    moveBloomDeg: 2.0,
    speedMultiplier: 1.0,
    visionTiles: 7,
    ammoType: 'light',
    bulletRadius: 4,
    color: '#fde047',
  },
  smg: {
    id: 'smg',
    label: 'SMG',
    damage: 11,
    pellets: 1,
    fireInterval: 0.09,
    projectileSpeed: 1000,
    maxRange: 540,
    magSize: 28,
    reloadTime: 1.4,
    baseSpreadDeg: 4.5,
    moveBloomDeg: 3.5,
    speedMultiplier: 1.0,
    visionTiles: 8,
    ammoType: 'light',
    bulletRadius: 3.5,
    color: '#fbbf24',
  },
  shotgun: {
    id: 'shotgun',
    label: 'Shotgun',
    damage: 13,
    pellets: 6,
    fireInterval: 0.7,
    projectileSpeed: 950,
    maxRange: 340,
    magSize: 5,
    reloadTime: 1.9,
    baseSpreadDeg: 14.0,
    moveBloomDeg: 2.0,
    speedMultiplier: 0.94,
    visionTiles: 6.5,
    ammoType: 'shells',
    bulletRadius: 3.5,
    color: '#fb923c',
  },
  ar: {
    id: 'ar',
    label: 'Assault Rifle',
    damage: 18,
    pellets: 1,
    fireInterval: 0.13,
    projectileSpeed: 1220,
    maxRange: 820,
    magSize: 24,
    reloadTime: 1.7,
    baseSpreadDeg: 2.2,
    moveBloomDeg: 3.2,
    speedMultiplier: 0.94,
    visionTiles: 11,
    ammoType: 'rifle',
    bulletRadius: 4,
    color: '#fef08a',
  },
  sniper: {
    id: 'sniper',
    label: 'Sniper',
    damage: 68,
    pellets: 1,
    fireInterval: 1.25,
    projectileSpeed: 1750,
    maxRange: 1250,
    magSize: 4,
    reloadTime: 2.3,
    baseSpreadDeg: 0.4,
    moveBloomDeg: 5.5,
    speedMultiplier: 0.88,
    visionTiles: 21,
    ammoType: 'heavy',
    bulletRadius: 5,
    color: '#38bdf8',
  },
};

export function getVisionTiles(inventory: { activeSlot: number; guns: readonly ({ id: GunId } | null)[] }): number {
  const slot = inventory.activeSlot;
  if (slot === 0 || slot === 1) {
    const gun = inventory.guns[slot];
    return gun ? WEAPON_SPECS[gun.id].visionTiles : WEAPON_SPECS.fists.visionTiles;
  }
  if (slot === 2) return WEAPON_SPECS.fists.visionTiles;
  return UTILITY_VISION_TILES;
}

export function getVisionRange(
  inventory: { activeSlot: number; guns: readonly ({ id: GunId } | null)[] },
  airborne = false,
): number {
  if (airborne) return AIRBORNE_VISION_RANGE;
  return getVisionTiles(inventory) * TILE_SIZE;
}

export const AMMO_CAPS: Record<AmmoType, number> = {
  light: 150,
  shells: 30,
  rifle: 120,
  heavy: 20,
};

export const AMMO_PICKUP_AMOUNT: Record<AmmoType, number> = {
  light: 24,
  shells: 8,
  rifle: 24,
  heavy: 5,
};

export const BANDAGE_HEAL = 20;
export const BANDAGE_DURATION = 1.8;
export const BANDAGE_CAP = 5;

export const MEDKIT_HEAL = 75;
export const MEDKIT_DURATION = 3.5;
export const MEDKIT_CAP = 2;

export const THROWABLE_CAP = 3;

export interface StormPhaseSpec {
  readonly phase: number;
  readonly waitDuration: number;
  readonly shrinkDuration: number;
  readonly endRadius: number;
  readonly dps: number;
}

export const STORM_INITIAL_RADIUS = 2265;

export const STORM_PHASES: readonly StormPhaseSpec[] = [
  { phase: 1, waitDuration: 25, shrinkDuration: 30, endRadius: 1100, dps: 3 },
  { phase: 2, waitDuration: 20, shrinkDuration: 25, endRadius: 650, dps: 6 },
  { phase: 3, waitDuration: 15, shrinkDuration: 20, endRadius: 320, dps: 11 },
  { phase: 4, waitDuration: 12, shrinkDuration: 18, endRadius: 110, dps: 18 },
  { phase: 5, waitDuration: 10, shrinkDuration: 20, endRadius: 0, dps: 28 },
];

export const AVATAR_COLORS = [
  '#3b82f6', // Blue
  '#ef4444', // Red
  '#10b981', // Emerald
  '#f59e0b', // Amber
  '#a855f7', // Purple
  '#ec4899', // Pink
  '#06b6d4', // Cyan
  '#f97316', // Orange
] as const;

export type FighterSkinId = 'ranger' | 'striker' | 'phantom' | 'juggernaut' | 'ace' | 'viper';

export const FIGHTER_SKINS: readonly { id: FighterSkinId; label: string }[] = [
  { id: 'ranger', label: 'Ranger' },
  { id: 'striker', label: 'Striker' },
  { id: 'phantom', label: 'Phantom' },
  { id: 'juggernaut', label: 'Heavy' },
  { id: 'ace', label: 'Ace' },
  { id: 'viper', label: 'Viper' },
];

export type MapId = 'river' | 'desert' | 'plantation' | 'islands';
export type MapSelectionId = 'random' | MapId;

export interface MapConfigInfo {
  readonly id: MapId;
  readonly label: string;
  readonly tagline: string;
  readonly accent: string;
}

export const MAP_CONFIGS: readonly MapConfigInfo[] = [
  { id: 'river', label: 'River Valley', tagline: 'Cross-map river + 3 bridges', accent: '#38bdf8' },
  { id: 'desert', label: 'Desert Dunes', tagline: 'Open sand & oasis pools', accent: '#f59e0b' },
  { id: 'plantation', label: 'Bush Plantation', tagline: 'Dense stealth foliage & creek', accent: '#22c55e' },
  { id: 'islands', label: 'Archipelago', tagline: '5 islands linked by 6 bridges', accent: '#06b6d4' },
];

export const BOT_NAMES = [
  'ApexDot', 'Vector9', 'Kite', 'Hex', 'Vortex', 'Cipher', 'Nova', 'Pulse',
  'Drift', 'Echo', 'Glint', 'Shard', 'Strafe', 'Orbit', 'Zero', 'Spark',
  'Razor', 'Slate', 'Tango', 'Blip', 'Prism', 'Jolt', 'Arc', 'Flux',
] as const;
