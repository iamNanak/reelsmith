import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CaptionPaint } from '../../src/domain/caption-paint.js';
import { injectSlots } from '../../src/domain/lottie-inject.js';
import type { LayerPainter } from '../../src/ports/layer-painter.port.js';
import type { RgbaRegion } from '../../src/ports/surface.port.js';

const TEMPLATE = new URL(
  '../fixtures/static-style/billboard-fixture/template.json',
  import.meta.url,
);

/** The fixture style's template with "store" in its hero slot. */
export function fixtureCueLottie(hero = 'store'): unknown {
  const template: unknown = JSON.parse(readFileSync(TEMPLATE, 'utf8'));
  const filled = injectSlots(template, { texts: { hero }, colors: {} });
  if (!filled.ok) throw new Error(filled.error.message);
  return filled.value;
}

/** The whole 9:16 design frame: where a cue plays on its own canvas. */
export const FULL_FRAME = { x: 0, y: 0, width: 1080, height: 1920 };

const CAPTION: CaptionPaint = {
  box: { x: 106, y: 1196, width: 868, height: 308 },
  fontPx: 88,
  runs: [
    { text: 'Nobody', x: 200, y: 1220, color: '#FFFFFF' },
    { text: 'tells', x: 520, y: 1220, color: '#FFD600' },
  ],
  shadow: 'soft',
  plates: [],
};

function alphaSum(region: RgbaRegion | undefined): number {
  let sum = 0;
  for (let i = 3; i < (region?.data.length ?? 0); i += 4) sum += region?.data[i] ?? 0;
  return sum;
}

function expectWellFormed(region: RgbaRegion | undefined): void {
  if (region === undefined) throw new Error('expected a region');
  const { x, y, width, height } = region.box;
  expect(x >= 0 && y >= 0 && x + width <= 1080 && y + height <= 1920).toBe(true);
  expect(region.data.length).toBe(width * height * 4);
}

function textCases(create: () => Promise<LayerPainter>) {
  it('measures wider for longer text and bigger sizes', async () => {
    const { measurer } = await create();
    expect(measurer.measure('abc', 100)).toBeGreaterThan(measurer.measure('ab', 100));
    expect(measurer.measure('abc', 100)).toBeGreaterThan(measurer.measure('abc', 50));
  });

  it('reports characters no bundled font covers', async () => {
    const painter = await create();
    expect(painter.missingGlyphs('store बहुत 🔥')).toEqual([]);
    expect(painter.missingGlyphs('store 中中')).toEqual(['中']);
  });

  it('paints a caption page inside its box, the same bytes every time', async () => {
    const painter = await create();
    const first = painter.paintCaption(CAPTION);
    expectWellFormed(first);
    expect(first?.box).toEqual(CAPTION.box);
    expect(alphaSum(first)).toBeGreaterThan(0);
    expect(painter.paintCaption(CAPTION)?.data).toEqual(first?.data);
    expect(painter.paintCaption({ ...CAPTION, runs: [] })).toBeUndefined();
  });

  it("skips hidden runs (a reveal look's unsaid units): same bytes as leaving them out", async () => {
    const painter = await create();
    const [first, second] = CAPTION.runs;
    if (first === undefined || second === undefined) throw new Error('expected two runs');
    const without = painter.paintCaption({ ...CAPTION, runs: [first] });
    const hidden = painter.paintCaption({ ...CAPTION, runs: [first, { ...second, hidden: true }] });
    expect(hidden?.data).toEqual(without?.data);
    expect(hidden?.data).not.toEqual(painter.paintCaption(CAPTION)?.data);
  });
}

function cueCases(create: () => Promise<LayerPainter>) {
  it('rejects a template the player cannot read with TEMPLATE_INVALID', async () => {
    const result = (await create()).loadCue({
      lottie: { nm: 'broken' },
      fonts: {},
      dest: FULL_FRAME,
    });
    expect(result.ok ? undefined : result.error.code).toBe('TEMPLATE_INVALID');
  });

  it('paints a cue as a region that follows the animation', async () => {
    const cue = (await create()).loadCue({
      lottie: fixtureCueLottie(),
      fonts: {},
      dest: FULL_FRAME,
    });
    if (!cue.ok) throw new Error(cue.error.message);
    const held = cue.value.paint(30);
    expectWellFormed(held);
    expect(alphaSum(held)).toBeGreaterThan(alphaSum(cue.value.paint(1)));
    expect(cue.value.paint(30)?.data).toEqual(held?.data);
  });
}

export function layerPainterContract(name: string, create: () => Promise<LayerPainter>) {
  describe(`LayerPainter contract: ${name}`, { timeout: 30_000 }, () => {
    textCases(create);
    cueCases(create);
  });
}
