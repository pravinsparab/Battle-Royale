import type { GraphicsQuality } from '../render/quality';
import { AVATAR_COLORS, type FighterSkinId, type MapSelectionId } from '../sim/constants';

const STORAGE_KEY = 'br_minimalist_profile_v1';

export interface PlayerProfile {
  version: number;
  nickname: string;
  color: string;
  skin: FighterSkinId;
  mapPreference: MapSelectionId;
  muted: boolean;
  graphicsQuality: GraphicsQuality;
  showDamageNumbers: boolean;
  stats: {
    matchesPlayed: number;
    wins: number;
    totalKills: number;
    bestPlacement: number;
  };
}

export function loadProfile(): PlayerProfile {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
      if (parsed.version === 1) {
        return {
          version: 1,
          nickname: (parsed.nickname || 'Player').slice(0, 14),
          color: parsed.color || AVATAR_COLORS[0],
          skin: parsed.skin || 'ranger',
          mapPreference: parsed.mapPreference || 'random',
          muted: Boolean(parsed.muted),
          graphicsQuality: parsed.graphicsQuality === 'low' || parsed.graphicsQuality === 'medium' ? parsed.graphicsQuality : 'high',
          showDamageNumbers: parsed.showDamageNumbers !== false,
          stats: {
            matchesPlayed: parsed.stats?.matchesPlayed ?? 0,
            wins: parsed.stats?.wins ?? 0,
            totalKills: parsed.stats?.totalKills ?? 0,
            bestPlacement: parsed.stats?.bestPlacement ?? 25,
          },
        };
      }
    }
  } catch {
    // Ignore storage read errors in private browsing
  }
  return {
    version: 1,
    nickname: 'Player',
    color: AVATAR_COLORS[0],
    skin: 'ranger',
    mapPreference: 'random',
    muted: false,
    graphicsQuality: 'high',
    showDamageNumbers: true,
    stats: {
      matchesPlayed: 0,
      wins: 0,
      totalKills: 0,
      bestPlacement: 25,
    },
  };
}

export function saveProfile(profile: PlayerProfile): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage write errors
  }
}

export function recordMatchResult(profile: PlayerProfile, placement: number, kills: number): PlayerProfile {
  const updated: PlayerProfile = {
    ...profile,
    stats: {
      matchesPlayed: profile.stats.matchesPlayed + 1,
      wins: profile.stats.wins + (placement === 1 ? 1 : 0),
      totalKills: profile.stats.totalKills + kills,
      bestPlacement: Math.min(profile.stats.bestPlacement, placement),
    },
  };
  saveProfile(updated);
  return updated;
}
