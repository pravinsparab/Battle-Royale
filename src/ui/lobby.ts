import { AVATAR_COLORS, FIGHTER_SKINS, MAP_CONFIGS, type FighterSkinId, type MapId, type MapSelectionId } from '../sim/constants';
import { generateWorld } from '../sim/mapGen';
import { getHandPose } from '../render/handPoses';
import { drawHeldItemInHands } from '../render/itemIcons';
import { bakeMapThumbnail } from '../render/minimapRenderer';
import type { LobbyContender } from '../sim/engine';
import { drawFighterBody, renderFighterBadgeSvg } from '../render/playerSkins';
import { renderHowToPlayMarkup } from './howToPlay';
import { saveProfile, type PlayerProfile } from './storage';

type LobbyTab = 'solo' | 'host' | 'join';

export interface LobbyCallbacks {
  onStartSolo: (profile: PlayerProfile) => void;
  onHostRoom: (roomCode: string, profile: PlayerProfile) => void;
  onJoinRoom: (roomCode: string, profile: PlayerProfile) => void;
  onStartP2PMatch: () => void;
  onLeaveRoom: () => void;
  onToggleMute: (muted: boolean) => void;
  onSettingsChange: (profile: PlayerProfile) => void;
  onOpenHudCustomizer?: () => void;
}

export class LobbyUI {
  private readonly root: HTMLElement;
  private readonly callbacks: LobbyCallbacks;
  private profile: PlayerProfile;
  private activeTab: LobbyTab = 'solo';
  private joinCodeDraft = '';
  private joinError = '';
  private guideOpen = false;
  private settingsOpen = false;
  private roomState: { code: string; isHost: boolean; peers: LobbyContender[]; hostId: string } | null = null;

