import { describe, expect, it } from 'vitest';
import { computeViewportBaseZoom } from '../../src/render/gameRenderer';
import { computeMinimapSize } from '../../src/render/minimapRenderer';

describe('computeViewportBaseZoom', () => {
  it('returns 1.0 on desktop and laptop viewports', () => {
    expect(computeViewportBaseZoom(1280, 720)).toBe(1);
    expect(computeViewportBaseZoom(1920, 1080)).toBe(1);
    expect(computeViewportBaseZoom(1120, 630)).toBe(1);
  });

  it('normalizes zoom proportionally on compact mobile viewports', () => {
    const iphoneLandscape = computeViewportBaseZoom(844, 390);
    expect(iphoneLandscape).toBeGreaterThanOrEqual(0.58);
    expect(iphoneLandscape).toBeLessThan(0.75);

    const smallLandscape = computeViewportBaseZoom(667, 375);
    expect(smallLandscape).toBeGreaterThanOrEqual(0.58);
    expect(smallLandscape).toBeLessThan(iphoneLandscape);
  });

  it('clamps ultra-narrow portrait viewports at the minimum floor', () => {
    expect(computeViewportBaseZoom(390, 844)).toBe(0.58);
  });
});

describe('computeMinimapSize', () => {
  it('keeps 164px on desktop viewports', () => {
    expect(computeMinimapSize(1280, 720)).toBe(164);
    expect(computeMinimapSize(1920, 1080)).toBe(164);
  });

  it('shrinks cleanly to 108px on mobile viewports', () => {
    expect(computeMinimapSize(844, 390)).toBe(108);
    expect(computeMinimapSize(667, 375)).toBe(108);
    expect(computeMinimapSize(900, 700)).toBe(108);
  });
});
