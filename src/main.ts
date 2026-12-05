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
import { HudCustomizer } from './ui/hudCustomizer';
import { LobbyUI } from './ui/lobby';
import { applyTouchAimAssist, TouchControls } from './input/touchControls';
import { loadProfile, recordMatchResult, saveProfile, type PlayerProfile } from './ui/storage';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const touchRoot = document.getElementById('touch-controls-root')!;
const hudRoot = document.getElementById('hud-root')!;
const lobbyRoot = document.getElementById('lobby-root')!;
const customizerRoot = document.getElementById('hud-customizer-root')!;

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
  onOpenHudCustomizer: () => openHudCustomizer(),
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
  onInteract: () => {
    pendingInteract = true;
  },
  onOpenHudCustomizer: () => openHudCustomizer(),
  canPlayAgain: true,
});

const hudCustomizer = new HudCustomizer(customizerRoot);

function openHudCustomizer(): void {
  touchControls.setVisible(false);
  hudCustomizer.open(profile.hudLayout, (nextLayout) => {
    profile = { ...profile, hudLayout: nextLayout };
    saveProfile(profile);
    lobby.setProfile(profile);
    touchControls.applyLayout(nextLayout);
    hud.applyLayout(nextLayout);
  });
}

type InputMode = 'mouse' | 'touch';
const initialCoarseTouch =
  typeof navigator !== 'undefined' &&
  navigator.maxTouchPoints > 0 &&
  Boolean(window.matchMedia?.('(pointer: coarse)').matches);
let activeInputMode: InputMode = initialCoarseTouch ? 'touch' : 'mouse';
let lastTouchAimAngle: number | null = null;

function syncInputModeClass(): void {
  document.body.classList.toggle('input-touch', activeInputMode === 'touch');
}
syncInputModeClass();

function setInputMode(mode: InputMode): void {
  if (activeInputMode === mode) return;
  activeInputMode = mode;
  syncInputModeClass();
  if (mode === 'mouse') {
    touchControls.setVisible(false);
  }
}

const touchControls = new TouchControls(touchRoot, () => {
  audio.unlock();
  setInputMode('touch');
});
touchControls.applyLayout(profile.hudLayout);
hud.applyLayout(profile.hudLayout);

function resolveSwapSlot(inv: { activeSlot: number; guns: readonly (unknown | null)[] }): number {
  const active = inv.activeSlot;
  if (active === 0) return inv.guns[1] ? 1 : 2;
  if (active === 1) return inv.guns[0] ? 0 : 2;
  if (inv.guns[0]) return 0;
  if (inv.guns[1]) return 1;
  return 2;
}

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
  lastTouchAimAngle = null;
  touchControls.setVisible(false);
}

function handleSimEvents(events: SimEvent[]): void {
  if (!transport) return;
  const localId = transport.localPlayerId;
  renderer.ingestEvents(events, localId);
  hud.ingestEvents(events, localId);
  audio.playEvents(events, renderer.camera.x, renderer.camera.y, localId);
}

// Input listeners
window.addEventListener('keydown', (e) => {
  if (document.activeElement?.tagName === 'INPUT') return;
  setInputMode('mouse');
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

window.addEventListener('pointerdown', (e) => {
  audio.unlock();
  if (e.pointerType === 'touch') {
    setInputMode('touch');
  } else if (e.pointerType === 'mouse') {
    setInputMode('mouse');
  }
});

window.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  setInputMode('mouse');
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
  touchControls.resetAll();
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
    const touchPlayable =
      !hudCustomizer.isOpen() &&
      activeInputMode === 'touch' &&
      Boolean(snap && snap.phase !== 'LOBBY' && snap.phase !== 'MATCH_OVER' && localPlayer?.alive);
    touchControls.setVisible(touchPlayable);

    if (localPlayer) {
      const activeSlot = localPlayer.inventory.activeSlot;
      const activeGun = activeSlot === 0 || activeSlot === 1 ? localPlayer.inventory.guns[activeSlot]?.id : undefined;
      touchControls.updateContext({
        inPlane: localPlayer.inPlane,
        airborne: localPlayer.inPlane || localPlayer.isParachuting,
        hasSniper: activeGun === 'sniper',
        scoped: rightMouseDown,
      });
    }

    const touchState = touchControls.getState();

    // Sample and dispatch keyboard + touch input
    const keyMoveX = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    const keyMoveY = (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0);
    const hasTouchMove = activeInputMode === 'touch' && (touchState.moveX !== 0 || touchState.moveY !== 0);
    const moveX = hasTouchMove ? touchState.moveX : keyMoveX;
    const moveY = hasTouchMove ? touchState.moveY : keyMoveY;

    if (touchState.consumeSwap() && pendingSlot === null && localPlayer) {
      pendingSlot = resolveSwapSlot(localPlayer.inventory);
    }

    const worldMouse = renderer.screenToWorld(mouseScreenX, mouseScreenY);
    const mouseAimAngle = localPlayer ? Math.atan2(worldMouse.y - localPlayer.y, worldMouse.x - localPlayer.x) : 0;
    let aimAngle = mouseAimAngle;
    if (activeInputMode === 'touch') {
      const fallbackAim =
        Math.hypot(touchState.moveX, touchState.moveY) > 0.2
          ? Math.atan2(touchState.moveY, touchState.moveX)
          : (lastTouchAimAngle ?? localPlayer?.aimAngle ?? 0);
      const rawTouchAim = touchState.aimAngle ?? fallbackAim;
      lastTouchAimAngle = rawTouchAim;
      aimAngle =
        localPlayer && snap
          ? applyTouchAimAssist(rawTouchAim, localPlayer, snap.players, activeMap.bushes, profile.touchAimAssist)
          : rawTouchAim;
    }

    const input: PlayerInput = {
      seq: ++inputSeq,
      moveX,
      moveY,
      aimAngle,
      fire: mouseDown || (activeInputMode === 'touch' && touchState.fire),
      dash: pendingDash || touchState.consumeDash(),
      reload: pendingReload || touchState.consumeReload(),
      interact: pendingInteract || touchState.consumeInteract(),
      jump: pendingJump || touchState.consumeJump(),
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
        scoped: rightMouseDown || (activeInputMode === 'touch' && touchState.scoped),
        hideCrosshair: activeInputMode === 'touch',
        dt,
        frameMs,
      });
      hud.update(latestSnap, local, spectateTarget, disconnectReason, activeInputMode === 'touch');

      if ((latestSnap.phase === 'MATCH_OVER' || (local && !local.alive)) && local && !matchStatsRecorded) {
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