  constructor(root: HTMLElement, profile: PlayerProfile, callbacks: LobbyCallbacks) {
    this.root = root;
    this.profile = profile;
    this.callbacks = callbacks;

    const urlRoom = new URLSearchParams(window.location.search).get('room');
    if (urlRoom) {
      this.activeTab = 'join';
      this.joinCodeDraft = urlRoom.trim().toUpperCase().slice(0, 8);
    }

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && !this.root.classList.contains('hidden')) {
        if (this.guideOpen) {
          this.guideOpen = false;
          this.render();
        } else if (this.settingsOpen) {
          this.settingsOpen = false;
          this.render();
        }
      }
    });

    this.render();
    if (!this.root.classList.contains('hidden')) this.startPreview();
  }

  setProfile(profile: PlayerProfile): void {
    this.profile = profile;
    if (!this.roomState) this.render();
  }

  setRoomPeers(code: string, isHost: boolean, peers: LobbyContender[], hostId: string): void {
    this.roomState = { code, isHost, peers, hostId };
    this.render();
  }

  clearRoom(): void {
    this.roomState = null;
    this.render();
  }

  show(): void {
    this.root.classList.remove('hidden');
    this.startPreview();
  }

  hide(): void {
    this.guideOpen = false;
    this.root.classList.add('hidden');
    this.stopPreview();
  }

  private previewRaf: number | null = null;
  private previewStart = 0;

  private startPreview(): void {
    if (this.previewRaf !== null) return;
    this.previewStart = performance.now();
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const tick = (now: number) => {
      this.drawPreview((now - this.previewStart) / 1000, reduceMotion);
      this.previewRaf = reduceMotion ? null : requestAnimationFrame(tick);
    };
    this.previewRaf = requestAnimationFrame(tick);
  }

  private stopPreview(): void {
    if (this.previewRaf !== null) cancelAnimationFrame(this.previewRaf);
    this.previewRaf = null;
  }

  private drawPreview(t: number, still: boolean): void {
    const canvas = this.root.querySelector<HTMLCanvasElement>('#lobby-preview');
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const size = canvas.width;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.translate(size / 2, size / 2);
    ctx.scale(size / 180, size / 180);
    drawPreviewReticle(ctx, still ? 0 : t);

    const walkPhase = still ? 0 : t * PREVIEW_STRIDE_HZ * Math.PI * 2;
    const aim = -0.55 + (still ? 0 : Math.sin(t * 0.5) * 0.6);
    ctx.save();
    ctx.scale(2.1, 2.1);
    ctx.rotate(aim);
    const speed01 = still ? 0 : PREVIEW_SPEED01;
    const pose = getHandPose('ar', { recoil: 0, reloadProgress: null, throwT: 0, healProgress: null, walkPhase, speed01 });
    drawHeldItemInHands(ctx, 'ar', 'ar', 'frag', this.profile.color, pose);
    drawFighterBody(ctx, this.profile.skin, this.profile.color, 0, true, { timeSec: t, walkPhase, speed01, hitFlash: 0 });
    ctx.restore();
  }

  private render(): void {
    if (this.roomState) {
      this.renderRoomLobby();
      return;
    }

    const swatches = AVATAR_COLORS.map(
      (c) =>
        `<button type="button" class="swatch ${c === this.profile.color ? 'active' : ''}" data-color="${c}" style="background:${c}" aria-label="Select color ${c}" aria-pressed="${c === this.profile.color}"></button>`,
    ).join('');

    const skinButtons = FIGHTER_SKINS.map(
      (s) => `
        <button type="button" class="skin-btn ${s.id === this.profile.skin ? 'active' : ''}" data-skin="${s.id}" aria-label="${s.label} fighter icon" aria-pressed="${s.id === this.profile.skin}" title="${s.label}">
          <svg viewBox="-26 -24 52 48">${renderFighterBadgeSvg(s.id, this.profile.color)}</svg>
          <span>${s.label}</span>
        </button>`,
    ).join('');

    this.root.innerHTML = `
      <main class="esports-shell">
        <header class="esports-topbar">
          <div class="brand-lockup">
            <div class="brand-skew">
              <h1><span class="brand-white">VECTOR</span> <span class="brand-volt">ROYALE</span></h1>
            </div>
            <span class="brand-tag">2D ARENA // 25 CONTENDERS</span>
          </div>
          <div class="topbar-actions">
            <button type="button" id="btn-open-settings" class="btn-utility" aria-haspopup="dialog" aria-expanded="${this.settingsOpen}">SETTINGS</button>
          </div>
        </header>

        <section class="console-frame">
          <div class="console-left">
            <div class="reticle-stage" aria-hidden="true">
              <canvas id="lobby-preview" class="reticle-svg" width="360" height="360"></canvas>
            </div>

            <div class="identity-controls">
              <label class="field-label" for="inp-name">CALLSIGN</label>
              <input id="inp-name" type="text" maxlength="14" value="${escapeHtml(this.profile.nickname)}" placeholder="Enter callsign" />

              <div class="field-label" style="margin-top:12px">FIGHTER ICON</div>
              <div class="skin-row" role="group" aria-label="Fighter icons">${skinButtons}</div>

              <div class="field-label" style="margin-top:12px">FIGHTER COLOR</div>
              <div class="swatch-row" role="group" aria-label="Avatar colors">${swatches}</div>
            </div>
          </div>

          <div class="console-right">
            <div class="mode-tabs" role="tablist" aria-label="Match modes">
              <button type="button" role="tab" aria-selected="${this.activeTab === 'solo'}" class="mode-tab ${this.activeTab === 'solo' ? 'active' : ''}" data-tab="solo">SOLO</button>
              <button type="button" role="tab" aria-selected="${this.activeTab === 'host'}" class="mode-tab ${this.activeTab === 'host' ? 'active' : ''}" data-tab="host">HOST P2P</button>
              <button type="button" role="tab" aria-selected="${this.activeTab === 'join'}" class="mode-tab ${this.activeTab === 'join' ? 'active' : ''}" data-tab="join">JOIN P2P</button>
            </div>

            <div class="mode-body">
              ${this.renderActiveTabPanel()}
            </div>

            <div class="career-strip" aria-label="Career statistics">
              <div class="stat-cell"><span>MATCHES</span><strong>${this.profile.stats.matchesPlayed}</strong></div>
              <div class="stat-cell"><span>WINS</span><strong>${this.profile.stats.wins}</strong></div>
              <div class="stat-cell"><span>ELIMS</span><strong>${this.profile.stats.totalKills}</strong></div>
              <div class="stat-cell"><span>BEST</span><strong>#${this.profile.stats.bestPlacement}</strong></div>
            </div>
          </div>
        </section>

        <footer class="controls-bar">
          <div class="controls-items">
            <span><kbd>WASD</kbd> Move</span>
            <span><kbd>LMB</kbd> Aim &amp; Fire</span>
            <span><kbd>Space</kbd> Drop / Dash</span>
            <span><kbd>R</kbd> Reload</span>
            <span><kbd>E</kbd> Swap</span>
            <span><kbd>1</kbd>-<kbd>8</kbd> Gear</span>
          </div>
          <button type="button" id="btn-footer-guide" class="link-btn">Full Field Guide</button>
        </footer>
      </main>

      ${
        this.settingsOpen
          ? `<div id="lobby-settings-modal" class="summary-modal" role="dialog" aria-modal="true" aria-labelledby="lobby-settings-title">
              <div class="settings-card">
                <div class="help-card-header">
                  <h2 id="lobby-settings-title">SETTINGS</h2>
                  <button type="button" id="btn-close-settings" class="btn-utility">Close<span class="kbd-hint"> [Esc]</span></button>
                </div>
                <div class="settings-list">
                  <div class="settings-row">
                    <div class="settings-meta">
                      <strong>GRAPHICS QUALITY</strong>
                      <span>Shadows, foliage detail, and particle density</span>
                    </div>
                    <select id="sel-quality" class="btn-utility" aria-label="Graphics quality">
                      <option value="low"${this.profile.graphicsQuality === 'low' ? ' selected' : ''}>LOW</option>
                      <option value="medium"${this.profile.graphicsQuality === 'medium' ? ' selected' : ''}>MEDIUM</option>
                      <option value="high"${this.profile.graphicsQuality === 'high' ? ' selected' : ''}>HIGH</option>
                    </select>
                  </div>
                  <div class="settings-row">
                    <div class="settings-meta">
                      <strong>DAMAGE NUMBERS</strong>
                      <span>Floating hit values during combat</span>
                    </div>
                    <button type="button" id="btn-dmgnums" class="btn-utility" aria-pressed="${this.profile.showDamageNumbers}">${this.profile.showDamageNumbers ? 'ON' : 'OFF'}</button>
                  </div>
                  <div class="settings-row">
                    <div class="settings-meta">
                      <strong>TOUCH AIM ASSIST</strong>
                      <span>Soft pull toward visible enemies on touch</span>
                    </div>
                    <button type="button" id="btn-touch-aim" class="btn-utility" aria-pressed="${this.profile.touchAimAssist}">${this.profile.touchAimAssist ? 'ON' : 'OFF'}</button>
                  </div>
                  <div class="settings-row">
                    <div class="settings-meta">
                      <strong>SOUND AUDIO</strong>
                      <span>Synthesized gunfire and match effects</span>
                    </div>
                    <button type="button" id="btn-mute" class="btn-utility" aria-pressed="${!this.profile.muted}">${this.profile.muted ? 'OFF' : 'ON'}</button>
                  </div>
                  <div class="settings-row">
                    <div class="settings-meta">
                      <strong>HUD LAYOUT</strong>
                      <span>Reposition and resize touch sticks and HUD</span>
                    </div>
                    <button type="button" id="btn-hud-custom" class="btn-utility">CUSTOMIZE</button>
                  </div>
                  <div class="settings-row">
                    <div class="settings-meta">
                      <strong>FIELD GUIDE</strong>
                      <span>Controls, weapons, water rules, and tips</span>
                    </div>
                    <button type="button" id="btn-open-guide" class="btn-utility">OPEN</button>
                  </div>
                </div>
              </div>
            </div>`
          : ''
      }
      ${
        this.guideOpen
          ? `<div id="lobby-guide-modal" class="summary-modal" role="dialog" aria-modal="true" aria-labelledby="lobby-guide-title">
              <div class="help-card">
                <div class="help-card-header">
                  <h2 id="lobby-guide-title">FIELD GUIDE &amp; CONTROLS</h2>
                  <button type="button" id="btn-close-lobby-guide" class="btn-utility">Close<span class="kbd-hint"> [Esc]</span></button>
                </div>
                ${renderHowToPlayMarkup()}
              </div>
            </div>`
          : ''
      }
    `;

    this.bindMainEvents();
  }

  private renderActiveTabPanel(): string {
    if (this.activeTab === 'solo') {
      return `
        <div class="tab-panel">
          <p class="mode-desc">Drop into an offline 25-contender arena against 24 tactical AI bots. Cross bridges to fight, or swim unarmed through rivers.</p>
          ${this.renderMapPicker()}
          <button type="button" id="btn-solo" class="btn-cta-volt"><span>PLAY MATCH</span></button>
        </div>
      `;
    }

    if (this.activeTab === 'host') {
      return `
        <div class="tab-panel">
          <p class="mode-desc">Host a serverless WebRTC P2P room and invite friends. AI bots automatically backfill remaining slots to 25.</p>
          ${this.renderMapPicker()}
          <button type="button" id="btn-host" class="btn-cta-volt"><span>CREATE P2P ROOM</span></button>
        </div>
      `;
    }

    return `
      <div class="tab-panel">
        <p class="mode-desc">Enter a friend's 6-character P2P room code to connect directly to their live lobby.</p>
        <label class="field-label" for="inp-room">ROOM CODE</label>
        <input id="inp-room" type="text" maxlength="8" value="${escapeHtml(this.joinCodeDraft)}" placeholder="e.g. BR7K2M" />
        ${this.joinError ? `<p id="join-error" class="field-error" role="alert">${escapeHtml(this.joinError)}</p>` : ''}
        <button type="button" id="btn-join" class="btn-cta-volt" style="margin-top:auto"><span>JOIN ROOM</span></button>
      </div>
    `;
  }

  private bindMainEvents(): void {
    const nameInput = this.root.querySelector('#inp-name') as HTMLInputElement | null;
    nameInput?.addEventListener('input', () => {
      this.profile.nickname = nameInput.value.trim().slice(0, 14) || 'Player';
      saveProfile(this.profile);
    });

    this.root.querySelectorAll<HTMLButtonElement>('.skin-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.profile.skin = (btn.dataset.skin as FighterSkinId) || 'ranger';
        saveProfile(this.profile);
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('.map-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.profile.mapPreference = (btn.dataset.map as MapSelectionId) || 'random';
        saveProfile(this.profile);
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('.swatch').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.profile.color = btn.dataset.color || AVATAR_COLORS[0];
        saveProfile(this.profile);
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('.mode-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = (btn.dataset.tab as LobbyTab) || 'solo';
        this.activeTab = nextTab;
        this.joinError = '';
        this.render();
      });
    });

    this.root.querySelector('#btn-open-settings')?.addEventListener('click', () => {
      this.settingsOpen = true;
      this.render();
    });
    this.root.querySelector('#btn-close-settings')?.addEventListener('click', () => {
      this.settingsOpen = false;
      this.render();
    });
    this.root.querySelector('#lobby-settings-modal')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) {
        this.settingsOpen = false;
        this.render();
      }
    });

    this.root.querySelector('#sel-quality')?.addEventListener('change', (e) => {
      const v = (e.target as HTMLSelectElement).value;
      this.profile.graphicsQuality = v === 'low' || v === 'medium' ? v : 'high';
      saveProfile(this.profile);
      this.callbacks.onSettingsChange(this.profile);
    });
    const dmgBtn = this.root.querySelector<HTMLButtonElement>('#btn-dmgnums');
    dmgBtn?.addEventListener('click', () => {
      this.profile.showDamageNumbers = !this.profile.showDamageNumbers;
      dmgBtn.setAttribute('aria-pressed', String(this.profile.showDamageNumbers));
      dmgBtn.textContent = this.profile.showDamageNumbers ? 'ON' : 'OFF';
      saveProfile(this.profile);
      this.callbacks.onSettingsChange(this.profile);
    });
    const touchAimBtn = this.root.querySelector<HTMLButtonElement>('#btn-touch-aim');
    touchAimBtn?.addEventListener('click', () => {
      this.profile.touchAimAssist = !this.profile.touchAimAssist;
      touchAimBtn.setAttribute('aria-pressed', String(this.profile.touchAimAssist));
      touchAimBtn.textContent = this.profile.touchAimAssist ? 'ON' : 'OFF';
      saveProfile(this.profile);
      this.callbacks.onSettingsChange(this.profile);
    });
    this.root.querySelector('#btn-mute')?.addEventListener('click', () => {
      this.profile.muted = !this.profile.muted;
      saveProfile(this.profile);
      this.callbacks.onToggleMute(this.profile.muted);
      this.render();
    });
    this.root.querySelector('#btn-hud-custom')?.addEventListener('click', () => {
      this.settingsOpen = false;
      this.render();
      this.callbacks.onOpenHudCustomizer?.();
    });

    const openGuide = () => {
      this.settingsOpen = false;
      this.guideOpen = true;
      this.render();
    };
    this.root.querySelector('#btn-open-guide')?.addEventListener('click', openGuide);
    this.root.querySelector('#btn-footer-guide')?.addEventListener('click', openGuide);
    this.root.querySelector('#btn-close-lobby-guide')?.addEventListener('click', () => {
      this.guideOpen = false;
      this.render();
    });

    this.root.querySelector('#btn-solo')?.addEventListener('click', () => {
      this.callbacks.onStartSolo(this.profile);
    });

    this.root.querySelector('#btn-host')?.addEventListener('click', () => {
      const code = generateRoomCode();
      this.callbacks.onHostRoom(code, this.profile);
    });

    const roomInput = this.root.querySelector('#inp-room') as HTMLInputElement | null;
    roomInput?.addEventListener('input', () => {
      this.joinCodeDraft = roomInput.value.toUpperCase();
      if (this.joinError) this.joinError = '';
    });

    const submitJoin = () => {
      const code = (roomInput?.value ?? this.joinCodeDraft).trim().toUpperCase();
      if (code.length < 3) {
        this.joinError = 'Enter a valid room code (at least 3 characters).';
        this.render();
        return;
      }
      this.joinError = '';
      this.callbacks.onJoinRoom(code, this.profile);
    };

    roomInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submitJoin();
    });
    this.root.querySelector('#btn-join')?.addEventListener('click', submitJoin);
  }

  private renderRoomLobby(): void {
    if (!this.roomState) return;
    const { code, isHost, peers, hostId } = this.roomState;
    const shareUrl = `${window.location.origin}${window.location.pathname}?room=${code}`;
    const botsFill = Math.max(0, 25 - peers.length);

    const peerRows = peers
      .map(
        (p) =>
          `<div class="peer-item"><span class="peer-dot" style="background:${p.color}"></span><span>${escapeHtml(p.name)}</span>${p.id === hostId ? '<span class="host-tag">HOST</span>' : ''}</div>`,
      )
      .join('');

    this.root.innerHTML = `
      <main class="esports-shell">
        <header class="esports-topbar">
          <div class="brand-lockup">
            <div class="brand-skew">
              <h1><span class="brand-white">ROOM</span> <span class="brand-volt">${escapeHtml(code)}</span></h1>
            </div>
            <span class="brand-tag">WEBRTC P2P LOBBY // ${peers.length} HUMANS + ${botsFill} BOTS</span>
          </div>
          <button type="button" id="btn-leave-room" class="btn-utility">LEAVE ROOM</button>
        </header>

        <section class="console-frame room-console">
          <div class="field-label" for="inp-share-url">INVITE LINK</div>
          <div class="room-share">
            <input type="text" readonly value="${escapeHtml(shareUrl)}" id="inp-share-url" aria-label="Room invite link" />
            <button type="button" id="btn-copy-url" class="btn-utility">COPY LINK</button>
          </div>

          <div class="field-label" style="margin-top:16px">CONNECTED CONTENDERS (${peers.length} / 25)</div>
          <div class="peer-list">${peerRows}</div>

          <div style="margin-top:18px">
            ${
              isHost
                ? '<button type="button" id="btn-start-p2p" class="btn-cta-volt"><span>START MATCH</span></button>'
                : '<div class="waiting-banner" role="status">Connected to room. Waiting for Host to launch the match...</div>'
            }
          </div>
        </section>
      </main>
    `;

    this.root.querySelector('#btn-copy-url')?.addEventListener('click', () => {
      void navigator.clipboard?.writeText(shareUrl);
      const btn = this.root.querySelector('#btn-copy-url') as HTMLButtonElement;
      btn.textContent = 'COPIED';
      setTimeout(() => {
        btn.textContent = 'COPY LINK';
      }, 1500);
    });

    this.root.querySelector('#btn-leave-room')?.addEventListener('click', () => {
      this.roomState = null;
      this.callbacks.onLeaveRoom();
      this.render();
    });

    this.root.querySelector('#btn-start-p2p')?.addEventListener('click', () => {
      this.callbacks.onStartP2PMatch();
    });
  }

  private renderMapPicker(): string {
    const selected = this.profile.mapPreference ?? 'random';
    const selectedInfo = MAP_CONFIGS.find((m) => m.id === selected);
    const subtitle = selectedInfo ? selectedInfo.tagline : 'Picks one of the 4 arenas randomly';

    const items: { id: MapSelectionId; label: string; accent: string }[] = [
      { id: 'random', label: 'Random', accent: '#c8ff00' },
      ...MAP_CONFIGS.map((m) => ({ id: m.id, label: m.label, accent: m.accent })),
    ];

    return `
      <div class="map-picker">
        <div class="map-picker-head">
          <span class="field-label" style="margin:0">ARENA MAP</span>
          <span class="map-tagline">${escapeHtml(subtitle)}</span>
        </div>
        <div class="map-grid" role="group" aria-label="Arena map selection">
          ${items
            .map(
              (m) => `
            <button type="button" class="map-btn ${selected === m.id ? 'active' : ''}" data-map="${m.id}" aria-pressed="${selected === m.id}">
              ${m.id === 'random' ? `<span class="map-dot" style="background:${m.accent}"></span>` : `<img class="map-thumb" alt="" src="${mapThumbnailUrl(m.id)}" />`}
              <span>${m.label}</span>
            </button>`,
            )
            .join('')}
        </div>
      </div>
    `;
  }
}

