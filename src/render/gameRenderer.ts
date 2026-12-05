import type { SnapshotPlayer, WorldSnapshot } from '../net/transport';
import { getVisionRange, WEAPON_SPECS, BASE_MOVE_SPEED } from '../sim/constants';
import { drawChevron, edgeIndicator } from './indicators';
import type { MapData, SimEvent, StormState } from '../sim/types';
import { outsideStormAmount, stormEdgePoints, stormSegmentsFor } from './stormFx';
import { Camera } from './camera';
import { ConfettiBurst, VictoryCelebration } from './confetti';
import { generateGroundDetail, type GroundDetail } from './groundDecals';
import { CHUNK_SIZE, WorldChunkCache } from './chunkCache';
import { TransientDecals } from './decals';
import { drawDebugOverlay } from './debugOverlay';
import { FloatingTextPool } from './floatingText';
import type { CrosshairInfo } from './entityRenderer';
import {
  EffectsPool,
  isHiddenFromViewer,
  renderPlayersAndCombat,
  renderPropsAndLoot,
  renderScreenOverlays,
  renderTracers,
  TracerTracker,
} from './entityRenderer';
import { MinimapRenderer } from './minimapRenderer';
import { BIOME_PALETTES } from './palette';
import { SHAPE_RECT } from './particlePool';
import { PlayerAnimator, RECOIL_KICK } from './playerAnimator';
import { FrameStats, RenderPipeline, type RenderFrame, type RenderLayer } from './pipeline';
import { QUALITY_PRESETS, QualityGovernor, isDuskMatch, type GraphicsQuality } from './quality';
import { SpriteCache, defaultCanvasFactory, type CanvasFactory } from './spriteCache';
import {
  drawStaticWorld,
  renderStealthBushes,
  renderCanopies,
  renderStormOverlay,
  renderVisionOverlay,
  renderWallsAndRocks,
  renderWaterAnimation,
} from './worldRenderer';

export interface RenderSettings {
  quality: GraphicsQuality;
  autoQuality: boolean;
  showDamageNumbers: boolean;
}

export interface MatchRenderInput {
  localId: string;
  spectateIndex: number;
  aimAngle: number;
  mouseX: number;
  mouseY: number;
  scoped: boolean;
  hideCrosshair?: boolean;
  dt: number;
  frameMs: number;
}

export interface MatchRenderResult {
  local?: SnapshotPlayer;
  spectateTarget?: SnapshotPlayer;
  focus?: SnapshotPlayer;
}

/** Extra world margin culled around the viewport. */
const VIEW_PAD = 80;
const HEARING_RANGE = 1400;
const HEARD_SHOT_TTL = 1.5;
const MAX_HEARD_SHOTS = 24;
const INDICATOR_MARGIN = 40;
const STORM_CHEVRON_RING = 90;
const ROTATION_MARGIN = 60;
const FLIGHT_ZOOM = 0.6;
const SCOPE_ZOOM = 1.15;

/**
 * Normalizes camera base zoom on small mobile viewports so phones see tactical
 * world area comparable to 1280x720 desktop while desktop stays at 1.0.
 */
export function computeViewportBaseZoom(viewW: number, viewH: number): number {
  if (viewW <= 0 || viewH <= 0) return 1;
  const ratio = Math.min(viewW / 1280, viewH / 720) * 1.15;
  return Math.min(1, Math.max(0.58, ratio));
}
const SCOPE_LOOK_AHEAD = 180;
const DEFAULT_LOOK_AHEAD = 45;
const EXPLOSION_ZOOM_PULSE = -0.06;
const EXPLOSION_ZOOM_PULSE_SEC = 0.25;
/** Bake-time cull margin so shadows/labels straddling a chunk edge are not dropped. */
const CHUNK_BAKE_PAD = 32;
const MAX_CHUNK_SCALE = 1.5;
const DEFAULT_VISION = 240;

const HIT_STOP_TIME = 0.04;

