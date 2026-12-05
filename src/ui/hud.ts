import { getVisionTiles, PICKUP_RADIUS, VEST_SPECS, WEAPON_SPECS, type VestLevel } from '../sim/constants';
import type { SimEvent } from '../sim/types';
import type { SnapshotPlayer, WorldSnapshot } from '../net/transport';
import { drawKillFeedIcon, drawSlotIcon } from '../render/itemIcons';
import { renderHowToPlayMarkup } from './howToPlay';
import type { HudLayoutConfig } from './storage';

interface KillFeedEntry {
  killer: string;
  victim: string;
  weaponId: string;
  expiresAt: number;
}

const SLOT_CANVAS_PX = 72;
const KF_ICON_W = 22;
const KF_ICON_H = 12;

const DRAIN_HOLD_SEC = 0.35;

/** HP "damage taken" trailer: holds briefly after a drop, then drains toward the value; snaps up on heal. */
export class DrainBar {
  private current = 0;
  private trail = 0;
  private hold = 0;

  constructor(private readonly rate = 60) {}

  set(value: number): void {
    if (value < this.current) this.hold = DRAIN_HOLD_SEC;
    this.current = value;
    if (this.trail < value) this.trail = value;
  }

  update(dt: number): void {
    if (this.hold > 0) {
      const used = Math.min(this.hold, dt);
      this.hold -= used;
      dt -= used;
      if (dt <= 0) return;
    }
    this.trail = Math.max(this.current, this.trail - this.rate * dt);
  }

  get trailing(): number {
    return this.trail;
  }

  get value(): number {
    return this.current;
  }
}

export interface HudCallbacks {
  onSelectSlot: (slot: number) => void;
  onSpectatePrev: () => void;
  onSpectateNext: () => void;
  onReturnToLobby: () => void;
  onPlayAgain: () => void;
  onInteract?: () => void;
  onOpenHudCustomizer?: () => void;
  canPlayAgain: boolean;
}

export class HudUI {
  private readonly root: HTMLElement;
  private readonly callbacks: HudCallbacks;
  private killFeed: KillFeedEntry[] = [];
  private killFeedSig = '';
  private readonly hpDrain = new DrainBar();
  private lastUpdateMs = 0;
  private summaryShown = false;
  private deathShown = false;
  private localElimination: { killerName: string; weaponId: string; placement: number } | null = null;

  constructor(root: HTMLElement, callbacks: HudCallbacks) {
    this.root = root;
    this.callbacks = callbacks;
    this.buildDom();
  }

  reset(): void {
    this.killFeed = [];
    this.killFeedSig = '';
    this.hpDrain.set(100);
    this.hpDrain.update(10);
    this.summaryShown = false;
    this.deathShown = false;
    this.localElimination = null;
    this.root.querySelector('#summary-modal')?.classList.add('hidden');
    this.root.querySelector('#help-modal')?.classList.add('hidden');
  }

  toggleHelp(): void {
    this.root.querySelector('#help-modal')?.classList.toggle('hidden');
  }

  closeHelp(): void {
    this.root.querySelector('#help-modal')?.classList.add('hidden');
  }

  show(): void {
    this.root.classList.remove('hidden');
  }

  applyLayout(layout: HudLayoutConfig): void {
    const bottom = this.root.querySelector<HTMLElement>('.hud-bottom');
    if (bottom) {
      bottom.style.transform = `translateX(-50%) scale(${layout.hudScale})`;
      bottom.style.transformOrigin = 'bottom center';
      bottom.style.opacity = String(layout.hudOpacity);
    }
    const topCenter = this.root.querySelector<HTMLElement>('.hud-top-center');
    const topRight = this.root.querySelector<HTMLElement>('.hud-top-right');
    if (topCenter) topCenter.style.opacity = String(layout.hudOpacity);
    if (topRight) topRight.style.opacity = String(layout.hudOpacity);
    this.root.querySelector('#hud-killfeed')?.classList.toggle('hidden', !layout.showKillFeed);
  }

  hide(): void {
    this.root.classList.add('hidden');
  }

  ingestEvents(events: SimEvent[], localId?: string): void {
    const now = performance.now();
    for (const ev of events) {
      if (ev.type === 'ELIMINATED') {
        this.killFeed.unshift({
          killer: ev.killerName,
          victim: ev.victimName,
          weaponId: ev.weaponId,
          expiresAt: now + 5500,
        });
        if (this.killFeed.length > 4) this.killFeed.pop();
        if (localId && ev.victimId === localId) {
          this.localElimination = {
            killerName: ev.killerName,
            weaponId: ev.weaponId,
            placement: ev.placement,
          };
        }
      }
    }
  }

