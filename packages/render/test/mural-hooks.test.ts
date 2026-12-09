// Mural's stand-in hook presets (decision 0013, answer 1) load with the style, are labelled as
// stand-ins, and every palette keeps its text readable on its plate (WCAG 4.5 : 1).
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createAjvSlotValidator } from '../src/adapters/ajv-slot-validator.adapter.js';
import { createFsStyleSource } from '../src/adapters/fs-style-source.adapter.js';

const STYLES = fileURLToPath(new URL('../../../styles', import.meta.url));

async function mural() {
  const style = await createFsStyleSource({ stylesDir: STYLES }).readStyle('mural');
  if (!style.ok) throw new Error(`${style.error.code}: ${style.error.message}`);
  return style.value;
}

/** WCAG 2.2 relative luminance of an opaque '#RRGGBB'. */
function luminance(hex: string): number {
  const channels = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255);
  const [r = 0, g = 0, b = 0] = channels.map((c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("Mural's stand-in hook presets", () => {
  it('load with the style: hooks.json and every preset Lottie pass the checks', async () => {
    const style = await mural();
    expect(style.hooks?.defaultPreset).toBe('pills');
    expect(Object.keys(style.hooks?.presets ?? {})).toEqual(['pills', 'box']);
    expect(Object.keys(style.hookTemplates ?? {})).toEqual(['pills', 'box']);
  });

  it('are labelled as stand-ins and use the v1 limits and timings', async () => {
    for (const preset of Object.values((await mural()).hooks?.presets ?? {})) {
      expect(preset.label).toContain('(stand-in)');
      expect(preset).toMatchObject({
        maxLines: 3,
        maxChars: 60,
        defaultMs: 3000,
        minMs: 1500,
        maxMs: 5000,
        captionsDuringHook: 'hide',
      });
    }
  });

  it('keep text and accent at 4.5 : 1 or more against the plate in every palette', async () => {
    for (const preset of Object.values((await mural()).hooks?.presets ?? {})) {
      for (const palette of Object.values(preset.palettes)) {
        const { plate = '', ...inks } = palette;
        for (const ink of Object.values(inks)) {
          expect(contrast(ink, plate)).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it("Mural's slot schema takes an optional hook: plans without one stay valid", async () => {
    const { slotSchema } = await mural();
    const validator = createAjvSlotValidator();
    const featured = [{ id: 'f', anchor: { startWord: 0, endWord: 0 } }];
    const hook = { text: '3 mistakes I made as a new runner', preset: 'box', untilWord: 6 };
    expect(validator.validate(slotSchema, { featured })).toEqual({ ok: true, value: [] });
    expect(validator.validate(slotSchema, { featured, hook })).toEqual({ ok: true, value: [] });
    const wrong = validator.validate(slotSchema, { featured, hook: { text: 'x', colour: 'red' } });
    expect(wrong.ok && wrong.value.length).toBeGreaterThan(0);
  });
});
