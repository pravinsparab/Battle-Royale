export type GraphicsQuality = 'low' | 'medium' | 'high';

export interface QualityPreset {
  maxParticles: number;
  casings: boolean;
  chunkCache: boolean;
  ambient: boolean;
  postFx: boolean;
  duskVariant: boolean;
  /** Draw seeded ground decals/pads/paths (baked into chunks; skipped on the per-frame uncached path). */
  groundDetail: boolean;
}

export const QUALITY_PRESETS: Record<GraphicsQuality, QualityPreset> = {
  low: { maxParticles: 300, casings: false, chunkCache: false, ambient: false, postFx: false, duskVariant: false, groundDetail: false },
  medium: { maxParticles: 900, casings: true, chunkCache: true, ambient: true, postFx: true, duskVariant: false, groundDetail: true },
  high: { maxParticles: 2000, casings: true, chunkCache: true, ambient: true, postFx: true, duskVariant: true, groundDetail: true },
};

/** Dusk variant: High quality only, on one in four match seeds. */
export function isDuskMatch(seed: number, preset: QualityPreset): boolean {
  return preset.duskVariant && (seed >>> 0) % 4 === 0;
}

const WINDOW_MS = 3000;
const SLOW_AVG_MS = 20;
const MAX_VALID_FRAME_MS = 250;

/** Drops quality one level when the average frame time over a 3 s window exceeds 20 ms. Never raises. */
export class QualityGovernor {
  private current: GraphicsQuality;
  private readonly autoAdjust: boolean;
  private sumMs = 0;
  private durationMs = 0;
  private frames = 0;

  constructor(initial: GraphicsQuality, autoAdjust: boolean) {
    this.current = initial;
    this.autoAdjust = autoAdjust;
  }

  get quality(): GraphicsQuality {
    return this.current;
  }

  recordFrame(frameMs: number): GraphicsQuality {
    if (!this.autoAdjust || frameMs > MAX_VALID_FRAME_MS || !(frameMs >= 0)) return this.current;
    this.sumMs += frameMs;
    this.durationMs += frameMs;
    this.frames += 1;
    if (this.durationMs >= WINDOW_MS) {
      const avg = this.sumMs / this.frames;
      if (avg > SLOW_AVG_MS) {
        if (this.current === 'high') this.current = 'medium';
        else if (this.current === 'medium') this.current = 'low';
      }
      this.clearWindow();
    }
    return this.current;
  }

  reset(q: GraphicsQuality): void {
    this.current = q;
    this.clearWindow();
  }

  private clearWindow(): void {
    this.sumMs = 0;
    this.durationMs = 0;
    this.frames = 0;
  }
}
