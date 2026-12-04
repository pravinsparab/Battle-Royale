import type { SnapshotPlayer, WorldSnapshot } from './transport';

interface TimedSnapshot {
  timeMs: number;
  snapshot: WorldSnapshot;
}

const INTERP_DELAY_MS = 75;

export class SnapshotInterpolator {
  private readonly buffer: TimedSnapshot[] = [];
  private readonly isLocalAuthoritative: boolean;

  constructor(isLocalAuthoritative: boolean) {
    this.isLocalAuthoritative = isLocalAuthoritative;
  }

  push(snapshot: WorldSnapshot, receivedAtMs: number): void {
    this.buffer.push({ timeMs: receivedAtMs, snapshot });
    if (this.buffer.length > 12) {
      this.buffer.shift();
    }
  }

  getRenderSnapshot(nowMs: number): WorldSnapshot | null {
    if (this.buffer.length === 0) return null;
    if (this.isLocalAuthoritative || this.buffer.length === 1) {
      return this.buffer[this.buffer.length - 1].snapshot;
    }

    const renderTime = nowMs - INTERP_DELAY_MS;
    let older = this.buffer[0];
    let newer = this.buffer[this.buffer.length - 1];

    for (let i = 0; i < this.buffer.length - 1; i++) {
      if (this.buffer[i].timeMs <= renderTime && this.buffer[i + 1].timeMs >= renderTime) {
        older = this.buffer[i];
        newer = this.buffer[i + 1];
        break;
      }
    }

    const span = newer.timeMs - older.timeMs;
    const t = span > 0 ? Math.max(0, Math.min(1, (renderTime - older.timeMs) / span)) : 1;

    const oldPlayerMap = new Map<string, SnapshotPlayer>();
    for (const p of older.snapshot.players) oldPlayerMap.set(p.id, p);

    const interpPlayers = newer.snapshot.players.map((np) => {
      const op = oldPlayerMap.get(np.id);
      if (!op) return np;
      return {
        ...np,
        x: op.x + (np.x - op.x) * t,
        y: op.y + (np.y - op.y) * t,
        aimAngle: lerpAngle(op.aimAngle, np.aimAngle, t),
      };
    });

    const oldProjMap = new Map(older.snapshot.projectiles.map((p) => [p.id, p]));
    const interpProj = newer.snapshot.projectiles.map((np) => {
      const op = oldProjMap.get(np.id);
      if (!op) return np;
      return {
        ...np,
        x: op.x + (np.x - op.x) * t,
        y: op.y + (np.y - op.y) * t,
      };
    });

    return {
      ...newer.snapshot,
      players: interpPlayers,
      projectiles: interpProj,
    };
  }
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}
