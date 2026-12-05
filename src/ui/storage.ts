import type { GraphicsQuality } from '../render/quality';
import { AVATAR_COLORS, type FighterSkinId, type MapSelectionId } from '../sim/constants';

const STORAGE_KEY = 'br_minimalist_profile_v1';

export type TouchWidgetId = 'moveStick' | 'aimStick' | 'fire' | 'dash' | 'reload' | 'swap' | 'scope';

export interface HudWidgetLayout {
  xPct: number;
  yPct: number;
  scale: number;
  opacity: number;
}

export interface HudLayoutConfig {
  hudScale: number;
  hudOpacity: number;
  showKillFeed: boolean;
  widgets: Record<TouchWidgetId, HudWidgetLayout>;
}

export interface PlayerProfile {
  version: number;
  nickname: string;
  color: string;
  skin: FighterSkinId;
  mapPreference: MapSelectionId;
  muted: boolean;
  graphicsQuality: GraphicsQuality;
  showDamageNumbers: boolean;
  touchAimAssist: boolean;
  hudLayout: HudLayoutConfig;
  stats: {
    matchesPlayed: number;
    wins: number;
    totalKills: number;
    bestPlacement: number;
  };
}

export const TOUCH_WIDGET_IDS: readonly TouchWidgetId[] = [
  'moveStick',
  'aimStick',
  'fire',
  'dash',
  'reload',
  'swap',
  'scope',
];

function clamp(v: number, min: number, max: number): number {
  return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : min;
}

/** Default right-handed touch control and HUD layout in normalized viewport coordinates. */
export function createDefaultHudLayout(): HudLayoutConfig {
  return {
    hudScale: 1,
    hudOpacity: 1,
    showKillFeed: true,
    widgets: {
      moveStick: { xPct: 0.11, yPct: 0.78, scale: 1, opacity: 0.9 },
      aimStick: { xPct: 0.76, yPct: 0.78, scale: 1, opacity: 0.9 },
      fire: { xPct: 0.93, yPct: 0.81, scale: 1, opacity: 0.95 },
      dash: { xPct: 0.85, yPct: 0.84, scale: 1, opacity: 0.9 },
      reload: { xPct: 0.93, yPct: 0.61, scale: 1, opacity: 0.9 },
      swap: { xPct: 0.85, yPct: 0.64, scale: 1, opacity: 0.9 },
      scope: { xPct: 0.79, yPct: 0.53, scale: 1, opacity: 0.9 },
    },
  };
}

/** Mirrored left-handed preset with move stick on the right and aim/actions on the left. */
export function createLeftHandedHudLayout(): HudLayoutConfig {
  const base = createDefaultHudLayout();
  const widgets = { ...base.widgets };
  for (const id of TOUCH_WIDGET_IDS) {
    widgets[id] = { ...base.widgets[id], xPct: Number((1 - base.widgets[id].xPct).toFixed(4)) };
  }
  return { ...base, widgets };
}

/** Clamps and fills missing fields in any partial or persisted HUD layout config. */
export function sanitizeHudLayout(raw?: Partial<HudLayoutConfig>): HudLayoutConfig {
  const defaults = createDefaultHudLayout();
  const widgets = { ...defaults.widgets };
  for (const id of TOUCH_WIDGET_IDS) {
    const src = raw?.widgets?.[id];
    const fallback = defaults.widgets[id];
    widgets[id] = {
      xPct: clamp(src?.xPct ?? fallback.xPct, 0.05, 0.95),
      yPct: clamp(src?.yPct ?? fallback.yPct, 0.12, 0.92),
      scale: clamp(src?.scale ?? fallback.scale, 0.75, 1.45),
      opacity: clamp(src?.opacity ?? fallback.opacity, 0.3, 1),
    };
  }
  return {
    hudScale: clamp(raw?.hudScale ?? defaults.hudScale, 0.8, 1.25),
    hudOpacity: clamp(raw?.hudOpacity ?? defaults.hudOpacity, 0.4, 1),
    showKillFeed: raw?.showKillFeed !== false,
    widgets,
  };
}

function defaultGraphicsQuality(): GraphicsQuality {
  if (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) {
    return 'medium';
  }
  return 'high';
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
          touchAimAssist: parsed.touchAimAssist !== false,
          hudLayout: sanitizeHudLayout(parsed.hudLayout),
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
    graphicsQuality: defaultGraphicsQuality(),
    showDamageNumbers: true,
    touchAimAssist: true,
    hudLayout: createDefaultHudLayout(),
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