  update(
    snap: WorldSnapshot,
    localPlayer: SnapshotPlayer | undefined,
    spectateTarget: SnapshotPlayer | undefined,
    disconnectReason: string | null,
    isTouch = false,
  ): void {
    const now = performance.now();
    this.killFeed = this.killFeed.filter((k) => k.expiresAt > now);

    // Storm telemetry pill
    const stormEl = this.root.querySelector('#hud-storm')!;
    const phaseLabel =
      snap.storm.subState === 'CLOSED'
        ? 'FINAL ZONE CLOSED'
        : `ZONE ${snap.storm.phase} | ${snap.storm.subState === 'WAIT' ? 'WAIT' : 'SHRINK'} ${Math.ceil(snap.storm.timer)}s`;
    stormEl.textContent = phaseLabel;
    stormEl.classList.toggle('danger', snap.storm.subState === 'SHRINK' || snap.storm.subState === 'CLOSED');

    this.root.querySelector('#hud-alive')!.textContent = `ALIVE ${snap.aliveCount}`;
    this.root.querySelector('#hud-kills')!.textContent = `KILLS ${localPlayer?.kills ?? 0}`;

    // Kill feed
    const kfEl = this.root.querySelector('#hud-killfeed')!;
    const kfSig = this.killFeed.map((k) => `${k.expiresAt}`).join('|');
    if (kfSig !== this.killFeedSig) {
      this.killFeedSig = kfSig;
      kfEl.innerHTML = this.killFeed
        .map(
          (k) =>
            `<div class="kf-item"><span>${escapeHtml(k.killer)}</span><canvas class="kf-icon" width="${KF_ICON_W * 2}" height="${KF_ICON_H * 2}"></canvas><span>${escapeHtml(k.victim)}</span></div>`,
        )
        .join('');
      kfEl.querySelectorAll<HTMLCanvasElement>('canvas.kf-icon').forEach((c, idx) => {
        const g = c.getContext('2d');
        if (!g) return;
        g.scale(2, 2);
        drawKillFeedIcon(g, this.killFeed[idx].weaponId);
      });
    }

    // Smart contextual action prompt
    const promptEl = this.root.querySelector('#hud-prompt')!;
    const contextualPrompt = resolveContextualPrompt(localPlayer, snap, isTouch);
    if (contextualPrompt) {
      promptEl.textContent = contextualPrompt.text;
      promptEl.classList.toggle('urgent', contextualPrompt.urgent);
      promptEl.classList.remove('hidden');
    } else {
      promptEl.classList.add('hidden');
    }

    // Active HUD subject (local player if alive, else spectate target)
    const subject = localPlayer?.alive ? localPlayer : spectateTarget;
    const hpPct = subject ? Math.max(0, Math.min(100, subject.hp)) : 0;
    const vestLvl = (subject?.armorLevel ?? 0) as VestLevel;
    const vestMax = vestLvl > 0 ? VEST_SPECS[vestLvl].maxArmor : 100;
    const armorPct = subject && vestLvl > 0 ? Math.max(0, Math.min(100, (subject.armor / vestMax) * 100)) : 0;
    const boostPct = subject ? Math.max(0, Math.min(100, subject.boost)) : 0;

    (this.root.querySelector('#hp-fill') as HTMLElement).style.width = `${hpPct}%`;
    const dtSec = this.lastUpdateMs > 0 ? Math.min(0.25, (now - this.lastUpdateMs) / 1000) : 0;
    this.lastUpdateMs = now;
    this.hpDrain.set(hpPct);
    this.hpDrain.update(dtSec);
    (this.root.querySelector('#hp-drain') as HTMLElement).style.width = `${this.hpDrain.trailing}%`;
    const armorFillEl = this.root.querySelector('#armor-fill') as HTMLElement;
    armorFillEl.style.width = `${armorPct}%`;
    armorFillEl.style.background = vestLvl > 0 ? VEST_SPECS[vestLvl].color : '#0284c7';
    (this.root.querySelector('#boost-fill') as HTMLElement).style.width = `${boostPct}%`;

    this.root.querySelector('#hp-text')!.textContent = `${Math.round(hpPct)} HP`;
    this.root.querySelector('#armor-text')!.textContent =
      vestLvl > 0 ? `LV.${vestLvl} ${Math.round(subject!.armor)}/${vestMax}` : 'NO VEST';
    this.root.querySelector('#boost-text')!.textContent =
      boostPct > 0 && hpPct < 100 ? `BOOST ${Math.round(boostPct)} +HP` : `BOOST ${Math.round(boostPct)}`;

    const dashReady = (subject?.dashCooldown ?? 0) <= 0;
    this.root.querySelector('#dash-pill')!.textContent = dashReady
      ? (isTouch ? 'DASH READY' : 'DASH READY [SPACE]')
      : `DASH ${subject!.dashCooldown.toFixed(1)}s`;
    this.root.querySelector('#dash-pill')!.classList.toggle('ready', dashReady);

    const sightTiles = subject ? getVisionTiles(subject.inventory) : 3;
    this.root.querySelector('#sight-pill')!.textContent = `SIGHT ${sightTiles}T`;

    // 8-slot slanted gear dock
    if (subject) {
      const inv = subject.inventory;
      for (let i = 0; i < 8; i++) {
        const slotEl = this.root.querySelector(`#slot-${i}`) as HTMLElement;
        slotEl.classList.toggle('active', inv.activeSlot === i);
        const iconEl = slotEl.querySelector('.slot-icon')!;
        const titleEl = slotEl.querySelector('.slot-name')!;
        const metaEl = slotEl.querySelector('.slot-meta')!;

        let iconKey = 'empty';
        if (i === 0 || i === 1) {
          const g = inv.guns[i];
          if (g) {
            const spec = WEAPON_SPECS[g.id];
            const reserve = spec.ammoType ? inv.ammo[spec.ammoType] : 0;
            iconKey = g.id;
            titleEl.textContent = spec.label;
            metaEl.textContent = `${g.ammoInMag}/${reserve}`;
          } else {
            titleEl.textContent = 'Empty';
            metaEl.textContent = '--';
          }
        } else if (i === 2) {
          iconKey = 'fists';
          titleEl.textContent = 'Fists';
          metaEl.textContent = 'MELEE';
        } else if (i === 3) {
          iconKey = inv.throwableType;
          titleEl.textContent = inv.throwableType === 'smoke' ? 'Smoke' : 'Frag';
          metaEl.textContent = `x${inv.throwableCount}`;
        } else if (i === 4) {
          iconKey = 'bandage';
          titleEl.textContent = 'Bandage';
          metaEl.textContent = `x${inv.bandages}`;
        } else if (i === 5) {
          iconKey = 'medkit';
          titleEl.textContent = 'Medkit';
          metaEl.textContent = `x${inv.medkits}`;
        } else if (i === 6) {
          iconKey = 'energy';
          titleEl.textContent = 'Energy';
          metaEl.textContent = `x${inv.energyDrinks}`;
        } else {
          iconKey = 'painkiller';
          titleEl.textContent = 'Pills';
          metaEl.textContent = `x${inv.painkillers}`;
        }

        const iconSig = `${iconKey}:${metaEl.textContent ?? ''}`;
        if (slotEl.dataset.iconKey !== iconSig) {
          slotEl.dataset.iconKey = iconSig;
          let canvas = iconEl.querySelector('canvas');
          if (!canvas) {
            canvas = document.createElement('canvas');
            canvas.width = SLOT_CANVAS_PX;
            canvas.height = SLOT_CANVAS_PX;
            iconEl.replaceChildren(canvas);
          }
          const g = canvas.getContext('2d');
          if (g) {
            g.setTransform(SLOT_CANVAS_PX / 36, 0, 0, SLOT_CANVAS_PX / 36, 0, 0);
            g.clearRect(0, 0, 36, 36);
            if (iconKey !== 'empty') drawSlotIcon(g, i, inv);
          }
        }
      }
    }

    // Spectator bar & immediate elimination message
    const specBar = this.root.querySelector('#spectate-bar')!;
    if (localPlayer && !localPlayer.alive && snap.phase !== 'MATCH_OVER' && !disconnectReason) {
      const place = localPlayer.placement || this.localElimination?.placement || snap.aliveCount + 1;
      specBar.classList.remove('hidden');
      this.root.querySelector('#spec-name')!.textContent = `#${place} ELIMINATED | Spectating: ${spectateTarget?.name ?? '--'}`;
      if (!this.deathShown) {
        this.deathShown = true;
        this.showDeathOverlay(snap, localPlayer);
      }
    } else {
      specBar.classList.add('hidden');
    }

    // End-of-match or disconnect summary modal
    if ((snap.phase === 'MATCH_OVER' || disconnectReason) && !this.summaryShown) {
      this.summaryShown = true;
      this.showSummary(snap, localPlayer, disconnectReason);
    }
  }

