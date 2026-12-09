import { readFileSync } from 'node:fs';
import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { captionLookFor, DEFAULT_CAPTION_DESIGN } from '../domain/caption-paint.js';
import { frameLayout } from '../domain/frame-layout.js';
import { captionFonts } from './caption-fonts.js';

const font = (file: string) =>
  new Uint8Array(readFileSync(new URL(`../../assets/fonts/library/${file}`, import.meta.url)));
const ANTON = font('anton/Anton-Regular.ttf');
const INTER = font('inter/Inter-Bold.ttf');
const layout = frameLayout(canvasSize('9:16'), canvasSize('9:16'));
const translation = {
  sizePx: 62,
  lineHeight: 1.2,
  gapPx: 12,
  maxLines: 2,
  color: '#FFFFFF',
  uppercase: false,
} as const;
const files = {
  bundled: [],
  style: new Map([
    ['Anton-Regular', ANTON],
    ['Inter-Bold', INTER],
  ]),
};

describe('captionFonts', () => {
  it('has no fonts for the default look', () => {
    expect(captionFonts(files, captionLookFor(layout))).toEqual({ ok: true, value: {} });
  });

  it('reads the caption font and the translation font under the family names inside them', () => {
    const look = captionLookFor(layout, {
      ...DEFAULT_CAPTION_DESIGN,
      fontFamily: 'Anton-Regular',
      translation: { ...translation, fontFamily: 'Inter-Bold' },
    });
    const fonts = captionFonts(files, look);
    if (!fonts.ok) throw new Error(fonts.error.message);
    expect(fonts.value.captionFont?.family).toBe('Anton');
    expect(fonts.value.translationFont?.family).toBe('Inter');
    expect(fonts.value.translationFont?.weight).toBe(700);
    expect(fonts.value.translationFont?.bytes).toBe(INTER);
  });

  it('gives no translation font when the translation has none (it uses the caption chain)', () => {
    const look = captionLookFor(layout, { ...DEFAULT_CAPTION_DESIGN, translation });
    const fonts = captionFonts(files, look);
    expect(fonts.ok && 'translationFont' in fonts.value).toBe(false);
  });

  it('fails FONT_MISSING when the translation font file cannot be read', () => {
    const look = captionLookFor(layout, {
      ...DEFAULT_CAPTION_DESIGN,
      translation: { ...translation, fontFamily: 'Gone-Bold' },
    });
    const fonts = captionFonts(files, look);
    expect(fonts.ok ? undefined : fonts.error.code).toBe('FONT_MISSING');
    expect(fonts.ok ? '' : fonts.error.message).toContain('translation font Gone-Bold');
  });
});