const PREVIEW_SPEED01 = 0.6;
const PREVIEW_STRIDE_HZ = 1.4;
const THUMB_SEED = 1337;
const THUMB_PX = 96;
const thumbCache = new Map<MapId, string>();

/** Real map overview baked once per map id (fixed seed) as a data URL for lobby map cards. */
function mapThumbnailUrl(id: MapId): string {
  let url = thumbCache.get(id);
  if (!url) {
    const canvas = bakeMapThumbnail(generateWorld(THUMB_SEED, id).map, THUMB_PX) as HTMLCanvasElement;
    url = canvas.toDataURL();
    thumbCache.set(id, url);
  }
  return url;
}

/** Lime targeting reticle behind the lobby fighter (180-unit space, centred). */
function drawPreviewReticle(ctx: CanvasRenderingContext2D, t: number): void {
  ctx.save();
  ctx.strokeStyle = '#c8ff00';
  ctx.lineWidth = 2;
  ctx.save();
  ctx.rotate((t / 18) * Math.PI * 2);
  ctx.setLineDash([18, 10]);
  ctx.beginPath();
  ctx.arc(0, 0, 76, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = 'rgba(200, 255, 0, 0.06)';
  ctx.strokeStyle = 'rgba(200, 255, 0, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, 60, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = '#c8ff00';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (const [x1, y1, x2, y2] of [
    [0, -84, 0, -66],
    [0, 66, 0, 84],
    [-84, 0, -66, 0],
    [66, 0, 84, 0],
  ]) {
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
  }
  ctx.stroke();
  ctx.restore();
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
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