  private showDeathOverlay(snap: WorldSnapshot, localPlayer: SnapshotPlayer): void {
    const modal = this.root.querySelector('#summary-modal')!;
    modal.classList.remove('hidden');

    const titleEl = this.root.querySelector('#sum-title')!;
    titleEl.textContent = 'YOU WERE ELIMINATED';
    titleEl.classList.add('is-eliminated');

    const placement = localPlayer.placement || this.localElimination?.placement || snap.aliveCount + 1;
    const killer = this.localElimination?.killerName;
    const weapon = this.localElimination ? formatEliminationWeapon(this.localElimination.weaponId) : '';
    const causeText = killer
      ? killer === 'The Storm'
        ? 'Eliminated by The Storm'
        : weapon
          ? `Eliminated by ${killer} (${weapon})`
          : `Eliminated by ${killer}`
      : 'Eliminated from the arena';

    this.root.querySelector('#sum-sub')!.textContent =
      `#${placement} OF ${snap.players.length} | ${causeText} | Kills: ${localPlayer.kills} | Damage: ${localPlayer.damageDealt} | Time: ${Math.round(snap.elapsed)}s`;

    const againBtn = this.root.querySelector('#btn-play-again') as HTMLButtonElement;
    againBtn.classList.toggle('hidden', !this.callbacks.canPlayAgain);
    this.root.querySelector('#btn-spectate')?.classList.remove('hidden');
  }

