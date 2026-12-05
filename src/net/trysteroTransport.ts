import { joinRoom, selfId, type Room } from 'trystero/mqtt';
import { FIXED_DT, MATCH_CONTENDERS, type FighterSkinId, type MapId } from '../sim/constants';
import { SimulationEngine, type LobbyContender } from '../sim/engine';
import type { PlayerInput, SimEvent } from '../sim/types';
import {
  buildWorldSnapshot,
  clearPlayerInputEdges,
  mergePendingPlayerInput,
  type GameTransport,
  type TransportCallbacks,
  type WorldSnapshot,
} from './transport';

const APP_ID = 'vector-royale-io-v1';

interface MetaPayload {
  name: string;
  color: string;
  skin: FighterSkinId;
  isHost: boolean;
}

interface StartPayload {
  seed: number;
  mapId: MapId;
  hostId: string;
  contenders: LobbyContender[];
}

export class TrysteroTransport implements GameTransport {
  readonly localPlayerId = selfId;
  readonly isHost: boolean;

  private readonly room: Room;
  private readonly callbacks: TransportCallbacks;
  private readonly localProfile: LobbyContender;
  private readonly mapId: MapId;
  private readonly peers = new Map<string, LobbyContender>();
  private readonly peerInputs = new Map<string, PlayerInput>();

  private hostId: string | null = null;
  private engine: SimulationEngine | null = null;
  private accumulator = 0;
  private lastHostSnapshotAt = 0;
  private matchStarted = false;
  private destroyed = false;

  private sendMeta!: (data: MetaPayload, target?: string | string[] | null) => Promise<void[]>;
  private sendStart!: (data: StartPayload, target?: string | string[] | null) => Promise<void[]>;
  private sendInputMsg!: (data: PlayerInput, target?: string | string[] | null) => Promise<void[]>;
  private sendSnapshotMsg!: (data: WorldSnapshot, target?: string | string[] | null) => Promise<void[]>;
  private sendEventsMsg!: (data: SimEvent[], target?: string | string[] | null) => Promise<void[]>;

  constructor(
    roomCode: string,
    isHost: boolean,
    profile: { name: string; color: string; skin: FighterSkinId },
    callbacks: TransportCallbacks,
    mapId: MapId = 'river',
  ) {
    this.isHost = isHost;
    this.callbacks = callbacks;
    this.mapId = mapId;
    this.localProfile = { id: selfId, name: profile.name, color: profile.color, skin: profile.skin };
    this.peers.set(selfId, this.localProfile);
    if (isHost) this.hostId = selfId;

    this.room = joinRoom({ appId: APP_ID }, roomCode.trim().toUpperCase());
    this.bindActions();
    this.notifyLobby();
  }

  private bindActions(): void {
    const [sendMeta, recvMeta] = this.room.makeAction<any>('meta');
    const [sendStart, recvStart] = this.room.makeAction<any>('start');
    const [sendInput, recvInput] = this.room.makeAction<any>('inp');
    const [sendSnapshot, recvSnapshot] = this.room.makeAction<any>('snap');
    const [sendEvents, recvEvents] = this.room.makeAction<any>('evt');

    this.sendMeta = sendMeta;
    this.sendStart = sendStart;
    this.sendInputMsg = sendInput;
    this.sendSnapshotMsg = sendSnapshot;
    this.sendEventsMsg = sendEvents;

    this.room.onPeerJoin((peerId) => {
      void this.sendMeta(
        {
          name: this.localProfile.name,
          color: this.localProfile.color,
          skin: this.localProfile.skin ?? 'ranger',
          isHost: this.isHost,
        },
        peerId,
      );
    });

    this.room.onPeerLeave((peerId) => {
      this.peers.delete(peerId);
      this.peerInputs.delete(peerId);
      this.notifyLobby();
      if (!this.isHost && this.matchStarted && peerId === this.hostId) {
        this.callbacks.onHostDisconnected?.('Host left the match.');
      }
    });

    recvMeta((data: MetaPayload, peerId) => {
      this.peers.set(peerId, {
        id: peerId,
        name: data.name,
        color: data.color,
        skin: data.skin ?? 'ranger',
      });
      if (data.isHost) this.hostId = peerId;
      this.notifyLobby();
    });

    recvStart((data: StartPayload, peerId) => {
      if (this.isHost) return;
      this.hostId = data.hostId || peerId;
      this.matchStarted = true;
      this.lastHostSnapshotAt = performance.now();
      this.callbacks.onMatchStart?.(data.seed, data.mapId ?? 'river', data.contenders);
    });

    recvInput((input: PlayerInput, peerId) => {
      if (!this.isHost) return;
      const prev = this.peerInputs.get(peerId);
      if (!prev || input.seq > prev.seq) {
        this.peerInputs.set(peerId, mergePendingPlayerInput(prev, input));
      }
    });

    recvSnapshot((snapshot: WorldSnapshot) => {
      if (this.isHost) return;
      this.lastHostSnapshotAt = performance.now();
      this.callbacks.onSnapshot?.(snapshot, this.lastHostSnapshotAt);
    });

    recvEvents((events: SimEvent[]) => {
      if (this.isHost) return;
      this.callbacks.onEvents?.(events);
    });
  }

