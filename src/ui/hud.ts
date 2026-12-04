import { getVisionTiles, PICKUP_RADIUS, VEST_SPECS, WEAPON_SPECS, type VestLevel } from '../sim/constants';
import type { SimEvent } from '../sim/types';
import type { SnapshotPlayer, WorldSnapshot } from '../net/transport';
import { renderHowToPlayMarkup } from './howToPlay';

interface KillFeedEntry {
  text: string;
  expiresAt: number;
}

export interface HudCallbacks {
  onSelectSlot: (slot: number) => void;
  onSpectatePrev: () => void;
  onSpectateNext: () => void;
  onReturnToLobby: () => void;
  onPlayAgain: () => void;
  canPlayAgain: boolean;
}

export class HudUI {
  private readonly root: HTMLElement;
  private readonly callbacks: HudCallbacks;
  private killFeed: KillFeedEntry[] = [];
  private summaryShown = false;

  constructor(root: HTMLElement, callbacks: HudCallbacks) {
    this.root = root;
    this.callbacks = callbacks;
    this.buildDom();
  }

  reset(): void {
    this.killFeed = [];
    this.summaryShown = false;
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

  hide(): void {
    this.root.classList.add('hidden');
  }

  ingestEvents(events: SimEvent[]): void {
    const now = performance.now();
    for (const ev of events) {
      if (ev.type === 'ELIMINATED') {
        this.killFeed.unshift({
          text: `${ev.killerName} x ${ev.victimName}`,
          expiresAt: now + 5500,
        });
        if (this.killFeed.length > 4) this.killFeed.pop();
      }
    }
  }

  update(
    snap: WorldSnapshot,
    localPlayer: SnapshotPlayer | undefined,
    spectateTarget: SnapshotPlayer | undefined,
    disconnectReason: string | null,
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
    kfEl.innerHTML = this.killFeed.map((k) => `<div class="kf-item">${escapeHtml(k.text)}</div>`).join('');

    // Smart contextual action prompt
    const promptEl = this.root.querySelector('#hud-prompt')!;
    const contextualPrompt = resolveContextualPrompt(localPlayer, snap);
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
      ? 'DASH READY [SPACE]'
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

        if (slotEl.dataset.iconKey !== iconKey) {
          slotEl.dataset.iconKey = iconKey;
          iconEl.innerHTML = getSlotSvgIcon(iconKey);
        }
      }
    }

    // Spectator bar
    const specBar = this.root.querySelector('#spectate-bar')!;
    if (localPlayer && !localPlayer.alive && snap.phase !== 'MATCH_OVER' && !disconnectReason) {
      specBar.classList.remove('hidden');
      this.root.querySelector('#spec-name')!.textContent = `Spectating: ${spectateTarget?.name ?? '--'}`;
    } else {
      specBar.classList.add('hidden');
    }

    // End-of-match or disconnect summary modal
    if ((snap.phase === 'MATCH_OVER' || disconnectReason || (localPlayer && !localPlayer.alive && snap.aliveCount <= 1)) && !this.summaryShown) {
      if (snap.phase === 'MATCH_OVER' || disconnectReason) {
        this.summaryShown = true;
        this.showSummary(snap, localPlayer, disconnectReason);
      }
    }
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

    this.root.querySelector('#sum-title')!.textContent = disconnectReason
      ? 'CONNECTION LOST'
      : isWin
        ? '#1 VICTORY ROYALE'
        : `ELIMINATED (#${placement} OF ${snap.players.length})`;
    this.root.querySelector('#sum-sub')!.textContent =
      disconnectReason ??
      `Eliminations: ${localPlayer?.kills ?? 0} | Damage Dealt: ${localPlayer?.damageDealt ?? 0} | Survival Time: ${Math.round(snap.elapsed)}s`;