  private showSummary(
    snap: WorldSnapshot,
    localPlayer: SnapshotPlayer | undefined,
    disconnectReason: string | null,
  ): void {
    const modal = this.root.querySelector('#summary-modal')!;
    modal.classList.remove('hidden');

    const placement = localPlayer ? (localPlayer.alive ? 1 : localPlayer.placement) : snap.aliveCount;
    const isWin = !disconnectReason && placement === 1;

    const titleEl = this.root.querySelector('#sum-title')!;
    titleEl.textContent = disconnectReason
      ? 'CONNECTION LOST'
      : isWin
        ? '#1 VICTORY ROYALE'
        : `ELIMINATED (#${placement} OF ${snap.players.length})`;
    titleEl.classList.toggle('is-eliminated', !isWin);

    this.root.querySelector('#sum-sub')!.textContent =
      disconnectReason ??
      `Eliminations: ${localPlayer?.kills ?? 0} | Damage Dealt: ${localPlayer?.damageDealt ?? 0} | Survival Time: ${Math.round(snap.elapsed)}s`;

    const againBtn = this.root.querySelector('#btn-play-again') as HTMLButtonElement;
    againBtn.classList.toggle('hidden', !this.callbacks.canPlayAgain || Boolean(disconnectReason));
    this.root.querySelector('#btn-spectate')?.classList.add('hidden');
  }

