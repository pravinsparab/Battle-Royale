import '@fontsource/rajdhani/600.css';
import '@fontsource/rajdhani/700.css';
import './styles.css';
import { SynthAudio } from './audio/synthAudio';
import { LocalTransport } from './net/localTransport';
import { SnapshotInterpolator } from './net/predictor';
import { type GameTransport } from './net/transport';
import { TrysteroTransport } from './net/trysteroTransport';
import { GameRenderer, type RenderSettings } from './render/gameRenderer';
import { MAP_CONFIGS, type MapId, type MapSelectionId } from './sim/constants';
import { generateWorld } from './sim/mapGen';
import type { MapData, PlayerInput, SimEvent } from './sim/types';
import { HudUI } from './ui/hud';
import { LobbyUI } from './ui/lobby';
import { loadProfile, recordMatchResult, type PlayerProfile } from './ui/storage';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const hudRoot = document.getElementById('hud-root')!;
const lobbyRoot = document.getElementById('lobby-root')!;

let profile = loadProfile();
const audio = new SynthAudio();
audio.setMuted(profile.muted);

function renderSettings(p: PlayerProfile): RenderSettings {
  return { quality: p.graphicsQuality, autoQuality: true, showDamageNumbers: p.showDamageNumbers };
}

const renderer = new GameRenderer(ctx, renderSettings(profile));

let transport: GameTransport | null = null;
let interpolator: SnapshotInterpolator | null = null;
let activeMap: MapData | null = null;
let disconnectReason: string | null = null;
let matchStatsRecorded = false;
let spectateIndex = 0;

// Input tracking
const keys = new Set<string>();
let mouseScreenX = window.innerWidth / 2;
let mouseScreenY = window.innerHeight / 2;
let mouseDown = false;
let rightMouseDown = false;
let pendingDash = false;
let pendingReload = false;
let pendingInteract = false;
let pendingJump = false;
let pendingSlot: number | null = null;
let inputSeq = 0;

const lobby = new LobbyUI(lobbyRoot, profile, {
  onStartSolo: (p) => startSoloMatch(p),
  onHostRoom: (code, p) => startP2PRoom(code, true, p),
  onJoinRoom: (code, p) => startP2PRoom(code, false, p),
  onStartP2PMatch: () => transport?.startMatch?.(),
  onLeaveRoom: () => teardownTransport(),
  onToggleMute: (muted) => audio.setMuted(muted),
  onSettingsChange: (p) => {
    profile = p;
    renderer.setSettings(renderSettings(p));
  },
});

const hud = new HudUI(hudRoot, {
  onSelectSlot: (slot) => {
    pendingSlot = slot;
  },
  onSpectatePrev: () => {
    spectateIndex -= 1;
  },
  onSpectateNext: () => {
    spectateIndex += 1;
  },
  onReturnToLobby: () => returnToLobby(),
  onPlayAgain: () => {
    teardownTransport();
    startSoloMatch(profile);
  },
  canPlayAgain: true,
});

function resolveMapId(pref: MapSelectionId): MapId {
  if (pref !== 'random') return pref;
  return MAP_CONFIGS[Math.floor(Math.random() * MAP_CONFIGS.length)].id;
}

function startSoloMatch(p: PlayerProfile): void {
  teardownTransport();
  audio.unlock();
  profile = p;
  disconnectReason = null;
  matchStatsRecorded = false;
  hud.reset();

  const localId = `human_${Math.random().toString(36).slice(2, 7)}`;
  const mapId = resolveMapId(p.mapPreference);
  interpolator = new SnapshotInterpolator(true);
  transport = new LocalTransport(
    { id: localId, name: p.nickname, color: p.color, skin: p.skin },
    {
      onMatchStart: (seed, chosenMapId) => {
        activeMap = generateWorld(seed, chosenMapId).map;
        renderer.resetForMatch(activeMap);
        lobby.hide();
        hud.show();
      },
      onSnapshot: (snap, ts) => interpolator?.push(snap, ts),
      onEvents: (events) => handleSimEvents(events),
    },
    mapId,
  );
}

function startP2PRoom(code: string, isHost: boolean, p: PlayerProfile): void {
  teardownTransport();
  audio.unlock();
  profile = p;
  disconnectReason = null;
  matchStatsRecorded = false;
  hud.reset();

  const mapId = resolveMapId(p.mapPreference);
  interpolator = new SnapshotInterpolator(isHost);
  transport = new TrysteroTransport(
    code,
    isHost,
    { name: p.nickname, color: p.color, skin: p.skin },
    {
      onLobbyPeers: (peers, hostId) => lobby.setRoomPeers(code, isHost, peers, hostId),
      onMatchStart: (seed, chosenMapId) => {
        activeMap = generateWorld(seed, chosenMapId).map;
        renderer.resetForMatch(activeMap);
        lobby.hide();
        hud.show();
      },
      onSnapshot: (snap, ts) => interpolator?.push(snap, ts),
      onEvents: (events) => handleSimEvents(events),
      onHostDisconnected: (reason) => {
        disconnectReason = reason;
      },
    },
    mapId,
  );
}

