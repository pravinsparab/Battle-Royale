import {
  createDefaultHudLayout,
  createLeftHandedHudLayout,
  sanitizeHudLayout,
  TOUCH_WIDGET_IDS,
  type HudLayoutConfig,
  type TouchWidgetId,
} from './storage';

const WIDGET_LABELS: Record<TouchWidgetId, string> = {
  moveStick: 'MOVE STICK',
  aimStick: 'AIM STICK',
  fire: 'FIRE',
  dash: 'DASH / DROP',
  reload: 'RELOAD',
  swap: 'SWAP',
  scope: 'SCOPE',
};

const WIDGET_SHORT_LABELS: Record<TouchWidgetId, string> = {
  moveStick: 'MOVE',
  aimStick: 'AIM',
  fire: 'FIRE',
  dash: 'DASH',
  reload: 'RLD',
  swap: 'SWAP',
  scope: 'SCOPE',
};

/**
 * Full-screen interactive HUD layout editor allowing mouse and touch users to drag
 * sticks/buttons, adjust per-control and HUD bar scale/opacity, toggle killfeed, or apply presets.
 */
export class HudCustomizer {
  private readonly root: HTMLElement;
  private draft: HudLayoutConfig = createDefaultHudLayout();
  private selected: TouchWidgetId = 'fire';
  private onSave: ((layout: HudLayoutConfig) => void) | null = null;
  private onClose: (() => void) | null = null;
  private dragId: TouchWidgetId | null = null;
  private dragPointerId: number | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.isOpen()) {
        e.stopPropagation();
        this.close();
      }
    });
  }

  isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  open(
    current: HudLayoutConfig,
    onSave: (layout: HudLayoutConfig) => void,
    onClose?: () => void,
  ): void {
    this.draft = sanitizeHudLayout(JSON.parse(JSON.stringify(current)) as Partial<HudLayoutConfig>);
    this.selected = 'fire';
    this.onSave = onSave;
    this.onClose = onClose ?? null;
    this.root.classList.remove('hidden');
    this.render();
  }

  close(): void {
    this.dragId = null;
    this.dragPointerId = null;
    this.root.classList.add('hidden');
    this.root.innerHTML = '';
    this.onClose?.();
    this.onClose = null;
  }

  private render(): void {
    const selW = this.draft.widgets[this.selected];
    const scalePct = Math.round(selW.scale * 100);
    const alphaPct = Math.round(selW.opacity * 100);
    const hudScalePct = Math.round(this.draft.hudScale * 100);
    const hudAlphaPct = Math.round(this.draft.hudOpacity * 100);

    const widgetButtons = TOUCH_WIDGET_IDS.map((id) => {
      const w = this.draft.widgets[id];
      const isStick = id === 'moveStick' || id === 'aimStick';
      const isFire = id === 'fire';
      const isSelected = id === this.selected;
      return `
        <button
          type="button"
          class="customizer-widget ${isStick ? 'is-stick' : ''} ${isFire ? 'is-fire' : ''} ${isSelected ? 'selected' : ''}"
          data-widget="${id}"
          aria-label="${WIDGET_LABELS[id]} position"
          style="left:${(w.xPct * 100).toFixed(2)}%;top:${(w.yPct * 100).toFixed(2)}%;transform:translate(-50%,-50%) scale(${w.scale});opacity:${w.opacity}"
        >
          <span>${WIDGET_SHORT_LABELS[id]}</span>
        </button>
      `;
    }).join('');

    this.root.innerHTML = `
      <div class="customizer-stage" role="dialog" aria-modal="true" aria-label="HUD Layout Customizer">
        <div class="customizer-ghost-minimap" aria-hidden="true">MAP</div>
        <div class="customizer-ghost-top" aria-hidden="true" style="opacity:${this.draft.hudOpacity}">ZONE 1 | ALIVE 25 | KILLS 0</div>
        <div class="customizer-ghost-kf ${this.draft.showKillFeed ? '' : 'is-off'}" aria-hidden="true" style="opacity:${this.draft.hudOpacity}">KILLFEED</div>
        <div
          class="customizer-ghost-hud"
          aria-hidden="true"
          style="transform:translateX(-50%) scale(${this.draft.hudScale});opacity:${this.draft.hudOpacity}"
        >
          <div class="ghost-bars">HP 100 | ARMOR | BOOST</div>
          <div class="ghost-slots">1 2 3 4 5 6 7 8</div>
        </div>

        ${widgetButtons}

        <div class="customizer-panel">
          <div class="customizer-head">
            <span class="customizer-title">HUD CUSTOMIZER</span>
            <span id="cust-selected-name" class="customizer-badge">${WIDGET_LABELS[this.selected]}</span>
          </div>

          <div class="customizer-sliders">
            <label class="customizer-slider">
              <span>CONTROL SIZE <strong id="lbl-w-scale">${scalePct}%</strong></span>
              <input id="rng-w-scale" type="range" min="75" max="145" step="5" value="${scalePct}" />
            </label>
            <label class="customizer-slider">
              <span>CONTROL ALPHA <strong id="lbl-w-alpha">${alphaPct}%</strong></span>
              <input id="rng-w-alpha" type="range" min="30" max="100" step="5" value="${alphaPct}" />
            </label>
            <label class="customizer-slider">
              <span>HUD BAR SIZE <strong id="lbl-h-scale">${hudScalePct}%</strong></span>
              <input id="rng-h-scale" type="range" min="80" max="125" step="5" value="${hudScalePct}" />
            </label>
            <label class="customizer-slider">
              <span>HUD ALPHA <strong id="lbl-h-alpha">${hudAlphaPct}%</strong></span>
              <input id="rng-h-alpha" type="range" min="40" max="100" step="5" value="${hudAlphaPct}" />
            </label>
          </div>

          <div class="customizer-actions">
            <button type="button" id="btn-cust-kf" class="btn-utility" aria-pressed="${this.draft.showKillFeed}">KILLFEED: ${this.draft.showKillFeed ? 'ON' : 'OFF'}</button>
            <button type="button" id="btn-cust-default" class="btn-utility">DEFAULT</button>
            <button type="button" id="btn-cust-lefty" class="btn-utility">LEFTY FLIP</button>
            <button type="button" id="btn-cust-cancel" class="btn-utility">CANCEL</button>
            <button type="button" id="btn-cust-save" class="btn-cta-volt"><span>SAVE</span></button>
          </div>
          <p class="customizer-hint">Drag any stick or button to reposition. Tap to select and resize.</p>
        </div>
      </div>
    `;

    this.bindStageEvents();
  }

  private bindStageEvents(): void {
    const stage = this.root.querySelector<HTMLElement>('.customizer-stage');
    if (!stage) return;

    this.root.querySelectorAll<HTMLButtonElement>('.customizer-widget').forEach((btn) => {
      btn.addEventListener('pointerdown', (e) => {
        const id = btn.dataset.widget as TouchWidgetId;
        if (!id) return;
        e.preventDefault();
        this.selectWidget(id);
        this.dragId = id;
        this.dragPointerId = e.pointerId;
        btn.setPointerCapture?.(e.pointerId);
      });

      btn.addEventListener('pointermove', (e) => {
        if (this.dragId !== btn.dataset.widget || e.pointerId !== this.dragPointerId) return;
        e.preventDefault();
        const rect = stage.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const rawX = (e.clientX - rect.left) / rect.width;
        const rawY = (e.clientY - rect.top) / rect.height;
        const w = this.draft.widgets[this.dragId];
        w.xPct = Math.min(0.95, Math.max(0.05, rawX));
        w.yPct = Math.min(0.92, Math.max(0.12, rawY));
        btn.style.left = `${(w.xPct * 100).toFixed(2)}%`;
        btn.style.top = `${(w.yPct * 100).toFixed(2)}%`;
      });

      const endDrag = (e: PointerEvent) => {
        if (e.pointerId === this.dragPointerId) {
          this.dragId = null;
          this.dragPointerId = null;
        }
      };
      btn.addEventListener('pointerup', endDrag);
      btn.addEventListener('pointercancel', endDrag);
    });

    const wScaleInput = this.root.querySelector<HTMLInputElement>('#rng-w-scale');
    wScaleInput?.addEventListener('input', () => {
      const val = Number(wScaleInput.value) / 100;
      this.draft.widgets[this.selected].scale = val;
      this.root.querySelector('#lbl-w-scale')!.textContent = `${wScaleInput.value}%`;
      this.syncWidgetStyle(this.selected);
    });

    const wAlphaInput = this.root.querySelector<HTMLInputElement>('#rng-w-alpha');
    wAlphaInput?.addEventListener('input', () => {
      const val = Number(wAlphaInput.value) / 100;
      this.draft.widgets[this.selected].opacity = val;
      this.root.querySelector('#lbl-w-alpha')!.textContent = `${wAlphaInput.value}%`;
      this.syncWidgetStyle(this.selected);
    });

    const hScaleInput = this.root.querySelector<HTMLInputElement>('#rng-h-scale');
    hScaleInput?.addEventListener('input', () => {
      const val = Number(hScaleInput.value) / 100;
      this.draft.hudScale = val;
      this.root.querySelector('#lbl-h-scale')!.textContent = `${hScaleInput.value}%`;
      const ghostHud = this.root.querySelector<HTMLElement>('.customizer-ghost-hud');
      if (ghostHud) ghostHud.style.transform = `translateX(-50%) scale(${val})`;
    });

    const hAlphaInput = this.root.querySelector<HTMLInputElement>('#rng-h-alpha');
    hAlphaInput?.addEventListener('input', () => {
      const val = Number(hAlphaInput.value) / 100;
      this.draft.hudOpacity = val;
      this.root.querySelector('#lbl-h-alpha')!.textContent = `${hAlphaInput.value}%`;
      this.root.querySelectorAll<HTMLElement>('.customizer-ghost-hud, .customizer-ghost-top, .customizer-ghost-kf').forEach((el) => {
        el.style.opacity = String(val);
      });
    });

    this.root.querySelector('#btn-cust-kf')?.addEventListener('click', () => {
      this.draft.showKillFeed = !this.draft.showKillFeed;
      const btn = this.root.querySelector('#btn-cust-kf')!;
      btn.setAttribute('aria-pressed', String(this.draft.showKillFeed));
      btn.textContent = `KILLFEED: ${this.draft.showKillFeed ? 'ON' : 'OFF'}`;
      this.root.querySelector('.customizer-ghost-kf')?.classList.toggle('is-off', !this.draft.showKillFeed);
    });

    this.root.querySelector('#btn-cust-default')?.addEventListener('click', () => {
      this.draft = createDefaultHudLayout();
      this.render();
    });

    this.root.querySelector('#btn-cust-lefty')?.addEventListener('click', () => {
      this.draft = createLeftHandedHudLayout();
      this.render();
    });

    this.root.querySelector('#btn-cust-cancel')?.addEventListener('click', () => {
      this.close();
    });

    this.root.querySelector('#btn-cust-save')?.addEventListener('click', () => {
      const clean = sanitizeHudLayout(this.draft);
      this.onSave?.(clean);
      this.close();
    });
  }

  private selectWidget(id: TouchWidgetId): void {
    this.selected = id;
    this.root.querySelectorAll<HTMLElement>('.customizer-widget').forEach((el) => {
      el.classList.toggle('selected', el.dataset.widget === id);
    });
    const w = this.draft.widgets[id];
    const scalePct = Math.round(w.scale * 100);
    const alphaPct = Math.round(w.opacity * 100);
    this.root.querySelector('#cust-selected-name')!.textContent = WIDGET_LABELS[id];
    const wScaleInput = this.root.querySelector<HTMLInputElement>('#rng-w-scale');
    const wAlphaInput = this.root.querySelector<HTMLInputElement>('#rng-w-alpha');
    if (wScaleInput) wScaleInput.value = String(scalePct);
    if (wAlphaInput) wAlphaInput.value = String(alphaPct);
    this.root.querySelector('#lbl-w-scale')!.textContent = `${scalePct}%`;
    this.root.querySelector('#lbl-w-alpha')!.textContent = `${alphaPct}%`;
  }

  private syncWidgetStyle(id: TouchWidgetId): void {
    const el = this.root.querySelector<HTMLElement>(`.customizer-widget[data-widget="${id}"]`);
    if (!el) return;
    const w = this.draft.widgets[id];
    el.style.transform = `translate(-50%, -50%) scale(${w.scale})`;
    el.style.opacity = String(w.opacity);
  }
}
