import { describe, expect, it } from 'vitest';
import { framingFor, maxUpscaleFrom } from './footage-framing.js';

const none = { top: 0, bottom: 0 };

describe('framingFor', () => {
  it('keeps wide footage wide: a 4:3 window on white, sized by width', () => {
    expect(framingFor({ width: 1920, height: 1080 }, none)).toEqual({ onWhite: true, scale: 0.75 });
    expect(framingFor({ width: 854, height: 480 }, none)).toEqual({ onWhite: true, scale: 1.69 });
  });

  it('fills the frame with tall footage, cropping making it blow up more', () => {
    expect(framingFor({ width: 1080, height: 1920 }, none)).toEqual({ onWhite: false, scale: 1 });
    const cut = framingFor({ width: 1080, height: 1920 }, { top: 0, bottom: 0.2 });
    expect(cut.scale).toBe(1.25);
  });

  it('fills a split half without white', () => {
    const half = framingFor({ width: 1920, height: 1080 }, none, { width: 1080, height: 960 });
    expect(half).toEqual({ onWhite: false, scale: 0.89 });
  });
});

describe('maxUpscaleFrom', () => {
  it('reads 1–4 from the setting and falls back to 1.3', () => {
    expect(maxUpscaleFrom('2.5')).toBe(2.5);
    expect(maxUpscaleFrom(undefined)).toBe(1.3);
    expect(maxUpscaleFrom('9')).toBe(1.3);
    expect(maxUpscaleFrom('soft')).toBe(1.3);
  });
});