function returnToLobby(): void {
  teardownTransport();
  hud.hide();
  lobby.clearRoom();
  lobby.setProfile(profile);
  lobby.show();
}

function teardownTransport(): void {
  transport?.destroy();
  transport = null;
  interpolator = null;
  activeMap = null;
}

function handleSimEvents(events: SimEvent[]): void {
  if (!transport) return;
  const localId = transport.localPlayerId;
  renderer.ingestEvents(events, localId);
  hud.ingestEvents(events);
  audio.playEvents(events, renderer.camera.x, renderer.camera.y, localId);
}

// Input listeners
window.addEventListener('keydown', (e) => {
  if (document.activeElement?.tagName === 'INPUT') return;
  const code = e.code;
  keys.add(code);

  if (code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight') {
    pendingDash = true;
    if (code === 'Space') pendingJump = true;
  }
  if (code === 'KeyR') pendingReload = true;
  if (code === 'KeyE' || code === 'KeyF') pendingInteract = true;
  if (code === 'KeyH' || e.key === '?') hud.toggleHelp();
  if (code === 'Escape') hud.closeHelp();
  if (code === 'F3') {
    e.preventDefault();
    renderer.toggleDebug();
  }
  if (code >= 'Digit1' && code <= 'Digit8') {
    pendingSlot = Number(code.slice(5)) - 1;
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

window.addEventListener('mousemove', (e) => {
  mouseScreenX = e.clientX;
  mouseScreenY = e.clientY;
});

window.addEventListener('mousedown', (e) => {
  if (e.button === 0 && (e.target as HTMLElement)?.id === 'game-canvas') {
    audio.unlock();
    mouseDown = true;
  }
  if (e.button === 2 && (e.target as HTMLElement)?.id === 'game-canvas') rightMouseDown = true;
});

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('mouseup', (e) => {
  if (e.button === 0) mouseDown = false;
  if (e.button === 2) rightMouseDown = false;
});

window.addEventListener('blur', () => {
  keys.clear();
  mouseDown = false;
  rightMouseDown = false;
});

function resizeCanvas(): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

let lastFrameTime = performance.now();

function frame(now: number): void {
  const frameMs = now - lastFrameTime;
  const dt = Math.min(0.05, frameMs / 1000);
  lastFrameTime = now;

  if (transport && interpolator && activeMap) {
    const snap = interpolator.getRenderSnapshot(now);
    const localPlayer = snap?.players.find((p) => p.id === transport!.localPlayerId);

    // Sample and dispatch player input
    const moveX = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    const moveY = (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0);

    const worldMouse = renderer.screenToWorld(mouseScreenX, mouseScreenY);
    const aimAngle = localPlayer ? Math.atan2(worldMouse.y - localPlayer.y, worldMouse.x - localPlayer.x) : 0;

    const input: PlayerInput = {
      seq: ++inputSeq,
      moveX,
      moveY,
      aimAngle,
      fire: mouseDown,
      dash: pendingDash,
      reload: pendingReload,
      interact: pendingInteract,
      jump: pendingJump,
      selectSlot: pendingSlot,
    };

    pendingDash = false;
    pendingReload = false;
    pendingInteract = false;
    pendingJump = false;
    pendingSlot = null;

    transport.sendInput(input);
    transport.tick(dt);

    const latestSnap = interpolator.getRenderSnapshot(now);
    if (latestSnap) {
      const { local, spectateTarget } = renderer.renderMatch(latestSnap, {
        localId: transport.localPlayerId,
        spectateIndex,
        aimAngle,
        mouseX: mouseScreenX,
        mouseY: mouseScreenY,
        scoped: rightMouseDown,
        dt,
        frameMs,
      });
      hud.update(latestSnap, local, spectateTarget, disconnectReason);

      if (latestSnap.phase === 'MATCH_OVER' && local && !matchStatsRecorded) {
        matchStatsRecorded = true;
        const finalPlacement = local.alive ? 1 : local.placement;
        profile = recordMatchResult(profile, finalPlacement, local.kills);
      }
    }
  } else {
    // Idle background behind lobby
    ctx.fillStyle = '#323f36';
    ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);
  }

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
