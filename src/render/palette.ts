import type { MapId } from '../sim/constants';

export const PALETTE = {
  floorBg: '#3a483e',
  floorGrid: '#323f36',
  poiLabel: 'rgba(226, 232, 240, 0.22)',
  wallFill: '#64748b',
  wallBorder: '#1e293b',
  bunkerFill: '#475569',
  shadow: 'rgba(15, 23, 42, 0.34)',
  rockFill: '#52525b',
  rockBorder: '#27272a',
  crateFill: '#b4844e',
  cratePlank: '#8c6234',
  crateBorder: '#2b2118',
  barrelFill: '#dc2626',
  barrelStripe: '#fca5a5',
  barrelBorder: '#450a0a',
  bushFill: '#2f6f44',
  bushInner: '#3a8653',
  bushBorder: '#1b4328',
  stormTint: 'rgba(220, 38, 38, 0.24)',
  stormEdge: '#ef4444',
  lootGun: '#facc15',
  lootAmmo: '#f59e0b',
  lootArmor: '#38bdf8',
  lootMed: '#22c55e',
  lootBooster: '#f59e0b',
  lootThrowable: '#fb7185',
} as const;

export interface BiomePalette {
  floorBg: string;
  floorGrid: string;
  waterDeep: string;
  waterShallow: string;
  shoreSand: string;
  rockFill: string;
  rockLight: string;
  bushFill: string;
  bushInner: string;
  bushBorder: string;
  wallFill: string;
  bunkerFill: string;
  bridgeDeck: string;
  bridgePlank: string;
  poiLabel: string;
  /** Footstep / landing dust particles. */
  dust: string;
  /** Full-screen biome colour grade (rgba overlay). */
  grade: string;
  /** Ambient drifting particles. */
  ambient: { color: string; kind: 'dust' | 'leaf' | 'spray'; perSec: number };
}

export const BIOME_PALETTES: Record<MapId, BiomePalette> = {
  river: {
    floorBg: '#3a483e',
    floorGrid: '#323f36',
    waterDeep: '#0369a1',
    waterShallow: '#38bdf8',
    shoreSand: '#8b7d5b',
    rockFill: '#52525b',
    rockLight: '#71717a',
    bushFill: '#2f6f44',
    bushInner: '#3a8653',
    bushBorder: '#1b4328',
    wallFill: '#64748b',
    bunkerFill: '#475569',
    bridgeDeck: '#926034',
    bridgePlank: '#714722',
    poiLabel: 'rgba(226, 232, 240, 0.22)',
    dust: '#6b7f5e',
    grade: 'rgba(56,189,248,0.04)',
    ambient: { color: '#e2e8f0', kind: 'dust', perSec: 6 },
  },
  desert: {
    floorBg: '#b89458',
    floorGrid: '#a6834a',
    waterDeep: '#0284c7',
    waterShallow: '#7dd3fc',
    shoreSand: '#d4b47c',
    rockFill: '#8c6239',
    rockLight: '#a67a4e',
    bushFill: '#6b7038',
    bushInner: '#828746',
    bushBorder: '#434720',
    wallFill: '#a87d51',
    bunkerFill: '#7c5836',
    bridgeDeck: '#78502b',
    bridgePlank: '#5c3b1d',
    poiLabel: 'rgba(30, 20, 10, 0.24)',
    dust: '#d9bf8c',
    grade: 'rgba(251,191,36,0.07)',
    ambient: { color: '#fde68a', kind: 'dust', perSec: 10 },
  },
  plantation: {
    floorBg: '#274432',
    floorGrid: '#213a2a',
    waterDeep: '#0e7490',
    waterShallow: '#22d3ee',
    shoreSand: '#596b4d',
    rockFill: '#475569',
    rockLight: '#64748b',
    bushFill: '#1e6b3a',
    bushInner: '#298a4c',
    bushBorder: '#0f3d20',
    wallFill: '#6b5340',
    bunkerFill: '#4f3d2e',
    bridgeDeck: '#855830',
    bridgePlank: '#634020',
    poiLabel: 'rgba(226, 242, 232, 0.2)',
    dust: '#4f6b45',
    grade: 'rgba(34,197,94,0.06)',
    ambient: { color: '#4ade80', kind: 'leaf', perSec: 5 },
  },
  islands: {
    floorBg: '#3d5a45',
    floorGrid: '#344f3c',
    waterDeep: '#075985',
    waterShallow: '#38bdf8',
    shoreSand: '#c9ae74',
    rockFill: '#52525b',
    rockLight: '#71717a',
    bushFill: '#2a7545',
    bushInner: '#369156',
    bushBorder: '#164527',
    wallFill: '#64748b',
    bunkerFill: '#475569',
    bridgeDeck: '#9a6838',
    bridgePlank: '#754c24',
    poiLabel: 'rgba(226, 232, 240, 0.24)',
    dust: '#cdb88a',
    grade: 'rgba(14,165,233,0.05)',
    ambient: { color: '#e0f2fe', kind: 'spray', perSec: 6 },
  },
};