  private buildDom(): void {
    this.root.innerHTML = `
      <div class="hud-top-center">
        <div id="hud-storm" class="hud-pill hud-storm-pill">ZONE 1</div>
      </div>
      <div class="hud-top-right">
        <div class="hud-row">
          <div id="hud-alive" class="hud-pill hud-score">ALIVE 25</div>
          <div id="hud-kills" class="hud-pill hud-score">KILLS 0</div>
          <button type="button" id="btn-hud-fs" class="hud-pill hud-help-btn" title="Fullscreen" aria-label="Toggle fullscreen">FS</button>
          <button type="button" id="btn-hud-help" class="hud-pill hud-help-btn" title="Field Guide">GUIDE<span class="kbd-hint"> [H]</span></button>
        </div>
        <div id="hud-killfeed" class="killfeed"></div>
      </div>
      <div id="hud-prompt" class="hud-prompt hidden" role="status"></div>
      <div id="spectate-bar" class="spectate-bar hidden">
        <button type="button" id="btn-spec-prev" class="btn-utility" aria-label="Previous player">&lt;</button>
        <span id="spec-name">Spectating</span>
        <button type="button" id="btn-spec-next" class="btn-utility" aria-label="Next player">&gt;</button>
        <button type="button" id="btn-spec-lobby" class="btn-utility">Leave</button>
      </div>
      <div class="hud-bottom">
        <div class="vitals-panel">
          <div class="vitals-row">
            <div class="bar-wrap"><div id="hp-drain" class="bar-fill hp-drain"></div><div id="hp-fill" class="bar-fill hp"></div><span id="hp-text">100 HP</span></div>
            <div class="bar-wrap"><div id="armor-fill" class="bar-fill armor"></div><span id="armor-text">NO VEST</span></div>
            <div class="bar-wrap boost-wrap"><div id="boost-fill" class="bar-fill boost"></div><span id="boost-text">BOOST 0</span></div>
            <div id="dash-pill" class="hud-pill ready">DASH READY</div>
            <div id="sight-pill" class="hud-pill">SIGHT 3T</div>
          </div>
        </div>
        <div class="hotbar" role="toolbar" aria-label="Weapon and gear slots">
          ${[0, 1, 2, 3, 4, 5, 6, 7]
            .map(
              (i) => `
            <button type="button" id="slot-${i}" class="hotbar-slot" data-slot="${i}">
              <span class="slot-key">${i + 1}</span>
              <span class="slot-icon" aria-hidden="true"></span>
              <span class="slot-name">--</span>
              <span class="slot-meta">--</span>
            </button>`,
            )
            .join('')}
        </div>
      </div>
      <div id="help-modal" class="summary-modal hidden" role="dialog" aria-modal="true" aria-labelledby="hud-guide-title">
        <div class="help-card">
          <div class="help-card-header">
            <h2 id="hud-guide-title">FIELD GUIDE &amp; CONTROLS</h2>
            <div class="help-header-actions">
              <button type="button" id="btn-hud-custom-match" class="btn-utility">HUD LAYOUT</button>
              <button type="button" id="btn-close-help" class="btn-utility">Close<span class="kbd-hint"> [H / Esc]</span></button>
            </div>
          </div>
          ${renderHowToPlayMarkup()}
        </div>
      </div>
      <div id="summary-modal" class="summary-modal hidden" role="dialog" aria-modal="true" aria-labelledby="sum-title">
        <div class="summary-card">
          <h2 id="sum-title">#1 VICTORY ROYALE</h2>
          <p id="sum-sub"></p>
          <div class="summary-actions">
            <button type="button" id="btn-play-again" class="btn-cta-volt"><span>PLAY AGAIN</span></button>
            <button type="button" id="btn-spectate" class="btn-utility hidden">SPECTATE MATCH</button>
            <button type="button" id="btn-sum-lobby" class="btn-utility">RETURN TO LOBBY</button>
          </div>
        </div>
      </div>
      <div id="rotate-overlay" class="rotate-overlay" role="status" aria-live="polite">
        <div class="rotate-card">
          <h2>ROTATE TO LANDSCAPE</h2>
          <p>VECTOR ROYALE plays best in horizontal widescreen orientation.</p>
          <button type="button" id="btn-dismiss-rotate" class="btn-utility">PLAY ANYWAY</button>
        </div>
      </div>
    `;

    this.root.querySelectorAll<HTMLButtonElement>('.hotbar-slot').forEach((btn) => {
      const slot = Number(btn.dataset.slot);
      btn.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        e.preventDefault();
        this.callbacks.onSelectSlot(slot);
      });
      btn.addEventListener('click', (e) => {
        if (e.detail === 0) this.callbacks.onSelectSlot(slot);
      });
    });
    this.root.querySelector('#btn-spectate')?.addEventListener('click', () => {
      this.root.querySelector('#summary-modal')?.classList.add('hidden');
    });
    this.root.querySelector('#hud-prompt')?.addEventListener('click', () => this.callbacks.onInteract?.());
    this.root.querySelector('#btn-hud-fs')?.addEventListener('click', () => {
      void toggleFullscreenLandscape();
    });
    this.root.querySelector('#btn-dismiss-rotate')?.addEventListener('click', () => {
      this.root.querySelector('#rotate-overlay')?.classList.add('dismissed');
    });
    this.root.querySelector('#btn-spec-prev')?.addEventListener('click', () => this.callbacks.onSpectatePrev());
    this.root.querySelector('#btn-spec-next')?.addEventListener('click', () => this.callbacks.onSpectateNext());
    this.root.querySelector('#btn-spec-lobby')?.addEventListener('click', () => this.callbacks.onReturnToLobby());
    this.root.querySelector('#btn-sum-lobby')?.addEventListener('click', () => this.callbacks.onReturnToLobby());
    this.root.querySelector('#btn-play-again')?.addEventListener('click', () => this.callbacks.onPlayAgain());
    this.root.querySelector('#btn-hud-help')?.addEventListener('click', () => this.toggleHelp());
    this.root.querySelector('#btn-hud-custom-match')?.addEventListener('click', () => {
      this.closeHelp();
      this.callbacks.onOpenHudCustomizer?.();
    });
    this.root.querySelector('#btn-close-help')?.addEventListener('click', () => this.closeHelp());
  }
}