  private notifyLobby(): void {
    this.callbacks.onLobbyPeers?.(Array.from(this.peers.values()), this.hostId ?? selfId);
  }

  startMatch(): void {
    if (!this.isHost || this.matchStarted) return;
    const seed = (Date.now() ^ (Math.random() * 1e9)) >>> 0;
    const contenders = Array.from(this.peers.values());

    this.matchStarted = true;
    this.engine = new SimulationEngine(seed, contenders, MATCH_CONTENDERS, this.mapId);

    void this.sendStart({ seed, mapId: this.mapId, hostId: selfId, contenders });
    this.callbacks.onMatchStart?.(seed, this.mapId, contenders);
    this.callbacks.onSnapshot?.(buildWorldSnapshot(this.engine.world), performance.now());
  }

  sendInput(input: PlayerInput): void {
    if (this.isHost) {
      this.peerInputs.set(selfId, mergePendingPlayerInput(this.peerInputs.get(selfId), input));
      return;
    }
    if (this.hostId && this.matchStarted) {
      void this.sendInputMsg(input, this.hostId);
    }
  }

  tick(dtSeconds: number): void {
    if (this.destroyed || !this.matchStarted) return;

    if (!this.isHost) {
      if (this.lastHostSnapshotAt > 0 && performance.now() - this.lastHostSnapshotAt > 3500) {
        this.callbacks.onHostDisconnected?.('Host connection timed out.');
        this.matchStarted = false;
      }
      return;
    }

    if (!this.engine) return;
    this.accumulator += Math.min(0.1, dtSeconds);
    let stepped = false;
    const accumulatedEvents: SimEvent[] = [];

    while (this.accumulator >= FIXED_DT) {
      this.accumulator -= FIXED_DT;
      this.engine.step(this.peerInputs, FIXED_DT);
      for (const [peerId, inp] of this.peerInputs) {
        this.peerInputs.set(peerId, clearPlayerInputEdges(inp));
      }
      if (this.engine.world.events.length > 0) {
        accumulatedEvents.push(...this.engine.world.events);
      }
      stepped = true;
    }

    if (accumulatedEvents.length > 0) {
      this.callbacks.onEvents?.(accumulatedEvents);
      void this.sendEventsMsg(accumulatedEvents);
    }

    if (stepped) {
      const hostSnap = buildWorldSnapshot(this.engine.world);
      this.callbacks.onSnapshot?.(hostSnap, performance.now());

      // Send AOI-culled snapshots per remote peer
      for (const peerId of this.peers.keys()) {
        if (peerId === selfId) continue;
        const peerPlayer = this.engine.world.players.find((p) => p.id === peerId);
        const snap = peerPlayer
          ? buildWorldSnapshot(this.engine.world, peerPlayer.x, peerPlayer.y)
          : hostSnap;
        void this.sendSnapshotMsg(snap, peerId);
      }
    }
  }

  destroy(): void {
    this.destroyed = true;
    void this.room.leave();
  }
}
