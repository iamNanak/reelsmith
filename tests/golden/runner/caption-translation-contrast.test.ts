// style:check's contrast rule also covers a preset's translation colour on its plate.
import { describe, expect, it } from 'vitest';
import { contrastCheck } from '../../smoke/caption-checks.js';

type PresetSet = Parameters<typeof contrastCheck>[0];

const PLATE = {
  kind: 'box',
  shape: 'line',
  color: '#FFE14D',
  radiusPx: 18,
  padX: 24,
  padY: 6,
} as const;
const TRANSLATION = { sizePx: 62, lineHeight: 1.2, gapPx: 12, maxLines: 2, uppercase: false };

const BASE_DESIGN = {
  fontPx: 88,
  lineHeight: 1.3,
  bottomInsetPx: 56,
  padPx: 24,
  textColor: '#FFFFFF',
  highlightColor: '#FFD600',
  uppercase: false,
  lines: { kind: 'lines', max: 2, chars: 18 },
  treatment: { kind: 'soft' },
  highlight: { kind: 'colour' },
};

function setWith(design: Record<string, unknown>): PresetSet {
  const full = { ...BASE_DESIGN, ...design } as never;
  return {
    defaultId: 'p',
    presets: new Map([['p', { label: 'P', design: full }]]),
  };
}

describe('caption contrast with a translation', () => {
  it('fails a translation colour that matches the plate', () => {
    const check = contrastCheck(
      setWith({
        textColor: '#111111',
        treatment: PLATE,
        translation: { ...TRANSLATION, color: '#FFE14D' },
      }),
    );
    expect(check.status).toBe('fail');
    expect(check.detail).toContain('p: translation.color #FFE14D on plate #FFE14D is 1.00:1');
  });

  it('passes a readable translation colour and counts the pair', () => {
    const check = contrastCheck(
      setWith({
        textColor: '#111111',
        highlightColor: '#B3122E',
        treatment: PLATE,
        translation: { ...TRANSLATION, color: '#111111' },
      }),
    );
    expect(check.status).toBe('pass');
    expect(check.detail).toContain('3 text-on-plate/pill pairs');
  });

  it('ignores the translation colour when no plate is behind it', () => {
    const check = contrastCheck(setWith({ translation: { ...TRANSLATION, color: '#FFE14D' } }));
    expect(check.status).toBe('pass');
  });
});
