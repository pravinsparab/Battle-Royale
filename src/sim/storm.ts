import { STORM_INITIAL_RADIUS, STORM_PHASES, WORLD_SIZE } from './constants';
import { SeededRng } from './rng';
import type { MapData, StormState } from './types';
import { findNearestDryPoint, isPointInWater } from './water';

export function createInitialStorm(rng: SeededRng, map?: MapData): StormState {
  const p1 = STORM_PHASES[0];
  const center = WORLD_SIZE / 2;
  const next = computeNextCenter(center, center, STORM_INITIAL_RADIUS, p1.endRadius, true, rng, map);

  return {
    phase: 1,
    subState: 'WAIT',
    timer: p1.waitDuration,
    activeX: center,
    activeY: center,
    activeR: STORM_INITIAL_RADIUS,
    startX: center,
    startY: center,
    startR: STORM_INITIAL_RADIUS,
    nextX: next.x,
    nextY: next.y,
    nextR: p1.endRadius,
    dps: p1.dps,
  };
}

export function stepStorm(storm: StormState, dt: number, rng: SeededRng, map?: MapData): void {
  if (storm.subState === 'CLOSED') return;

  storm.timer -= dt;
  const spec = STORM_PHASES[storm.phase - 1];

  if (storm.subState === 'WAIT') {
    if (storm.timer <= 0) {
      storm.subState = 'SHRINK';
      storm.timer = spec.shrinkDuration;
      storm.startX = storm.activeX;
      storm.startY = storm.activeY;
      storm.startR = storm.activeR;
    }
    return;
  }

  // SHRINK
  const progress = Math.min(1, Math.max(0, 1 - storm.timer / spec.shrinkDuration));
  storm.activeX = storm.startX + (storm.nextX - storm.startX) * progress;
  storm.activeY = storm.startY + (storm.nextY - storm.startY) * progress;
  storm.activeR = storm.startR + (storm.nextR - storm.startR) * progress;

  if (storm.timer <= 0) {
    storm.activeX = storm.nextX;
    storm.activeY = storm.nextY;
    storm.activeR = storm.nextR;

    if (storm.phase >= STORM_PHASES.length) {
      storm.subState = 'CLOSED';
      storm.timer = 0;
      return;
    }

    const nextSpec = STORM_PHASES[storm.phase];
    storm.phase = nextSpec.phase;
    storm.subState = 'WAIT';
    storm.timer = nextSpec.waitDuration;
    storm.dps = nextSpec.dps;
    storm.startX = storm.activeX;
    storm.startY = storm.activeY;
    storm.startR = storm.activeR;

    const nextCenter = computeNextCenter(
      storm.activeX,
      storm.activeY,
      storm.activeR,
      nextSpec.endRadius,
      nextSpec.phase <= 3,
      rng,
      map,
    );
    storm.nextX = nextCenter.x;
    storm.nextY = nextCenter.y;
    storm.nextR = nextSpec.endRadius;
  }
}

function computeNextCenter(
  currX: number,
  currY: number,
  currR: number,
  nextR: number,
  clampToPlayableMargin: boolean,
  rng: SeededRng,
  map?: MapData,
): { x: number; y: number } {
  const maxOffset = Math.max(0, currR - nextR - 40);

  let fallback = { x: currX, y: currY };
  for (let attempt = 0; attempt < 24; attempt++) {
    const angle = rng.range(0, Math.PI * 2);
    const dist = Math.sqrt(rng.next()) * maxOffset;

    let nx = currX + Math.cos(angle) * dist;
    let ny = currY + Math.sin(angle) * dist;

    if (clampToPlayableMargin) {
      const pad = Math.min(WORLD_SIZE / 2 - 40, nextR + 80);
      nx = Math.max(pad, Math.min(WORLD_SIZE - pad, nx));
      ny = Math.max(pad, Math.min(WORLD_SIZE - pad, ny));
    }

    if (attempt === 0) fallback = { x: nx, y: ny };
    if (!map || !isPointInWater(nx, ny, map)) {
      return { x: nx, y: ny };
    }
  }

  // Fallback: pick nearest dry POI/bridge point inside allowed offset
  if (map) {
    const dry = findNearestDryPoint(currX, currY, map);
    const dx = dry.x - currX;
    const dy = dry.y - currY;
    const d = Math.hypot(dx, dy);
    if (d <= maxOffset && !isPointInWater(dry.x, dry.y, map)) {
      return dry;
    }
    if (d > 0.01) {
      const clampedX = currX + (dx / d) * maxOffset;
      const clampedY = currY + (dy / d) * maxOffset;
      if (!isPointInWater(clampedX, clampedY, map)) return { x: clampedX, y: clampedY };
    }
  }

  return fallback;
}

export function isOutsideStorm(x: number, y: number, storm: StormState): boolean {
  const dx = x - storm.activeX;
  const dy = y - storm.activeY;
  return dx * dx + dy * dy > storm.activeR * storm.activeR;
}
