import { engineError, err, ok, type EditPlan } from '@reelsmith/schema';
import { SourceCardSlots } from '@reelsmith/viz';
import { describe, expect, it } from 'vitest';
import { prepareSourceCards } from '../../src/application/source-card-prep.js';
import type { BrollLibrary, SeenTextLine } from '../../src/ports/broll-library.port.js';
import type { BrollProbe } from '../../src/ports/broll-probe.port.js';
import type { FileInspector } from '../../src/ports/work-store.port.js';

const IMAGE = '/Users/me/Pictures/page.png';
const QUOTE = 'prices rose by ten percent';
const BOX = { x: 0.1, y: 0.2, width: 0.5, height: 0.05 };
const NO_FINDER =
  "this computer cannot read the screenshot's text (Windows, Linux, or no Vision helper): pass boxes as 0–1 fractions of the screenshot around each quoted line";

const files: FileInspector = {
  inspect: (path) => Promise.resolve(ok({ realPath: path, sizeBytes: 100, mtimeMs: 1 })),
  sha256: () => Promise.resolve(''),
  freeBytes: () => Promise.resolve(0),
};

function probeOf(width: number, height: number): BrollProbe {
  return { probe: (req) => Promise.resolve(ok({ kind: 'image', path: req.path, width, height })) };
}

const seen: SeenTextLine[] = [
  {
    x: 0.1,
    y: 0.3,
    width: 0.8,
    height: 0.04,
    text: 'Last year prices rose by ten percent',
    confidence: 1,
  },
];

type FindReq = Parameters<NonNullable<BrollLibrary['findText']>>[0];

function finder(lines: readonly SeenTextLine[] | undefined) {
  const calls: FindReq[] = [];
  const broll: Pick<BrollLibrary, 'findText'> = {
    findText: (req) => {
      calls.push(req);
      return Promise.resolve(lines === undefined ? undefined : [lines]);
    },
  };
  return { broll, calls };
}

function card(quotes: Record<string, unknown>[], template = 'source-card') {
  return {
    id: 'card-1',
    template,
    anchor: { startWord: 0, endWord: 3 },
    layout: 'full-screen' as const,
    theme: 'style-default',
    data: { image: IMAGE, quotes },
  };
}

function planWith(visuals: ReturnType<typeof card>[]): EditPlan {
  return { visuals } as unknown as EditPlan;
}

const dataOf = (plan: EditPlan, i = 0) => plan.visuals?.[i]?.data as Record<string, unknown>;
const quotesOf = (plan: EditPlan, i = 0) => dataOf(plan, i)['quotes'] as { boxes?: unknown }[];

