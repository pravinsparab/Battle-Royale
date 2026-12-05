import type { SnapshotPlayer } from '../net/transport';
import { isHiddenFromViewer } from '../render/entityRenderer';
import { getVisionRange } from '../sim/constants';
import type { BushCircle } from '../sim/types';
import { createDefaultHudLayout, type HudLayoutConfig, type HudWidgetLayout, type TouchWidgetId } from '../ui/storage';

export interface StickOutput {
  x: number;
  y: number;
  magnitude: number;
  angle: number;
}

export interface TouchContextState {
  inPlane: boolean;
  airborne: boolean;
  hasSniper: boolean;
  scoped: boolean;
}

export interface TouchFrameState {
  moveX: number;
  moveY: number;
  aimAngle: number | null;
  fire: boolean;
  scoped: boolean;
  consumeDash(): boolean;
  consumeJump(): boolean;
  consumeReload(): boolean;
  consumeInteract(): boolean;
  consumeSwap(): boolean;
}

const STICK_MAX_RADIUS = 52;
const STICK_DEADZONE_PX = 8;
const AIM_AUTO_FIRE_MAGNITUDE = 0.55;
const AIM_ASSIST_CONE_RAD = 0.28;
const AIM_ASSIST_MAX_RANGE = 620;
const AIM_ASSIST_BLEND = 0.55;

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Converts raw pointer displacement from a virtual stick origin into normalized
 * axis values in [-1, 1], rescaled magnitude in [0, 1], and direction angle.
 */
export function computeStickVector(
  dx: number,
  dy: number,
  maxRadius: number,
  deadzonePx = STICK_DEADZONE_PX,
): StickOutput {
  const dist = Math.hypot(dx, dy);
  const safeMax = Math.max(1, maxRadius);
  const safeDead = Math.max(0, deadzonePx);
  if (dist <= safeDead || safeMax <= safeDead) {
    return { x: 0, y: 0, magnitude: 0, angle: 0 };
  }
  const clamped = Math.min(dist, safeMax);
  const magnitude = Math.min(1, (clamped - safeDead) / (safeMax - safeDead));
  const angle = Math.atan2(dy, dx);
  return {
    x: Math.cos(angle) * magnitude,
    y: Math.sin(angle) * magnitude,
    magnitude,
    angle,
  };
}

/**
 * Softly pulls touch aim toward the closest-angle visible enemy inside a narrow
 * forward cone, ignoring enemies concealed in smoke, out of range, or hidden in bushes.
 */
export function applyTouchAimAssist(
  baseAngle: number,
  viewer: SnapshotPlayer,
  players: readonly SnapshotPlayer[],
  bushes: readonly BushCircle[],
  enabled: boolean,
): number {
  if (!enabled || !viewer.alive || viewer.inPlane || viewer.isParachuting) {
    return baseAngle;
  }

  const visionRadius = getVisionRange(viewer.inventory, false);
  const maxRange = Math.min(visionRadius, AIM_ASSIST_MAX_RANGE);
  let bestScore = Infinity;
  let bestDiff = 0;

  for (const target of players) {
    if (target.id === viewer.id || !target.alive || target.inPlane) continue;

    const dx = target.x - viewer.x;
    const dy = target.y - viewer.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= 1 || dist > maxRange) continue;

    if (isHiddenFromViewer(target, viewer, bushes as BushCircle[], visionRadius)) {
      continue;
    }

    const targetAngle = Math.atan2(dy, dx);
    const diff = normalizeAngle(targetAngle - baseAngle);
    const absDiff = Math.abs(diff);
    if (absDiff > AIM_ASSIST_CONE_RAD) continue;

    const score = absDiff + dist / 4000;
    if (score < bestScore) {
      bestScore = score;
      bestDiff = diff;
    }
  }

  if (bestScore === Infinity) return baseAngle;
  return normalizeAngle(baseAngle + bestDiff * AIM_ASSIST_BLEND);
}

interface ActiveStick {
  pointerId: number | null;
  originX: number;
  originY: number;
  scale: number;
  vec: StickOutput;
}

/**
 * Multi-touch virtual dual-stick and thumb action cluster for phones and tablets.
 * Listens via PointerEvents with pointer capture so rapid thumb drags never drop input.
 */
export class TouchControls {
  private readonly root: HTMLElement;
  private readonly onTouchActivity?: () => void;

  private readonly moveZone: HTMLDivElement;
  private readonly moveBase: HTMLDivElement;
  private readonly moveKnob: HTMLDivElement;