async function toggleFullscreenLandscape(): Promise<void> {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    await document.documentElement.requestFullscreen?.();
    const orientation = screen.orientation as { lock?: (mode: string) => Promise<void> } | undefined;
    await orientation?.lock?.('landscape');
  } catch {
    // Fullscreen or orientation lock is unsupported or blocked by browser policy
  }
}

function resolveContextualPrompt(
  player: SnapshotPlayer | undefined,
  snap: WorldSnapshot,
  isTouch: boolean,
): { text: string; urgent: boolean } | null {
  if (!player || !player.alive) return null;
  if (player.inPlane) {
    return {
      text: isTouch ? 'TAP [DROP] TO PARACHUTE INTO ARENA' : 'PRESS [SPACE] TO DROP INTO ARENA',
      urgent: false,
    };
  }
  if (player.isParachuting) {
    return {
      text: isTouch ? 'PARACHUTING: STEER WITH LEFT STICK' : 'PARACHUTING: STEER LANDING WITH [WASD]',
      urgent: false,
    };
  }
  if (player.inWater) return { text: 'IN WATER: WEAPONS LOCKED (USE BRIDGES TO FIGHT)', urgent: true };

  const nearGun = findSwapPromptGun(player, snap);
  if (nearGun) {
    return {
      text: isTouch ? `TAP HERE TO SWAP FOR ${nearGun.toUpperCase()}` : `[E] SWAP FOR ${nearGun.toUpperCase()}`,
      urgent: false,
    };
  }

  const slot = player.inventory.activeSlot;
  if ((slot === 0 || slot === 1) && player.reloadTimer <= 0) {
    const gun = player.inventory.guns[slot];
    if (gun && gun.ammoInMag === 0) {
      const ammoType = WEAPON_SPECS[gun.id].ammoType;
      if (ammoType && player.inventory.ammo[ammoType] > 0) {
        return {
          text: isTouch ? 'MAG EMPTY: TAP [RLD] TO RELOAD' : 'MAG EMPTY: PRESS [R] TO RELOAD',
          urgent: true,
        };
      }
    }
  }

  if (player.hp < 50 && player.healTimer <= 0) {
    if (player.inventory.medkits > 0) {
      return {
        text: isTouch ? 'LOW HP: TAP MEDKIT SLOT TO HEAL' : 'LOW HP: PRESS [6] FOR MEDKIT',
        urgent: true,
      };
    }
    if (player.inventory.bandages > 0) {
      return {
        text: isTouch ? 'LOW HP: TAP BANDAGE SLOT TO HEAL' : 'LOW HP: PRESS [5] FOR BANDAGE',
        urgent: true,
      };
    }
  }

  return null;
}

function findSwapPromptGun(player: SnapshotPlayer, snap: WorldSnapshot): string | null {
  if (!player.inventory.guns[0] || !player.inventory.guns[1]) return null;
  for (const drop of snap.lootDrops) {
    if (drop.kind !== 'gun' || !drop.gunId) continue;
    if (Math.hypot(drop.x - player.x, drop.y - player.y) <= PICKUP_RADIUS) {
      return WEAPON_SPECS[drop.gunId].label;
    }
  }
  return null;
}


function formatEliminationWeapon(weaponId: string): string {
  if (weaponId === 'storm') return 'Storm';
  if (weaponId === 'frag') return 'Frag Grenade';
  if (weaponId === 'barrel') return 'Explosive Barrel';
  if (weaponId === 'fists') return 'Fists';
  const spec = (WEAPON_SPECS as Record<string, { label: string }>)[weaponId];
  return spec?.label ?? weaponId.toUpperCase();
}

function escapeHtml(str: string): string {
  return str.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      default: return '&#39;';
    }
  });
}