describe('prepareSourceCards', () => {
  it('writes imageSize from the probe', async () => {
    const { broll } = finder(seen);
    const out = await prepareSourceCards(
      { files, probe: probeOf(1290, 2796), broll },
      planWith([card([{ text: QUOTE, boxes: [BOX] }])]),
    );
    expect(dataOf(out.plan)['imageSize']).toEqual({ width: 1290, height: 2796 });
  });

  it('fills boxes from the finder', async () => {
    const { broll } = finder(seen);
    const out = await prepareSourceCards(
      { files, probe: probeOf(1290, 2796), broll },
      planWith([card([{ text: QUOTE }])]),
    );
    expect(quotesOf(out.plan)[0]?.boxes).toHaveLength(1);
    expect(out.warnings).toEqual([]);
  });

  it('keeps boxes the agent wrote', async () => {
    const { broll, calls } = finder(seen);
    const out = await prepareSourceCards(
      { files, probe: probeOf(1290, 2796), broll },
      planWith([card([{ text: QUOTE, boxes: [BOX] }])]),
    );
    expect(quotesOf(out.plan)[0]?.boxes).toEqual([BOX]);
    expect(calls).toHaveLength(0);
  });

  it('one finder call per image', async () => {
    const { broll, calls } = finder(seen);
    await prepareSourceCards(
      { files, probe: probeOf(1290, 2796), broll },
      planWith([card([{ text: QUOTE }, { text: 'last year prices rose' }])]),
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ path: IMAGE, atMs: [0], size: { width: 1290, height: 2796 } });
  });

  it('decodes tall images at a capped size', async () => {
    const { broll, calls } = finder(seen);
    await prepareSourceCards(
      { files, probe: probeOf(1290, 40_000), broll },
      planWith([card([{ text: QUOTE }])]),
    );
    expect(calls[0]?.size).toEqual({ width: 528, height: 16384 });
  });

  it('no finder warns and keeps the card', async () => {
    const out = await prepareSourceCards(
      { files, probe: probeOf(1290, 2796) },
      planWith([card([{ text: QUOTE }])]),
    );
    expect(out.warnings).toEqual([
      {
        severity: 'warning',
        code: 'SOURCE_TEXT_NOT_FOUND',
        path: 'visuals[0].data.quotes[0]',
        message: 'could not find this quote in the screenshot, so it will show without a highlight',
        hint: NO_FINDER,
      },
    ]);
    expect(quotesOf(out.plan)[0]).toEqual({ text: QUOTE });
    expect(dataOf(out.plan)['imageSize']).toEqual({ width: 1290, height: 2796 });
  });

  it('asks for the exact sentence when the finder saw text but not the quote', async () => {
    const { broll } = finder(seen);
    const out = await prepareSourceCards(
      { files, probe: probeOf(1290, 2796), broll },
      planWith([card([{ text: 'nothing like this appears anywhere' }])]),
    );
    expect(out.warnings.map((w) => w.hint)).toEqual([
      'copy the sentence exactly as the page shows it, or pass boxes',
    ]);
  });

  it('asks for at least 3 words when a quote is too short to find', async () => {
    const { broll } = finder(seen);
    const out = await prepareSourceCards(
      { files, probe: probeOf(1290, 2796), broll },
      planWith([card([{ text: 'ten percent' }, { text: 'rose' }])]),
    );
    expect(out.warnings.map((w) => [w.code, w.path, w.hint])).toEqual([
      [
        'SOURCE_TEXT_NOT_FOUND',
        'visuals[0].data.quotes[0]',
        'quote at least 3 words, or pass boxes',
      ],
      [
        'SOURCE_TEXT_NOT_FOUND',
        'visuals[0].data.quotes[1]',
        'quote at least 3 words, or pass boxes',
      ],
    ]);
  });

  it('clamps a found box that runs past the right edge into the image', async () => {
    const wide = [{ ...seen[0], x: 0.3, width: 0.72 } as SeenTextLine];
    const out = await prepareSourceCards(
      { files, probe: probeOf(1290, 2796), broll: finder(wide).broll },
      planWith([card([{ text: QUOTE }])]),
    );
    const box = (quotesOf(out.plan)[0]?.boxes as { x: number; width: number }[])[0];
    expect(box?.x).toBeGreaterThan(0.3);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(1);
    expect(SourceCardSlots.safeParse(dataOf(out.plan)).success).toBe(true);
    expect(out.warnings).toEqual([]);
  });

  it('drops a box clamped to nothing and warns', async () => {
    const outside = [{ ...seen[0], x: 1, width: 0.5 } as SeenTextLine];
    const out = await prepareSourceCards(
      { files, probe: probeOf(1290, 2796), broll: finder(outside).broll },
      planWith([card([{ text: QUOTE }])]),
    );
    expect(quotesOf(out.plan)[0]).toEqual({ text: QUOTE });
    expect(out.warnings.map((w) => w.hint)).toEqual([
      'copy the sentence exactly as the page shows it, or pass boxes',
    ]);
  });

  it('treats a finder that throws as no finder', async () => {
    const broll: Pick<BrollLibrary, 'findText'> = {
      findText: () => Promise.reject(new Error('vision helper crashed')),
    };
    const out = await prepareSourceCards(
      { files, probe: probeOf(1290, 2796), broll },
      planWith([card([{ text: QUOTE }])]),
    );
    expect(quotesOf(out.plan)[0]).toEqual({ text: QUOTE });
    expect(out.warnings.map((w) => w.hint)).toEqual([NO_FINDER]);
  });

  it('leaves the visual unchanged when the probe fails', async () => {
    const probe: BrollProbe = {
      probe: () => Promise.resolve(err(engineError('BROLL_UNSUPPORTED', 'no'))),
    };
    const plan = planWith([card([{ text: QUOTE }])]);
    const out = await prepareSourceCards({ files, probe, broll: finder(seen).broll }, plan);
    expect(out.plan.visuals).toEqual(plan.visuals);
    expect(out.warnings).toEqual([]);
  });

  it('leaves other templates alone', async () => {
    const { broll, calls } = finder(seen);
    const plan = planWith([card([{ text: QUOTE }], 'stat-counter')]);
    const out = await prepareSourceCards({ files, probe: probeOf(1290, 2796), broll }, plan);
    expect(out.plan).toBe(plan);
    expect(calls).toHaveLength(0);
  });
});