  private readonly aimZone: HTMLDivElement;
  private readonly aimBase: HTMLDivElement;
  private readonly aimKnob: HTMLDivElement;

  private readonly fireBtn: HTMLButtonElement;
  private readonly dashBtn: HTMLButtonElement;
  private readonly reloadBtn: HTMLButtonElement;
  private readonly swapBtn: HTMLButtonElement;
  private readonly scopeBtn: HTMLButtonElement;

  private moveStick: ActiveStick = {
    pointerId: null,
    originX: 0,
    originY: 0,
    scale: 1,
    vec: { x: 0, y: 0, magnitude: 0, angle: 0 },
  };
  private aimStick: ActiveStick = {
    pointerId: null,
    originX: 0,
    originY: 0,
    scale: 1,
    vec: { x: 0, y: 0, magnitude: 0, angle: 0 },
  };

  private lastAimAngle: number | null = null;
  private firePointerId: number | null = null;
  private scopedState = false;
  private hasSniperState = false;
  private inPlaneState = false;

  private pendingDash = false;
  private pendingJump = false;
  private pendingReload = false;
  private pendingInteract = false;
  private pendingSwap = false;

  private readonly cleanups: Array<() => void> = [];

  constructor(root: HTMLElement, onTouchActivity?: () => void) {
    this.root = root;
    this.onTouchActivity = onTouchActivity;

    this.root.innerHTML = `
      <div class="touch-pad touch-pad-left" aria-hidden="true"></div>
      <div class="touch-pad touch-pad-right" aria-hidden="true"></div>
      <div class="touch-stick-base touch-move-base" aria-hidden="true">
        <div class="touch-stick-knob touch-move-knob"></div>
      </div>
      <div class="touch-stick-base touch-aim-base" aria-hidden="true">
        <div class="touch-stick-knob touch-aim-knob"></div>
      </div>
      <button type="button" class="touch-btn touch-btn-scope" data-action="scope" aria-label="Toggle scope" aria-pressed="false">SCOPE</button>
      <button type="button" class="touch-btn touch-btn-reload" data-action="reload" aria-label="Reload weapon">RLD</button>
      <button type="button" class="touch-btn touch-btn-swap" data-action="swap" aria-label="Swap weapon">SWAP</button>
      <button type="button" class="touch-btn touch-btn-dash" data-action="dash" aria-label="Dash or drop">DASH</button>
      <button type="button" class="touch-btn touch-btn-fire" data-action="fire" aria-label="Fire weapon">FIRE</button>
    `;

    this.moveZone = this.root.querySelector('.touch-pad-left')!;
    this.moveBase = this.root.querySelector('.touch-move-base')!;
    this.moveKnob = this.root.querySelector('.touch-move-knob')!;

    this.aimZone = this.root.querySelector('.touch-pad-right')!;
    this.aimBase = this.root.querySelector('.touch-aim-base')!;
    this.aimKnob = this.root.querySelector('.touch-aim-knob')!;

    this.fireBtn = this.root.querySelector('.touch-btn-fire')!;
    this.dashBtn = this.root.querySelector('.touch-btn-dash')!;
    this.reloadBtn = this.root.querySelector('.touch-btn-reload')!;
    this.swapBtn = this.root.querySelector('.touch-btn-swap')!;
    this.scopeBtn = this.root.querySelector('.touch-btn-scope')!;

    this.bindStick(this.moveZone, this.moveBase, this.moveKnob, this.moveStick, () => {});
    this.bindStick(this.aimZone, this.aimBase, this.aimKnob, this.aimStick, (vec) => {
      if (vec.magnitude > 0) {
        this.lastAimAngle = vec.angle;
      }
      this.aimBase.classList.toggle('firing', vec.magnitude >= AIM_AUTO_FIRE_MAGNITUDE);
    });

    this.bindHoldButton(this.fireBtn);
    this.bindTapButton(this.dashBtn, () => {
      if (this.inPlaneState) {
        this.pendingJump = true;
      } else {
        this.pendingDash = true;
      }
    });
    this.bindTapButton(this.reloadBtn, () => {
      this.pendingReload = true;
    });
    this.bindTapButton(this.swapBtn, () => {
      this.pendingSwap = true;
    });
    this.bindTapButton(this.scopeBtn, () => {
      if (!this.hasSniperState) return;
      this.scopedState = !this.scopedState;
      this.syncContextButtons();
    });

    this.applyLayout(createDefaultHudLayout());
    this.syncContextButtons();
  }