/** Red edge vignette scaling with missing HP; heartbeat pulse below 25 HP. */
export function lowHpVignetteAlpha(hp: number, t: number): number {
  if (hp >= 100) return 0;
  let a = 0.5 * (1 - Math.max(0, hp) / 100);
  if (hp < 25) a += 0.15 * Math.pow(Math.max(0, Math.sin(2 * Math.PI * 1.2 * t)), 4);
  return Math.min(1, a);
}

export function drawLowHpVignette(ctx: CanvasRenderingContext2D, w: number, h: number, local: SnapshotPlayer | undefined, t: number): void {
  if (!local || !local.alive) return;
  const a = lowHpVignetteAlpha(local.hp, t);
  if (a <= 0) return;
  const r = Math.hypot(w, h) / 2;
  const g = ctx.createRadialGradient(w / 2, h / 2, r * 0.55, w / 2, h / 2, r);
  g.addColorStop(0, 'rgba(220,38,38,0)');
  g.addColorStop(1, 'rgba(220,38,38,1)');
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

/**
 * Outside-zone grading: purple overlay, then desaturation (skipped on Low via quality.postFx).
 * Uses the local player when alive, otherwise the focus (spectate) player.
 */
export function drawOutsideStormGrade(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  storm: StormState,
  who: SnapshotPlayer | undefined,
  saturate: boolean,
): void {
  if (!who || !who.alive || storm.activeR <= 0) return;
  const amount = outsideStormAmount(who, storm);
  if (amount <= 0) return;
  ctx.save();
  ctx.fillStyle = `rgba(88, 28, 135, ${0.18 * amount})`;
  ctx.fillRect(0, 0, w, h);
  if (saturate) {
    ctx.globalCompositeOperation = 'saturation';
    ctx.fillStyle = `rgba(128, 128, 128, ${0.5 * amount})`;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();
}

/** Owns all per-match render state (camera, effects, caches) and draws a frame through the layer pipeline. */
export class GameRenderer {
  readonly camera = new Camera();
  readonly effects: EffectsPool;
  private readonly tracers = new TracerTracker();
  readonly animator: PlayerAnimator;
  readonly decals = new TransientDecals();
  readonly floatingText = new FloatingTextPool();
  /** Seconds of render-time freeze (kill hit-stop); sim/transport timing is never affected. */
  hitStopRemaining = 0;

  private readonly ctx: CanvasRenderingContext2D;
  private readonly minimap = new MinimapRenderer();
  private readonly chunkCache: WorldChunkCache;
  private readonly stats = new FrameStats();
  private readonly pipeline: RenderPipeline;
  private currentSettings: RenderSettings;
  private governor: QualityGovernor;
  private map: MapData | null = null;
  private groundDetail: GroundDetail | null = null;
  private key = '';
  private smoothVisionRadius = DEFAULT_VISION;
  private renderTime = 0;
  private canopyFade = new Float32Array(0);
  private leafTimers = new Map<string, number>();
  private wakeTimers = new Map<string, number>();
  private readonly sprites: SpriteCache;
  private debug = false;
  private hideCrosshair = false;
  private dusk = false;
  private ambientAcc = 0;
  private localAim = 0;
  private scopedActive = false;
  readonly victory = new VictoryCelebration();
  readonly confetti = new ConfettiBurst();
  private winnerId: string | null = null;
  /** Unscaled wall-clock seconds (ignores hit-stop and slow-mo) for celebration timing. */
  private realClock = 0;
  /** CPU time spent in the previous renderMatch, in ms. */
  private lastWorkMs = 0;
  /** Recent non-local gunshots within earshot, for off-screen indicators. */
  readonly heardShots: { x: number; y: number; t: number }[] = [];

  constructor(ctx: CanvasRenderingContext2D, settings: RenderSettings, factory: CanvasFactory = defaultCanvasFactory) {
    this.ctx = ctx;
    this.sprites = new SpriteCache(factory);
    this.effects = new EffectsPool(factory);
    this.animator = new PlayerAnimator({
      // Per-player effects are tells: never spawn them for players the viewer can't see.
      onFootstep: (x, y, inWater, id) => {
        if (!this.isHidden(id)) this.effects.spawnFootstep(x, y, inWater, this.dustColor());
      },
      onLand: (x, y, id) => {
        if (!this.isHidden(id)) this.effects.spawnLanding(x, y, this.dustColor());
      },
      onArmorBreak: (x, y, id) => {
        if (!this.isHidden(id)) this.effects.spawnArmorBreak(x, y);
      },
      onHealComplete: (x, y, id) => {
        if (!this.isHidden(id)) this.effects.spawnHealPulse(x, y);
      },
    });
    this.currentSettings = { ...settings };
    this.governor = new QualityGovernor(settings.quality, settings.autoQuality);
    this.effects.particles.setCapacity(QUALITY_PRESETS[settings.quality].maxParticles);
    this.chunkCache = new WorldChunkCache(factory, (cctx, wl, wt) => {
      if (!this.map) return;
      drawStaticWorld(
        cctx,
        this.map,
        wl - CHUNK_BAKE_PAD,
        wt - CHUNK_BAKE_PAD,
        wl + CHUNK_SIZE + CHUNK_BAKE_PAD,
        wt + CHUNK_SIZE + CHUNK_BAKE_PAD,
        this.groundDetail,
        { softShadows: true },
      );
    });
    this.pipeline = new RenderPipeline(this.buildLayers());
  }

  get settings(): Readonly<RenderSettings> {
    return this.currentSettings;
  }

  get matchKey(): string {
    return this.key;
  }

  get viewW(): number {
    return typeof window !== 'undefined' ? window.innerWidth : 0;
  }

  get viewH(): number {
    return typeof window !== 'undefined' ? window.innerHeight : 0;
  }

  layerIds(): string[] {
    return this.pipeline.layerIds();
  }

  setSettings(s: RenderSettings): void {
    this.currentSettings = { ...s };
    this.governor = new QualityGovernor(s.quality, s.autoQuality);
    this.effects.particles.setCapacity(QUALITY_PRESETS[s.quality].maxParticles);
    this.dusk = this.map ? isDuskMatch(this.map.seed, QUALITY_PRESETS[s.quality]) : false;
  }

  /** Swim wake: one pale particle behind each fast-moving swimmer every 0.08 s. */
  private isHidden(id: string): boolean {
    return this.effects.isOwnerHidden?.(id) ?? false;
  }

  private emitWakes(players: readonly SnapshotPlayer[]): void {
    for (const p of players) {
      if (!p.inWater || this.isHidden(p.id)) continue;
      const a = this.animator.get(p.id);
      if (!a || a.speed <= 30) continue;
      const next = this.wakeTimers.get(p.id) ?? 0;
      if (this.renderTime < next) continue;
      this.wakeTimers.set(p.id, this.renderTime + 0.08);
      this.effects.particles.spawn({
        x: a.x - Math.cos(a.moveAngle) * 10,
        y: a.y - Math.sin(a.moveAngle) * 10,
        vx: -Math.cos(a.moveAngle) * 12,
        vy: -Math.sin(a.moveAngle) * 12,
        size: 3,
        color: '#e0f2fe',
        life: 0.6,
      });
    }
  }

  /** Red-purple motes drifting just outside the wavy storm edge, only inside the view rect (<= 6/frame). */
  private emitStormParticles(f: RenderFrame): void {
    const { activeX, activeY, activeR } = f.snap.storm;
    if (!(activeR > 0)) return;
    const pts = stormEdgePoints(activeX, activeY, activeR, f.renderTime, stormSegmentsFor(activeR));
    if (pts.length === 0) return;
    let spawned = 0;
    for (let tries = 0; tries < 12 && spawned < 6; tries++) {
      const i = Math.floor(Math.random() * pts.length);
      const a = (i / pts.length) * Math.PI * 2;
      const off = 4 + Math.random() * 14;
      const x = pts[i].x + Math.cos(a) * off;
      const y = pts[i].y + Math.sin(a) * off;
      if (x < f.left || x > f.right || y < f.top || y > f.bottom) continue;
      this.effects.particles.spawn({
        x,
        y,
        vx: Math.cos(a) * 10 + (Math.random() * 2 - 1) * 14,
        vy: Math.sin(a) * 10 + (Math.random() * 2 - 1) * 14 - 8,
        size: 2 + Math.random() * 2,
        color: Math.random() < 0.5 ? '#c026d3' : '#ef4444',
        life: 0.9 + Math.random() * 0.6,
      });
      spawned++;
    }
  }

  /** Biome ambient motes (dust / leaves / spray) spawned inside the view rect at the palette rate. */
  private emitAmbient(f: RenderFrame): void {
    const amb = BIOME_PALETTES[f.map.mapId].ambient;
    this.ambientAcc = Math.min(this.ambientAcc + amb.perSec * f.dt, 8);
    const w = f.right - f.left;
    const h = f.bottom - f.top;
    while (this.ambientAcc >= 1) {
      this.ambientAcc -= 1;
      const x = f.left + Math.random() * w;
      const y = f.top + Math.random() * h;
      const drift = (Math.random() * 2 - 1) * 8;
      if (amb.kind === 'leaf') {
        this.effects.particles.spawn({
          x, y, vx: 10 + drift, vy: 6 + Math.random() * 8, size: 2.5, color: amb.color, life: 4,
          drag: 0.6, shape: SHAPE_RECT, rot: Math.random() * Math.PI * 2, vrot: (Math.random() * 2 - 1) * 3,
        });
      } else if (amb.kind === 'spray') {
        this.effects.particles.spawn({
          x, y, vx: drift, vy: -6 - Math.random() * 8, size: 1.5 + Math.random(), color: amb.color, life: 4, drag: 0.6,
        });
      } else {
        this.effects.particles.spawn({
          x, y, vx: 6 + drift, vy: (Math.random() * 2 - 1) * 5, size: 1.5 + Math.random(), color: amb.color, life: 4, drag: 0.6,
        });
      }
    }
  }

  /** Dusk: dark world wash plus an additive flashlight cone (radius = vision, +-0.6 rad around aim). */
  private drawDusk(f: RenderFrame): void {
    const v = f.focus;
    if (!v || !v.alive || v.inPlane || v.isParachuting) return;
    const ctx = f.ctx;
    const aim = v.id === f.local?.id ? this.localAim : v.aimAngle;
    const r = Math.max(20, f.visionRadius);
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
    ctx.fillRect(f.left, f.top, f.right - f.left, f.bottom - f.top);
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(v.x, v.y, 0, v.x, v.y, r);
    g.addColorStop(0, 'rgba(254,243,199,0.32)');
    g.addColorStop(1, 'rgba(254,243,199,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(v.x, v.y);
    ctx.arc(v.x, v.y, r, aim - 0.6, aim + 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawBiomeGradeAndVignette(f: RenderFrame): void {
    const ctx = f.ctx;
    ctx.fillStyle = BIOME_PALETTES[f.map.mapId].grade;
    ctx.fillRect(0, 0, f.viewW, f.viewH);
    const r = Math.hypot(f.viewW, f.viewH) / 2;
    const g = ctx.createRadialGradient(f.viewW / 2, f.viewH / 2, r * 0.55, f.viewW / 2, f.viewH / 2, r);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.35)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, f.viewW, f.viewH);
  }

  /** One leaf particle per 0.15 s per rustling bush. */
  private emitLeaf(b: { id: string; x: number; y: number; r: number }, t: number, map: MapData): void {
    const next = this.leafTimers.get(b.id) ?? 0;
    if (t < next) return;
    this.leafTimers.set(b.id, t + 0.15);
    const a = Math.random() * Math.PI * 2;
    const d = Math.random() * b.r * 0.8;
    this.effects.particles.spawn({
      x: b.x + Math.cos(a) * d,
      y: b.y + Math.sin(a) * d,
      vx: (Math.random() * 2 - 1) * 40,
      vy: -20 - Math.random() * 30,
      size: 2.5,
      color: BIOME_PALETTES[map.mapId].bushInner,
      life: 0.6,
      rot: a,
      vrot: (Math.random() * 2 - 1) * 8,
    });
  }

  resetForMatch(map: MapData): void {
    this.map = map;
    this.groundDetail = generateGroundDetail(map);
    this.canopyFade = new Float32Array(this.groundDetail.canopies.length);
    this.leafTimers.clear();
    this.wakeTimers.clear();
    this.heardShots.length = 0;
    this.victory.reset();
    this.confetti.clear();
    this.winnerId = null;
    this.key = `${map.seed}_${map.mapId}`;
    this.camera.snapTo(map.flightPath.planeX, map.flightPath.planeY);
    this.camera.zoom = this.camera.targetZoom = FLIGHT_ZOOM;
    this.effects.clear();
    this.tracers.clear();
    this.animator.reset();
    this.decals.clear();
    this.floatingText.clear();
    this.hitStopRemaining = 0;
    this.smoothVisionRadius = DEFAULT_VISION;
    this.ambientAcc = 0;
    this.dusk = isDuskMatch(map.seed, QUALITY_PRESETS[this.governor.quality]);
  }

  ingestEvents(events: SimEvent[], localId: string): void {
    this.effects.casingsEnabled = QUALITY_PRESETS[this.governor.quality].casings;
    this.effects.ingestEvents(events, localId);
    // Look up victim positions before the animator touches state for this batch.
    for (const ev of events) {
      if (ev.type === 'HIT_CONFIRMED') {
        if (ev.attackerId === localId) {
          if (this.currentSettings.showDamageNumbers) {
            const color = ev.isKill ? '#ef4444' : ev.armorBroken ? '#38bdf8' : '#ffffff';
            this.floatingText.spawn(String(Math.round(ev.hpDamage)), ev.x, ev.y - 20, color);
          }
          if (ev.isKill) {
            this.hitStopRemaining = HIT_STOP_TIME;
            this.effects.spawnKillMark(ev.x, ev.y);
            this.floatingText.spawn('+1', ev.x, ev.y, '#ef4444', 20);
          }
        }
        const color = this.animator.colorNear(ev.x, ev.y, 40);
        if (color) this.effects.spawnHitSparks(ev.x, ev.y, color);
      } else if (ev.type === 'ELIMINATED') {
        const last = this.animator.lastPosition(ev.victimId);
        if (last) {
          this.effects.spawnDeath(last.x, last.y, last.color);
          this.decals.add('tombstone', last.x, last.y, last.color);
        }
      } else if (ev.type === 'MATCH_OVER') {
        const color = (ev.winnerId && this.animator.lastPosition(ev.winnerId)?.color) || '#facc15';
        const isLocalWinner = ev.winnerId !== null && ev.winnerId === localId;
        this.winnerId = ev.winnerId;
        this.victory.start(color, isLocalWinner, this.realClock);
        if (isLocalWinner) this.confetti.burst(color, this.viewW);
      }
    }
    this.animator.ingestEvents(events, this.renderTime);
    const camera = this.camera;
    for (const ev of events) {
      if (ev.type === 'SHOT_FIRED' && ev.ownerId !== localId) {
        if (Math.hypot(ev.x - camera.x, ev.y - camera.y) <= HEARING_RANGE) {
          this.heardShots.push({ x: ev.x, y: ev.y, t: this.renderTime });
          if (this.heardShots.length > MAX_HEARD_SHOTS) this.heardShots.shift();
        }
      } else if (ev.type === 'SHOT_FIRED') {
        if (ev.weaponId === 'sniper' || ev.weaponId === 'shotgun') camera.addKick(ev.angle, 0.28);
        else if (ev.weaponId !== 'fists') camera.addKick(ev.angle, 0.1);
      } else if (ev.type === 'EXPLOSION') {
        this.decals.add('scorch', ev.x, ev.y, '#1c1917', ev.radius * 0.45);
        const d = Math.hypot(ev.x - camera.x, ev.y - camera.y);
        if (d < 650) {
          camera.addTrauma(0.55 * (1 - d / 650));
          camera.pulseZoom(EXPLOSION_ZOOM_PULSE, EXPLOSION_ZOOM_PULSE_SEC);
        }
      } else if (ev.type === 'DAMAGE_TAKEN' && ev.victimId === localId) {
        camera.addTrauma(Math.min(0.45, ev.amount / 80));
      }
    }
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return this.camera.screenToWorld(sx, sy, this.viewW, this.viewH);
  }

  toggleDebug(): void {
    this.debug = !this.debug;
  }

  renderMatch(snap: WorldSnapshot, input: MatchRenderInput): MatchRenderResult {
    const map = this.map;
    if (!map) return {};

    const workStart = performance.now();
    this.stats.record(input.frameMs);
    const prevQuality = this.governor.quality;
    // Feed the governor the CPU cost of rendering (previous frame), not the frame interval: a vsync or
    // power-saver frame cap must not strip graphics from a machine that renders comfortably.
    const quality = this.governor.recordFrame(this.lastWorkMs);
    if (quality !== prevQuality) this.effects.particles.setCapacity(QUALITY_PRESETS[quality].maxParticles);

    this.localAim = input.aimAngle;
    const realDt = input.dt;
    this.realClock += realDt;
    this.confetti.update(realDt);
    const dt = this.hitStopRemaining > 0 ? 0 : realDt * this.victory.timeScale(this.realClock);
    if (this.hitStopRemaining > 0) this.hitStopRemaining = Math.max(0, this.hitStopRemaining - realDt);
    const local = snap.players.find((p) => p.id === input.localId);
    const aliveOthers = snap.players.filter((p) => p.alive && p.id !== local?.id);
    let spectateTarget: SnapshotPlayer | undefined;
    if (local && !local.alive && aliveOthers.length > 0) {
      const n = aliveOthers.length;
      spectateTarget = aliveOthers[((input.spectateIndex % n) + n) % n];
    }

    const focus = local?.alive ? local : spectateTarget ?? local;
    const winner = this.victory.active && this.winnerId ? snap.players.find((p) => p.id === this.winnerId) : undefined;
    if (winner) {
      this.scopedActive = false;
      this.camera.targetZoom = this.victory.zoomTarget(this.realClock);
      this.camera.update(winner.x, winner.y, winner.aimAngle, 0, dt);
    } else if (focus) {
      const isLocal = focus.id === local?.id;
      const airborne = focus.inPlane || focus.isParachuting;
      const activeSlot = focus.inventory.activeSlot;
      const activeGun = activeSlot === 0 || activeSlot === 1 ? focus.inventory.guns[activeSlot]?.id : undefined;
      const scoped = isLocal && input.scoped && !airborne && activeGun === 'sniper';
      this.scopedActive = scoped;
      const baseZoom = computeViewportBaseZoom(this.viewW, this.viewH);
      this.camera.targetZoom = baseZoom * (airborne ? FLIGHT_ZOOM : scoped ? SCOPE_ZOOM : 1);
      const lookOffset = !isLocal || focus.inPlane ? 0 : scoped ? SCOPE_LOOK_AHEAD : DEFAULT_LOOK_AHEAD;
      this.camera.update(focus.x, focus.y, isLocal ? input.aimAngle : focus.aimAngle, lookOffset, dt);
    }
    this.hideCrosshair = Boolean(input.hideCrosshair);

    const targetVision = focus ? getVisionRange(focus.inventory, focus.inPlane || focus.isParachuting) : DEFAULT_VISION;
    this.smoothVisionRadius += (targetVision - this.smoothVisionRadius) * (1 - Math.exp(-10 * dt));
    this.renderTime += dt;

    this.effects.isOwnerHidden = (id) => {
      const shooter = snap.players.find((q) => q.id === id);
      return !!shooter && isHiddenFromViewer(shooter, focus, map.bushes, this.smoothVisionRadius);
    };
    this.effects.update(dt);
    this.tracers.update(snap.projectiles, dt);
    this.decals.update(dt);
    this.floatingText.update(dt);
    this.animator.update(snap.players, dt, this.renderTime);
    this.emitWakes(snap.players);

    const viewW = this.viewW;
    const viewH = this.viewH;
    const camX = this.camera.renderX;
    const camY = this.camera.renderY;
    const zoom = this.camera.effectiveZoom;
    const halfW = viewW / 2 / zoom + ROTATION_MARGIN + VIEW_PAD;
    const halfH = viewH / 2 / zoom + ROTATION_MARGIN + VIEW_PAD;

    const ctx = this.ctx;
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, viewW, viewH);

    const frame: RenderFrame = {
      ctx,
      snap,
      map,
      focus,
      local,
      viewW,
      viewH,
      left: camX - halfW,
      top: camY - halfH,
      right: camX + halfW,
      bottom: camY + halfH,
      dt,
      renderTime: this.renderTime,
      quality: QUALITY_PRESETS[quality],
      visionRadius: this.smoothVisionRadius,
      mouseX: input.mouseX,
      mouseY: input.mouseY,
    };
    this.pipeline.render(frame, (c) => this.camera.applyTransform(c, viewW, viewH));

    this.lastWorkMs = performance.now() - workStart;
    return { local, spectateTarget, focus };
  }

  private crosshairInfo(f: RenderFrame): CrosshairInfo | undefined {
    const local = f.local;
    if (!local) return undefined;
    const slot = local.inventory.activeSlot;
    const gunId = slot === 0 || slot === 1 ? local.inventory.guns[slot]?.id : undefined;
    const anim = this.animator.get(local.id);
    const spec = gunId ? WEAPON_SPECS[gunId] : null;
    const kick = gunId ? RECOIL_KICK[gunId] : 0;
    const p = this.camera.worldToScreen(local.x, local.y, f.viewW, f.viewH);
    return {
      spec,
      moving: (anim?.speed ?? 0) > BASE_MOVE_SPEED * 0.1,
      recoil01: kick > 0 ? Math.min(1, (anim?.recoil ?? 0) / kick) : 0,
      distPx: Math.hypot(f.mouseX - p.x, f.mouseY - p.y),
      scoped: this.scopedActive,
    };
  }

  private drawOffscreenIndicators(f: RenderFrame): void {
    const now = this.renderTime;
    while (this.heardShots.length && now - this.heardShots[0].t > HEARD_SHOT_TTL) this.heardShots.shift();
    const viewer = f.local?.alive ? f.local : undefined;
    if (!viewer) return;
    for (const h of this.heardShots) {
      const s = this.camera.worldToScreen(h.x, h.y, f.viewW, f.viewH);
      const ind = edgeIndicator(s.x, s.y, f.viewW, f.viewH, INDICATOR_MARGIN);
      if (ind) drawChevron(f.ctx, ind.x, ind.y, ind.angle, '#f59e0b', 1 - (now - h.t) / HEARD_SHOT_TTL);
    }
    const storm = f.snap.storm;
    if (storm.activeR > 0 && outsideStormAmount(viewer, storm) > 0) {
      const s = this.camera.worldToScreen(storm.nextX, storm.nextY, f.viewW, f.viewH);
      // Safe-zone centre may be on-screen: then point from a ring around the view centre instead.
      const angle = Math.atan2(s.y - f.viewH / 2, s.x - f.viewW / 2);
      const ind = edgeIndicator(s.x, s.y, f.viewW, f.viewH, INDICATOR_MARGIN) ?? {
        x: f.viewW / 2 + Math.cos(angle) * STORM_CHEVRON_RING,
        y: f.viewH / 2 + Math.sin(angle) * STORM_CHEVRON_RING,
        angle,
      };
      drawChevron(f.ctx, ind.x, ind.y, ind.angle, '#a855f7', 0.9);
    }
  }

  private dustColor(): string {
    return this.map ? BIOME_PALETTES[this.map.mapId].dust : BIOME_PALETTES.river.dust;
  }

  private drawWorldStatic(f: RenderFrame): void {
    if (f.quality.chunkCache) {
      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      this.chunkCache.setContext(this.key, Math.min(dpr, MAX_CHUNK_SCALE));
      this.chunkCache.draw(f.ctx, f.left, f.top, f.right, f.bottom);
    } else {
      drawStaticWorld(f.ctx, f.map, f.left, f.top, f.right, f.bottom, f.quality.groundDetail ? this.groundDetail : undefined);
    }
  }

  private buildLayers(): RenderLayer[] {
    const world = (id: string, draw: (f: RenderFrame) => void): RenderLayer => ({ id, space: 'world', draw });
    const screen = (id: string, draw: (f: RenderFrame) => void, enabled?: () => boolean): RenderLayer => ({
      id,
      space: 'screen',
      enabled,
      draw: (f) => {
        f.ctx.save();
        try {
          draw(f);
        } finally {
          f.ctx.restore();
        }
      },
    });

    return [
      world('world-static', (f) => this.drawWorldStatic(f)),
      world('water-anim', (f) => renderWaterAnimation(f.ctx, f.map, f.left, f.top, f.right, f.bottom, f.snap.elapsed, f.quality.ambient ? this.sprites.getCausticTile() : null)),
      world('decals', (f) => this.decals.render(f.ctx, f.left, f.top, f.right, f.bottom)),
      world('loot-props', (f) => renderPropsAndLoot(f.ctx, f.snap, f.left, f.top, f.right, f.bottom)),
      world('walls-rocks', (f) => renderWallsAndRocks(f.ctx, f.map, f.left, f.top, f.right, f.bottom)),
      world('players-combat', (f) =>
        renderPlayersAndCombat(
          f.ctx,
          f.snap,
          f.focus,
          f.map.bushes,
          f.visionRadius,
          (id) => this.animator.get(id),
          f.renderTime,
        ),
      ),
      world('effects', (f) => {
        renderTracers(f.ctx, this.tracers);
        this.effects.render(f.ctx);
        this.floatingText.render(f.ctx);
      }),
      world('bushes', (f) =>
        renderStealthBushes(
          f.ctx,
          f.map,
          f.focus,
          f.snap.players,
          f.left,
          f.top,
          f.right,
          f.bottom,
          f.renderTime,
          (id) => this.animator.get(id),
          (b) => this.emitLeaf(b, f.renderTime, f.map),
        ),
      ),
      world('canopies', (f) =>
        renderCanopies(
          f.ctx,
          this.groundDetail?.canopies ?? [],
          f.focus,
          f.left,
          f.top,
          f.right,
          f.bottom,
          f.renderTime,
          this.canopyFade,
          f.dt,
        ),
      ),
      world('vision', (f) => {
        if (this.dusk) this.drawDusk(f);
        else renderVisionOverlay(f.ctx, f.focus, f.visionRadius);
      }),
      world('storm', (f) => {
        renderStormOverlay(f.ctx, f.snap, f.renderTime);
        if (f.quality.ambient) this.emitStormParticles(f);
      }),
      world('ambient', (f) => {
        if (f.quality.ambient) this.emitAmbient(f);
      }),
      screen('post-fx', (f) => {
        if (f.quality.postFx) this.drawBiomeGradeAndVignette(f);
        drawLowHpVignette(f.ctx, f.viewW, f.viewH, f.local, f.renderTime);
        drawOutsideStormGrade(f.ctx, f.viewW, f.viewH, f.snap.storm, f.local?.alive ? f.local : f.focus, f.quality.postFx);
        this.confetti.render(f.ctx);
      }),
      screen('screen-overlays', (f) => {
        renderScreenOverlays(f.ctx, f.viewW, f.viewH, f.mouseX, f.mouseY, this.effects, f.local, this.crosshairInfo(f), this.hideCrosshair);
        this.drawOffscreenIndicators(f);
      }),
      screen('minimap', (f) => this.minimap.render(f.ctx, f.map, f.snap, f.focus)),
      screen(
        'debug',
        (f) =>
          drawDebugOverlay(f.ctx, this.stats, {
            particles: this.effects.particles.count,
            chunkHits: this.chunkCache.hits,
            chunkMisses: this.chunkCache.misses,
            quality: this.governor.quality,
          }),
        () => this.debug,
      ),
    ];
  }
}
