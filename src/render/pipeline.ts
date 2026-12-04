import type { WorldSnapshot, SnapshotPlayer } from '../net/transport';
import type { MapData } from '../sim/types';
import type { QualityPreset } from './quality';

export interface RenderFrame {
  ctx: CanvasRenderingContext2D;
  snap: WorldSnapshot;
  map: MapData;
  focus: SnapshotPlayer | undefined;
  local: SnapshotPlayer | undefined;
  viewW: number;
  viewH: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
  dt: number;
  renderTime: number;
  quality: QualityPreset;
  visionRadius: number;
  mouseX: number;
  mouseY: number;
}

export interface RenderLayer {
  id: string;
  space: 'world' | 'screen';
  enabled?: (f: RenderFrame) => boolean;
  draw: (f: RenderFrame) => void;
}

export class RenderPipeline {
  private readonly layers: RenderLayer[];

  constructor(layers: RenderLayer[]) {
    this.layers = layers;
  }

  layerIds(): string[] {
    return this.layers.map((l) => l.id);
  }

  render(f: RenderFrame, applyWorldTransform: (ctx: CanvasRenderingContext2D) => void): void {
    const active = (l: RenderLayer, space: 'world' | 'screen') =>
      l.space === space && (!l.enabled || l.enabled(f));
    f.ctx.save();
    try {
      applyWorldTransform(f.ctx);
      for (const l of this.layers) if (active(l, 'world')) l.draw(f);
    } finally {
      f.ctx.restore();
    }
    for (const l of this.layers) if (active(l, 'screen')) l.draw(f);
  }
}

const WINDOW = 60;

export class FrameStats {
  private readonly buf: number[] = [];
  private sum = 0;

  record(frameMs: number): void {
    this.buf.push(frameMs);
    this.sum += frameMs;
    if (this.buf.length > WINDOW) this.sum -= this.buf.shift() as number;
  }

  get avgMs(): number {
    return this.buf.length ? this.sum / this.buf.length : 0;
  }

  get fps(): number {
    const a = this.avgMs;
    return a > 0 ? 1000 / a : 0;
  }
}
