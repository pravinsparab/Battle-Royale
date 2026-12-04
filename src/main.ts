import './styles.css';
import { SynthAudio } from './audio/synthAudio';
import { LocalTransport } from './net/localTransport';
import { SnapshotInterpolator } from './net/predictor';
import { type GameTransport, type SnapshotPlayer, type WorldSnapshot } from './net/transport';
import { TrysteroTransport } from './net/trysteroTransport';
import { Camera } from './render/camera';
import {
  EffectsPool,
  renderPlayersAndCombat,
  renderPropsAndLoot,
  renderScreenOverlays,
} from './render/entityRenderer';
import { MinimapRenderer } from './render/minimapRenderer';
import {
  renderStealthBushes,
  renderStormOverlay,
  renderVisionOverlay,
  renderWallsAndRocks,
  drawStaticWorld,
  renderWaterAnimation,
} from './render/worldRenderer';
import { getVisionRange, MAP_CONFIGS, type MapId, type MapSelectionId } from './sim/constants';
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

const camera = new Camera();
const effects = new EffectsPool();
const minimap = new MinimapRenderer();

let transport: GameTransport | null = null;
let interpolator: SnapshotInterpolator | null = null;
let activeMap: MapData | null = null;
let disconnectReason: string | null = null;
let matchStatsRecorded = false;
let spectateIndex = 0;
let smoothVisionRadius = 240;

// Input tracking
const keys = new Set<string>();
let mouseScreenX = window.innerWidth / 2;
let mouseScreenY = window.innerHeight / 2;
let mouseDown = false;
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
  effects.particles.clear();
  effects.rings = [];
  hud.reset();

  const localId = `human_${Math.random().toString(36).slice(2, 7)}`;
  const mapId = resolveMapId(p.mapPreference);
  interpolator = new SnapshotInterpolator(true);
  transport = new LocalTransport(
    { id: localId, name: p.nickname, color: p.color, skin: p.skin },
    {
      onMatchStart: (seed, chosenMapId) => {
        activeMap = generateWorld(seed, chosenMapId).map;
        camera.snapTo(activeMap.flightPath.planeX, activeMap.flightPath.planeY);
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
  effects.particles.clear();
  effects.rings = [];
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
        camera.snapTo(activeMap.flightPath.planeX, activeMap.flightPath.planeY);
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
  effects.ingestEvents(events, localId);
  hud.ingestEvents(events);
  audio.playEvents(events, camera.x, camera.y, localId);

  for (const ev of events) {
    if (ev.type === 'SHOT_FIRED' && ev.ownerId === localId) {
      if (ev.weaponId === 'sniper' || ev.weaponId === 'shotgun') camera.addTrauma(0.28);
      else if (ev.weaponId !== 'fists') camera.addTrauma(0.1);
    } else if (ev.type === 'EXPLOSION') {
      const d = Math.hypot(ev.x - camera.x, ev.y - camera.y);
      if (d < 650) camera.addTrauma(0.55 * (1 - d / 650));
    } else if (ev.type === 'DAMAGE_TAKEN' && ev.victimId === localId) {
      camera.addTrauma(Math.min(0.45, ev.amount / 80));
    }
  }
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
});

window.addEventListener('mouseup', (e) => {
  if (e.button === 0) mouseDown = false;
});

window.addEventListener('blur', () => {
  keys.clear();
  mouseDown = false;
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
  const dt = Math.min(0.05, (now - lastFrameTime) / 1000);
  lastFrameTime = now;

  if (transport && interpolator && activeMap) {
    const snap = interpolator.getRenderSnapshot(now);
    const localPlayer = snap?.players.find((p) => p.id === transport!.localPlayerId);

    // Sample and dispatch player input
    const moveX = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    const moveY = (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0);

    const viewW = window.innerWidth;
    const viewH = window.innerHeight;
    const worldMouseX = camera.x - viewW / 2 + mouseScreenX;
    const worldMouseY = camera.y - viewH / 2 + mouseScreenY;
    const aimAngle = localPlayer
      ? Math.atan2(worldMouseY - localPlayer.y, worldMouseX - localPlayer.x)
      : 0;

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
      renderFrame(latestSnap, dt, aimAngle);
    }
  } else {
    // Idle background behind lobby
    ctx.fillStyle = '#323f36';
    ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);
  }

  requestAnimationFrame(frame);
}

function renderFrame(snap: WorldSnapshot, dt: number, localAimAngle: number): void {
  if (!activeMap || !transport) return;

  const localPlayer = snap.players.find((p) => p.id === transport!.localPlayerId);
  const aliveOthers = snap.players.filter((p) => p.alive && p.id !== localPlayer?.id);
  let spectateTarget: SnapshotPlayer | undefined;

  if (localPlayer && !localPlayer.alive && aliveOthers.length > 0) {
    const idx = ((spectateIndex % aliveOthers.length) + aliveOthers.length) % aliveOthers.length;
    spectateTarget = aliveOthers[idx];
  }

  const focus = localPlayer?.alive ? localPlayer : spectateTarget ?? localPlayer;
  if (focus) {
    const lookOffset = focus.id === localPlayer?.id && !focus.inPlane ? 45 : 0;
    camera.update(focus.x, focus.y, focus.id === localPlayer?.id ? localAimAngle : focus.aimAngle, lookOffset, dt);
  }

  const targetVision = focus
    ? getVisionRange(focus.inventory, focus.inPlane || focus.isParachuting)
    : 240;
  smoothVisionRadius += (targetVision - smoothVisionRadius) * (1 - Math.exp(-10 * dt));

  effects.update(dt);

  const viewW = window.innerWidth;
  const viewH = window.innerHeight;
  const camX = camera.renderX;
  const camY = camera.renderY;
  const left = camX - viewW / 2 - 80;
  const top = camY - viewH / 2 - 80;
  const right = camX + viewW / 2 + 80;
  const bottom = camY + viewH / 2 + 80;

  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, viewW, viewH);

  ctx.save();
  ctx.translate(viewW / 2 - camX, viewH / 2 - camY);

  drawStaticWorld(ctx, activeMap, left, top, right, bottom);
  renderWaterAnimation(ctx, activeMap, left, top, right, bottom, snap.elapsed);
  renderPropsAndLoot(ctx, snap, left, top, right, bottom);
  renderWallsAndRocks(ctx, activeMap, left, top, right, bottom);
  renderPlayersAndCombat(ctx, snap, focus, activeMap.bushes, smoothVisionRadius);
  effects.render(ctx);
  renderStealthBushes(ctx, activeMap, focus, snap.players, left, top, right, bottom);
  renderVisionOverlay(ctx, focus, smoothVisionRadius);
  renderStormOverlay(ctx, snap);

  ctx.restore();

  renderScreenOverlays(ctx, viewW, viewH, mouseScreenX, mouseScreenY, effects, localPlayer);
  minimap.render(ctx, activeMap, snap, focus);
  hud.update(snap, localPlayer, spectateTarget, disconnectReason);

  if (snap.phase === 'MATCH_OVER' && localPlayer && !matchStatsRecorded) {
    matchStatsRecorded = true;
    const finalPlacement = localPlayer.alive ? 1 : localPlayer.placement;
    profile = recordMatchResult(profile, finalPlacement, localPlayer.kills);
  }
}

requestAnimationFrame(frame);
