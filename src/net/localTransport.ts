import { FIXED_DT, MATCH_CONTENDERS, type MapId } from '../sim/constants';
import { SimulationEngine, type LobbyContender } from '../sim/engine';
import type { PlayerInput } from '../sim/types';
import {
  buildWorldSnapshot,
  clearPlayerInputEdges,
  mergePendingPlayerInput,
  type GameTransport,
  type TransportCallbacks,
} from './transport';

export class LocalTransport implements GameTransport {
  readonly localPlayerId: string;
  readonly isHost = true;

  private readonly engine: SimulationEngine;
  private readonly callbacks: TransportCallbacks;
  private latestInput: PlayerInput | null = null;
  private accumulator = 0;

  constructor(
    localPlayer: LobbyContender,
    callbacks: TransportCallbacks,
    mapId: MapId = 'river',
    seed = (Date.now() ^ (Math.random() * 1e9)) >>> 0,
  ) {
    this.localPlayerId = localPlayer.id;
    this.callbacks = callbacks;
    this.engine = new SimulationEngine(seed, [localPlayer], MATCH_CONTENDERS, mapId);

    this.callbacks.onMatchStart?.(seed, mapId, [localPlayer]);
    this.callbacks.onSnapshot?.(buildWorldSnapshot(this.engine.world), performance.now());
  }

  sendInput(input: PlayerInput): void {
    this.latestInput = mergePendingPlayerInput(this.latestInput, input);
  }

  tick(dtSeconds: number): void {
    this.accumulator += Math.min(0.1, dtSeconds);
    const inputMap = new Map<string, PlayerInput>();

    let stepped = false;
    while (this.accumulator >= FIXED_DT) {
      this.accumulator -= FIXED_DT;
      if (this.latestInput) {
        inputMap.set(this.localPlayerId, this.latestInput);
      }
      this.engine.step(inputMap, FIXED_DT);
      if (this.latestInput) {
        this.latestInput = clearPlayerInputEdges(this.latestInput);
      }
      if (this.engine.world.events.length > 0) {
        this.callbacks.onEvents?.([...this.engine.world.events]);
      }
      stepped = true;
    }

    if (stepped) {
      this.callbacks.onSnapshot?.(buildWorldSnapshot(this.engine.world), performance.now());
    }
  }

  getEngineWorld() {
    return this.engine.world;
  }

  destroy(): void {
    // No external resources for local transport
  }
}