  /** Applies custom positions, scales, and opacities to sticks and action buttons. */
  applyLayout(layout: HudLayoutConfig): void {
    const moveW = layout.widgets.moveStick;
    const aimW = layout.widgets.aimStick;

    this.moveStick.scale = moveW.scale;
    this.aimStick.scale = aimW.scale;
    this.applyStickRestStyle(this.moveBase, moveW);
    this.applyStickRestStyle(this.aimBase, aimW);

    const moveOnLeft = moveW.xPct <= aimW.xPct;
    const splitPct = Math.min(72, Math.max(28, ((moveW.xPct + aimW.xPct) / 2) * 100));
    if (moveOnLeft) {
      this.moveZone.style.left = '0%';
      this.moveZone.style.width = `${splitPct}%`;
      this.aimZone.style.left = `${splitPct}%`;
      this.aimZone.style.width = `${100 - splitPct}%`;
    } else {
      this.aimZone.style.left = '0%';
      this.aimZone.style.width = `${splitPct}%`;
      this.moveZone.style.left = `${splitPct}%`;
      this.moveZone.style.width = `${100 - splitPct}%`;
    }

    const buttons: Array<[TouchWidgetId, HTMLButtonElement]> = [
      ['fire', this.fireBtn],
      ['dash', this.dashBtn],
      ['reload', this.reloadBtn],
      ['swap', this.swapBtn],
      ['scope', this.scopeBtn],
    ];
    for (const [id, btn] of buttons) {
      const w = layout.widgets[id];
      btn.style.left = `${(w.xPct * 100).toFixed(2)}%`;
      btn.style.top = `${(w.yPct * 100).toFixed(2)}%`;
      btn.style.setProperty('--btn-scale', String(w.scale));
      btn.style.setProperty('--btn-opacity', String(w.opacity));
    }
  }

  private applyStickRestStyle(base: HTMLElement, w: HudWidgetLayout): void {
    base.style.setProperty('--rest-left', `${(w.xPct * 100).toFixed(2)}%`);
    base.style.setProperty('--rest-top', `${(w.yPct * 100).toFixed(2)}%`);
    base.style.setProperty('--stick-scale', String(w.scale));
    base.style.setProperty('--stick-opacity', String(w.opacity));
  }

  setVisible(visible: boolean): void {
    this.root.classList.toggle('touch-visible', visible);
    if (!visible) {
      this.resetAll();
    }
  }

  updateContext(ctx: TouchContextState): void {
    const changed =
      this.inPlaneState !== ctx.inPlane ||
      this.hasSniperState !== ctx.hasSniper ||
      (this.scopedState && (!ctx.hasSniper || ctx.airborne));

    this.inPlaneState = ctx.inPlane;
    this.hasSniperState = ctx.hasSniper;
    if (!ctx.hasSniper || ctx.airborne) {
      this.scopedState = false;
    }

    if (changed) {
      this.syncContextButtons();
    }
  }

  getState(): TouchFrameState {
    const aimStickFiring = this.aimStick.vec.magnitude >= AIM_AUTO_FIRE_MAGNITUDE;
    return {
      moveX: this.moveStick.vec.x,
      moveY: this.moveStick.vec.y,
      aimAngle: this.lastAimAngle,
      fire: this.firePointerId !== null || aimStickFiring,
      scoped: this.scopedState && this.hasSniperState,
      consumeDash: () => {
        const v = this.pendingDash;
        this.pendingDash = false;
        return v;
      },
      consumeJump: () => {
        const v = this.pendingJump;
        this.pendingJump = false;
        return v;
      },
      consumeReload: () => {
        const v = this.pendingReload;
        this.pendingReload = false;
        return v;
      },
      consumeInteract: () => {
        const v = this.pendingInteract;
        this.pendingInteract = false;
        return v;
      },
      consumeSwap: () => {
        const v = this.pendingSwap;
        this.pendingSwap = false;
        return v;
      },
    };
  }

  resetAll(): void {
    this.moveStick.pointerId = null;
    this.moveStick.vec = { x: 0, y: 0, magnitude: 0, angle: 0 };
    this.resetStickVisual(this.moveBase, this.moveKnob);

    this.aimStick.pointerId = null;
    this.aimStick.vec = { x: 0, y: 0, magnitude: 0, angle: 0 };
    this.resetStickVisual(this.aimBase, this.aimKnob);
    this.aimBase.classList.remove('firing');

    this.firePointerId = null;
    this.fireBtn.classList.remove('active');
    this.scopedState = false;
    this.pendingDash = false;
    this.pendingJump = false;
    this.pendingReload = false;
    this.pendingInteract = false;
    this.pendingSwap = false;
    this.syncContextButtons();
  }