    const againBtn = this.root.querySelector('#btn-play-again') as HTMLButtonElement;
    againBtn.classList.toggle('hidden', !this.callbacks.canPlayAgain || Boolean(disconnectReason));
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
          <button type="button" id="btn-hud-help" class="hud-pill hud-help-btn" title="Field Guide (H)">GUIDE [H]</button>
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
            <div class="bar-wrap"><div id="hp-fill" class="bar-fill hp"></div><span id="hp-text">100 HP</span></div>
            <div class="bar-wrap"><div id="armor-fill" class="bar-fill armor"></div><span id="armor-text">NO VEST</span></div>
            <div class="bar-wrap boost-wrap"><div id="boost-fill" class="bar-fill boost"></div><span id="boost-text">BOOST 0</span></div>
            <div id="dash-pill" class="hud-pill ready">DASH READY [SPACE]</div>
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
            <button type="button" id="btn-close-help" class="btn-utility">Close [H / Esc]</button>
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
            <button type="button" id="btn-sum-lobby" class="btn-utility">RETURN TO LOBBY</button>
          </div>
        </div>
      </div>
    `;

    this.root.querySelectorAll<HTMLButtonElement>('.hotbar-slot').forEach((btn) => {
      btn.addEventListener('click', () => this.callbacks.onSelectSlot(Number(btn.dataset.slot)));
    });
    this.root.querySelector('#btn-spec-prev')?.addEventListener('click', () => this.callbacks.onSpectatePrev());
    this.root.querySelector('#btn-spec-next')?.addEventListener('click', () => this.callbacks.onSpectateNext());
    this.root.querySelector('#btn-spec-lobby')?.addEventListener('click', () => this.callbacks.onReturnToLobby());
    this.root.querySelector('#btn-sum-lobby')?.addEventListener('click', () => this.callbacks.onReturnToLobby());
    this.root.querySelector('#btn-play-again')?.addEventListener('click', () => this.callbacks.onPlayAgain());
    this.root.querySelector('#btn-hud-help')?.addEventListener('click', () => this.toggleHelp());
    this.root.querySelector('#btn-close-help')?.addEventListener('click', () => this.closeHelp());
  }
}

function resolveContextualPrompt(
  player: SnapshotPlayer | undefined,
  snap: WorldSnapshot,
): { text: string; urgent: boolean } | null {
  if (!player || !player.alive) return null;
  if (player.inPlane) return { text: 'PRESS [SPACE] TO DROP INTO ARENA', urgent: false };
  if (player.isParachuting) return { text: 'PARACHUTING: STEER LANDING WITH [WASD]', urgent: false };
  if (player.inWater) return { text: 'IN WATER: WEAPONS LOCKED (USE BRIDGES TO FIGHT)', urgent: true };

  const nearGun = findSwapPromptGun(player, snap);
  if (nearGun) return { text: `[E] SWAP FOR ${nearGun.toUpperCase()}`, urgent: false };

  const slot = player.inventory.activeSlot;
  if ((slot === 0 || slot === 1) && player.reloadTimer <= 0) {
    const gun = player.inventory.guns[slot];
    if (gun && gun.ammoInMag === 0) {
      const ammoType = WEAPON_SPECS[gun.id].ammoType;
      if (ammoType && player.inventory.ammo[ammoType] > 0) {
        return { text: 'MAG EMPTY: PRESS [R] TO RELOAD', urgent: true };
      }
    }
  }

  if (player.hp < 50 && player.healTimer <= 0) {
    if (player.inventory.medkits > 0) return { text: 'LOW HP: PRESS [6] FOR MEDKIT', urgent: true };
    if (player.inventory.bandages > 0) return { text: 'LOW HP: PRESS [5] FOR BANDAGE', urgent: true };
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

function getSlotSvgIcon(key: string): string {
  switch (key) {
    case 'pistol':
      return `<svg viewBox="0 0 28 18"><rect x="5" y="3" width="16" height="5" rx="1" fill="#cbd5e1"/><rect x="5" y="8" width="5" height="7" rx="1" fill="#64748b"/></svg>`;
    case 'smg':
      return `<svg viewBox="0 0 28 18"><rect x="3" y="4" width="17" height="5" rx="1" fill="#94a3b8"/><rect x="20" y="5" width="5" height="3" fill="#cbd5e1"/><rect x="11" y="9" width="3" height="6" fill="#64748b"/><rect x="4" y="9" width="4" height="5" fill="#475569"/></svg>`;
    case 'shotgun':
      return `<svg viewBox="0 0 28 18"><rect x="2" y="7" width="8" height="4" rx="1" fill="#b45309"/><rect x="9" y="5" width="17" height="3.5" fill="#cbd5e1"/><rect x="13" y="8.5" width="7" height="2.5" fill="#92400e"/></svg>`;
    case 'ar':
      return `<svg viewBox="0 0 28 18"><rect x="2" y="6" width="6" height="4" fill="#475569"/><rect x="8" y="5" width="13" height="5" fill="#94a3b8"/><rect x="21" y="6" width="6" height="3" fill="#cbd5e1"/><rect x="13" y="10" width="3.5" height="5" fill="#f59e0b"/></svg>`;
    case 'sniper':
      return `<svg viewBox="0 0 28 18"><rect x="2" y="8" width="6" height="3.5" fill="#475569"/><rect x="8" y="7" width="9" height="3.5" fill="#94a3b8"/><rect x="17" y="7.5" width="10" height="2" fill="#e2e8f0"/><rect x="9" y="3.5" width="8" height="2.5" rx="1" fill="#38bdf8"/></svg>`;
    case 'fists':
      return `<svg viewBox="0 0 28 18"><circle cx="10" cy="9" r="4" fill="#e2e8f0"/><circle cx="18" cy="9" r="4" fill="#e2e8f0"/></svg>`;
    case 'frag':
      return `<svg viewBox="0 0 28 18"><ellipse cx="14" cy="10" rx="5" ry="6" fill="#16a34a"/><rect x="12" y="2" width="4" height="2.5" fill="#94a3b8"/><circle cx="18" cy="4" r="2" fill="none" stroke="#facc15" stroke-width="1.3"/></svg>`;
    case 'smoke':
      return `<svg viewBox="0 0 28 18"><rect x="10" y="3" width="8" height="12" rx="1.5" fill="#94a3b8"/><rect x="10" y="7" width="8" height="3" fill="#38bdf8"/></svg>`;
    case 'bandage':
      return `<svg viewBox="0 0 28 18"><rect x="6" y="5" width="16" height="8" rx="2" fill="#f8fafc"/><rect x="12.5" y="6.5" width="3" height="5" fill="#ef4444"/><rect x="11.5" y="7.5" width="5" height="3" fill="#ef4444"/></svg>`;
    case 'medkit':
      return `<svg viewBox="0 0 28 18"><rect x="7" y="5" width="14" height="10" rx="1.5" fill="#f8fafc"/><rect x="11" y="2.5" width="6" height="2.5" fill="#cbd5e1"/><rect x="12.5" y="7" width="3" height="6" fill="#ef4444"/><rect x="11" y="8.5" width="6" height="3" fill="#ef4444"/></svg>`;
    case 'energy':
      return `<svg viewBox="0 0 28 18"><rect x="10" y="2.5" width="8" height="13" rx="1.5" fill="#0ea5e9"/><rect x="10" y="2.5" width="8" height="2.5" fill="#e2e8f0"/><polygon points="15,6 11.5,10 14,10 13,14 16.5,9.5 14,9.5" fill="#facc15"/></svg>`;
    case 'painkiller':
      return `<svg viewBox="0 0 28 18"><rect x="9" y="5.5" width="10" height="10" rx="1.5" fill="#f97316"/><rect x="10.5" y="2.5" width="7" height="3" fill="#f8fafc"/><rect x="13" y="7.5" width="2" height="6" fill="#fef08a"/><rect x="11" y="9.5" width="6" height="2" fill="#fef08a"/></svg>`;
    default:
      return `<svg viewBox="0 0 28 18"><circle cx="14" cy="9" r="3" fill="#475569"/></svg>`;
  }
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
