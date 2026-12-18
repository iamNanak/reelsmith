import { describe, expect, it } from 'vitest';
import { parseHexColor, resolveColor } from './display-color.js';
import { defaultTheme, findTheme } from './visual-themes.js';

describe('display colours', () => {
  it('parses #rrggbbaa and reads #rrggbb as opaque', () => {
    expect(parseHexColor('#11223380')).toEqual([17, 34, 51, 128]);
    expect(parseHexColor('#112233')).toEqual([17, 34, 51, 255]);
    expect(parseHexColor('#1122')).toBeUndefined();
    expect(parseHexColor('red')).toBeUndefined();
  });

  it('resolves theme tokens and multiplies opacity into alpha', () => {
    const { colors } = defaultTheme();
    expect(resolveColor('accent', colors)).toEqual([255, 214, 0, 255]);
    expect(resolveColor('accent', colors, 0.5)).toEqual([255, 214, 0, 128]);
    expect(resolveColor('#FFFFFF80', colors, 0.5)).toEqual([255, 255, 255, 64]);
    expect(resolveColor('#000000', colors, 7)).toEqual([0, 0, 0, 255]);
    expect(resolveColor('nope', colors)).toBeUndefined();
  });

  it('has every token as #rrggbbaa in every theme', () => {
    for (const id of ['style-default', 'light', 'cover', 'paper']) {
      const theme = findTheme(id);
      expect(theme).toBeDefined();
      for (const hex of Object.values(theme?.colors ?? {})) expect(hex).toMatch(/^#[0-9A-F]{8}$/);
      expect(theme?.colors.win, `${id} win`).toMatch(/^#[0-9A-F]{8}$/);
      expect(theme?.colors.lose, `${id} lose`).toMatch(/^#[0-9A-F]{8}$/);
    }
  });

  it('colours the default win green and lose red', () => {
    const { colors } = defaultTheme();
    expect(resolveColor('win', colors)).toEqual([47, 208, 106, 255]);
    expect(resolveColor('lose', colors)).toEqual([255, 80, 80, 255]);
  });

  it('paints the cover theme backdrop fully opaque, so a cover hides the speaker', () => {
    expect(findTheme('cover')?.colors.background).toMatch(/FF$/u);
  });
});