  destroy(): void {
    for (const off of this.cleanups) off();
    this.cleanups.length = 0;
    this.root.innerHTML = '';
  }

  private syncContextButtons(): void {
    this.dashBtn.textContent = this.inPlaneState ? 'DROP' : 'DASH';
    this.dashBtn.setAttribute('aria-label', this.inPlaneState ? 'Drop from plane' : 'Dash');
    this.scopeBtn.disabled = !this.hasSniperState;
    this.scopeBtn.classList.toggle('is-hidden', !this.hasSniperState);
    this.scopeBtn.classList.toggle('active', this.scopedState && this.hasSniperState);
    this.scopeBtn.setAttribute('aria-pressed', String(this.scopedState && this.hasSniperState));
  }

  private bindStick(
    zone: HTMLElement,
    base: HTMLElement,
    knob: HTMLElement,
    stick: ActiveStick,
    onUpdate: (vec: StickOutput) => void,
  ): void {
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' || stick.pointerId !== null) return;
      e.preventDefault();
      this.onTouchActivity?.();
      stick.pointerId = e.pointerId;
      stick.originX = e.clientX;
      stick.originY = e.clientY;
      stick.vec = { x: 0, y: 0, magnitude: 0, angle: 0 };
      base.style.left = `${e.clientX}px`;
      base.style.top = `${e.clientY}px`;
      base.classList.add('active');
      knob.style.transform = 'translate(-50%, -50%)';
      zone.setPointerCapture?.(e.pointerId);
      onUpdate(stick.vec);
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== stick.pointerId) return;
      e.preventDefault();
      const dx = e.clientX - stick.originX;
      const dy = e.clientY - stick.originY;
      const maxRadius = STICK_MAX_RADIUS * stick.scale;
      stick.vec = computeStickVector(dx, dy, maxRadius, STICK_DEADZONE_PX);
      const offsetX = stick.vec.x * STICK_MAX_RADIUS;
      const offsetY = stick.vec.y * STICK_MAX_RADIUS;
      knob.style.transform = `translate(calc(-50% + ${offsetX.toFixed(1)}px), calc(-50% + ${offsetY.toFixed(1)}px))`;
      onUpdate(stick.vec);
    };

    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== stick.pointerId) return;
      e.preventDefault();
      stick.pointerId = null;
      stick.vec = { x: 0, y: 0, magnitude: 0, angle: 0 };
      this.resetStickVisual(base, knob);
      onUpdate(stick.vec);
    };

    this.listen(zone, 'pointerdown', onDown);
    this.listen(zone, 'pointermove', onMove);
    this.listen(zone, 'pointerup', onUp);
    this.listen(zone, 'pointercancel', onUp);
  }

  private resetStickVisual(base: HTMLElement, knob: HTMLElement): void {
    base.classList.remove('active', 'firing');
    base.style.left = '';
    base.style.top = '';
    knob.style.transform = 'translate(-50%, -50%)';
  }

  private bindHoldButton(btn: HTMLButtonElement): void {
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' || this.firePointerId !== null) return;
      e.preventDefault();
      this.onTouchActivity?.();
      this.firePointerId = e.pointerId;
      btn.classList.add('active');
      btn.setPointerCapture?.(e.pointerId);
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== this.firePointerId) return;
      e.preventDefault();
      this.firePointerId = null;
      btn.classList.remove('active');
    };
    this.listen(btn, 'pointerdown', onDown);
    this.listen(btn, 'pointerup', onUp);
    this.listen(btn, 'pointercancel', onUp);
  }

  private bindTapButton(btn: HTMLButtonElement, onTap: () => void): void {
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      e.preventDefault();
      this.onTouchActivity?.();
      btn.classList.add('active');
      onTap();
    };
    const onUp = () => {
      btn.classList.remove('active');
    };
    this.listen(btn, 'pointerdown', onDown);
    this.listen(btn, 'pointerup', onUp);
    this.listen(btn, 'pointercancel', onUp);
  }

  private listen<K extends keyof HTMLElementEventMap>(
    el: HTMLElement,
    type: K,
    handler: (ev: HTMLElementEventMap[K]) => void,
  ): void {
    const wrapped = handler as EventListener;
    el.addEventListener(type, wrapped, { passive: false });
    this.cleanups.push(() => el.removeEventListener(type, wrapped));
  }
}
