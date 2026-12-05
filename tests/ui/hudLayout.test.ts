import { describe, expect, it } from 'vitest';
import {
  createDefaultHudLayout,
  createLeftHandedHudLayout,
  sanitizeHudLayout,
  TOUCH_WIDGET_IDS,
} from '../../src/ui/storage';

describe('HUD layout customization config', () => {
  it('provides valid normalized defaults for all touch widgets', () => {
    const def = createDefaultHudLayout();
    expect(def.hudScale).toBe(1);
    expect(def.hudOpacity).toBe(1);
    expect(def.showKillFeed).toBe(true);
    for (const id of TOUCH_WIDGET_IDS) {
      const w = def.widgets[id];
      expect(w.xPct).toBeGreaterThanOrEqual(0.05);
      expect(w.xPct).toBeLessThanOrEqual(0.95);
      expect(w.yPct).toBeGreaterThanOrEqual(0.12);
      expect(w.yPct).toBeLessThanOrEqual(0.92);
    }
    expect(def.widgets.moveStick.xPct).toBeLessThan(def.widgets.aimStick.xPct);
  });

  it('mirrors touch widgets horizontally in the left-handed preset', () => {
    const def = createDefaultHudLayout();
    const lefty = createLeftHandedHudLayout();
    expect(lefty.widgets.moveStick.xPct).toBeCloseTo(1 - def.widgets.moveStick.xPct, 4);
    expect(lefty.widgets.aimStick.xPct).toBeCloseTo(1 - def.widgets.aimStick.xPct, 4);
    expect(lefty.widgets.moveStick.xPct).toBeGreaterThan(lefty.widgets.aimStick.xPct);
  });

  it('clamps out-of-range coordinates, scales, and opacities while filling missing widgets', () => {
    const sanitized = sanitizeHudLayout({
      hudScale: 9,
      hudOpacity: 0.05,
      showKillFeed: false,
      widgets: {
        fire: { xPct: 2, yPct: -1, scale: 3, opacity: 0.1 },
      } as never,
    });
    expect(sanitized.hudScale).toBe(1.25);
    expect(sanitized.hudOpacity).toBe(0.4);
    expect(sanitized.showKillFeed).toBe(false);
    expect(sanitized.widgets.fire).toEqual({ xPct: 0.95, yPct: 0.12, scale: 1.45, opacity: 0.3 });
    expect(sanitized.widgets.moveStick).toEqual(createDefaultHudLayout().widgets.moveStick);
  });
});
