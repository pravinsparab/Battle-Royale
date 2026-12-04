import type { FrameStats } from './pipeline';
import type { GraphicsQuality } from './quality';

export function drawDebugOverlay(
  ctx: CanvasRenderingContext2D,
  stats: FrameStats,
  info: { particles: number; chunkHits: number; chunkMisses: number; quality: GraphicsQuality },
): void {
  const lines = [
    `${stats.fps.toFixed(0)} fps  ${stats.avgMs.toFixed(1)} ms`,
    `quality: ${info.quality}`,
    `particles: ${info.particles}`,
    `chunks: ${info.chunkHits} hit / ${info.chunkMisses} miss`,
  ];
  ctx.save();
  ctx.font = '12px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(8, 8, 190, lines.length * 15 + 8);
  ctx.fillStyle = '#9fffb0';
  lines.forEach((t, i) => ctx.fillText(t, 12, 12 + i * 15));
  ctx.restore();
}
