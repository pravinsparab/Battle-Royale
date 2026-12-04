import { WORLD_SIZE } from '../sim/constants';
import type { CanvasFactory } from './spriteCache';

export const CHUNK_SIZE = 512;

type AnyCtx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export function visibleChunks(
  left: number,
  top: number,
  right: number,
  bottom: number,
): { cx: number; cy: number; key: string }[] {
  const maxIdx = Math.ceil(WORLD_SIZE / CHUNK_SIZE) - 1;
  if (right < 0 || bottom < 0 || left >= WORLD_SIZE || top >= WORLD_SIZE) return [];
  const x0 = Math.max(0, Math.floor(left / CHUNK_SIZE));
  const y0 = Math.max(0, Math.floor(top / CHUNK_SIZE));
  const x1 = Math.min(maxIdx, Math.floor(right / CHUNK_SIZE));
  const y1 = Math.min(maxIdx, Math.floor(bottom / CHUNK_SIZE));
  const out: { cx: number; cy: number; key: string }[] = [];
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) out.push({ cx, cy, key: `${cx},${cy}` });
  }
  return out;
}

export class LruCache<V> {
  private readonly map = new Map<string, V>();

  constructor(
    private max: number,
    private readonly onEvict?: (v: V) => void,
  ) {}

  get size(): number {
    return this.map.size;
  }

  /** Raise capacity (never lowers it). */
  grow(max: number): void {
    if (max > this.max) this.max = max;
  }

  get(k: string): V | undefined {
    const v = this.map.get(k);
    if (v === undefined) return undefined;
    this.map.delete(k);
    this.map.set(k, v);
    return v;
  }

  set(k: string, v: V): void {
    const old = this.map.get(k);
    if (old !== undefined) {
      this.map.delete(k);
      if (old !== v) this.onEvict?.(old);
    }
    this.map.set(k, v);
    while (this.map.size > this.max) {
      const oldest = this.map.keys().next().value as string;
      const ov = this.map.get(oldest) as V;
      this.map.delete(oldest);
      this.onEvict?.(ov);
    }
  }

  clear(): void {
    for (const v of this.map.values()) this.onEvict?.(v);
    this.map.clear();
  }
}

export class WorldChunkCache {
  hits = 0;
  misses = 0;
  private readonly chunks: LruCache<HTMLCanvasElement | OffscreenCanvas>;
  private ctxKey = '';
  private scale = 1;

  constructor(
    private readonly factory: CanvasFactory,
    private readonly bake: (ctx: AnyCtx, worldLeft: number, worldTop: number) => void,
    max = 16,
  ) {
    this.chunks = new LruCache(max, (c) => {
      c.width = 0;
      c.height = 0;
    });
  }

  /** Map identity and bake scale are both part of the cache key; any change discards all chunks. */
  setContext(key: string, scale: number): void {
    if (key === this.ctxKey && scale === this.scale) return;
    this.ctxKey = key;
    this.scale = scale;
    this.chunks.clear();
  }

  draw(ctx: CanvasRenderingContext2D, left: number, top: number, right: number, bottom: number): void {
    const visible = visibleChunks(left, top, right, bottom);
    this.chunks.grow(visible.length + 4);
    for (const { cx, cy, key } of visible) {
      let chunk = this.chunks.get(key);
      if (chunk) {
        this.hits++;
      } else {
        this.misses++;
        const px = Math.ceil(CHUNK_SIZE * this.scale);
        chunk = this.factory(px, px);
        const cctx = chunk.getContext('2d') as AnyCtx | null;
        if (cctx) {
          cctx.scale(this.scale, this.scale);
          cctx.translate(-cx * CHUNK_SIZE, -cy * CHUNK_SIZE);
          this.bake(cctx, cx * CHUNK_SIZE, cy * CHUNK_SIZE);
        }
        this.chunks.set(key, chunk);
      }
      ctx.drawImage(chunk, cx * CHUNK_SIZE, cy * CHUNK_SIZE, CHUNK_SIZE, CHUNK_SIZE);
    }
  }
}
