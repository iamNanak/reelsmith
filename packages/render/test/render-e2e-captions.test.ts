import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EditPlan } from '@reelsmith/schema';
import { afterAll, describe, expect, it } from 'vitest';
import { createRenderer } from '../src/create-renderer.js';
import { recordingSink, syntheticSource } from './fakes/fake-frames.js';
import { fixtureAnalysis, fixturePlan, STYLES_DIR } from './render-harness.js';

/** Style caption looks and Lottie text fit on the real engine (napi + CanvasKit). */
const CAPTIONS_DIR = fileURLToPath(new URL('./fixtures/captions-style/', import.meta.url));
const made: string[] = [];

function featuring(text: string, styleId = 'billboard-fixture'): EditPlan {
  const featured = [{ id: 'f-long', anchor: { startWord: 0, endWord: 0 }, text }];
  return { ...fixturePlan, style: { id: styleId, slots: { featured } } };
}

async function render(plan: EditPlan, stylesDir: string, frameCount = 21) {
  const sink = recordingSink();
  const result = await createRenderer({ stylesDir }).render({
    plan,
    analysis: fixtureAnalysis,
    source: syntheticSource({ frameCount }),
    sink,
  });
  if (!result.ok) throw new Error(result.error.message);
  const hash = createHash('sha256').update(sink.hashes.join('')).digest('hex');
  return { report: result.value, hash };
}

/** The captions fixture as style `neon`, with captions.json changed by `edit`. */
async function captionsVariant(edit: (json: Record<string, unknown>) => void) {
  const dir = await mkdtemp(join(tmpdir(), 'reelsmith-captions-'));
  made.push(dir);
  await cp(join(CAPTIONS_DIR, 'billboard-captions'), join(dir, 'neon'), { recursive: true });
  const path = join(dir, 'neon', 'captions.json');
  const json = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>;
  edit(json);
  await writeFile(path, JSON.stringify(json));
  return dir;
}

afterAll(async () => {
  await Promise.all(made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('Lottie slot text fit (real engine)', { timeout: 60_000 }, () => {
  it('shrinks "collaboration" into the card without a warning', async () => {
    const { report } = await render(featuring('collaboration'), STYLES_DIR);
    expect(report.issues).toEqual([]);
  });

  it('warns CUE_TEXT_OVERFLOW when even the floor size is too wide', async () => {
    const { report } = await render(featuring('collaborationcollabor'), STYLES_DIR);
    expect(report.issues.map((issue) => [issue.code, issue.severity, issue.path])).toEqual([
      ['CUE_TEXT_OVERFLOW', 'warning', 'style.slots.featured'],
    ]);
    expect(report.issues[0]?.message).toContain('collaborationcollabor');
  });
});

describe('style caption look (real engine)', { timeout: 60_000 }, () => {
  it('renders the captions.json fixture the same way twice', async () => {
    const plan = { ...fixturePlan, style: { ...fixturePlan.style, id: 'billboard-captions' } };
    const first = await render(plan, CAPTIONS_DIR);
    expect((await render(plan, CAPTIONS_DIR)).hash).toBe(first.hash);
    // Upper-case Noto Sans Bold lines of up to 18 characters are wider than the 820 px safe
    // box even at 77 px, so the layout moves words to a third line and warns.
    expect(first.report.issues.map((issue) => issue.code)).toEqual([
      'CAPTION_WORD_SPLIT',
      'CAPTION_WORD_SPLIT',
    ]);
    // A different look from the default style.
    expect((await render(fixturePlan, STYLES_DIR)).hash).not.toBe(first.hash);
  });

  it('draws a stroke of width 0 exactly like no stroke', async () => {
    const plan = { ...fixturePlan, style: { ...fixturePlan.style, id: 'neon' } };
    const zero = await captionsVariant((json) => {
      json.stroke = { color: '#000000', widthPx: 0 };
    });
    const none = await captionsVariant((json) => {
      delete json.stroke;
    });
    expect((await render(plan, zero)).hash).toBe((await render(plan, none)).hash);
  });
});
