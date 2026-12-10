import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { billboardExample } from '../../test/fixtures/billboard-example.js';
import { createRenderer } from '../create-renderer.js';
import { createFsStyleSource } from './fs-style-source.adapter.js';

const FIXTURES = fileURLToPath(new URL('../../test/fixtures/', import.meta.url));
const PLAIN = join(FIXTURES, 'static-style/billboard-fixture');
const PRESETS = join(FIXTURES, 'static-style/presets-fixture');
const WITH_CAPTIONS = join(FIXTURES, 'captions-style/billboard-captions');

const made: string[] = [];

/** A styles folder holding a copy of `from` as style `neon`, with `captions` written over. */
async function stylesWith(from: string, captions?: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'reelsmith-styles-'));
  made.push(dir);
  await cp(from, join(dir, 'neon'), { recursive: true });
  if (captions !== undefined) await writeFile(join(dir, 'neon', 'captions.json'), captions);
  return dir;
}

async function read(stylesDir: string) {
  return createFsStyleSource({ stylesDir }).readStyle('neon');
}

afterEach(async () => {
  await Promise.all(made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('fs style source: captions.json', () => {
  it('leaves captions out when the style has no captions.json', async () => {
    const style = await read(await stylesWith(PLAIN));
    expect(style.ok && 'captions' in style.value).toBe(false);
  });

  it('reads a valid captions.json into the look', async () => {
    const style = await read(await stylesWith(WITH_CAPTIONS));
    expect(style.ok && style.value.captions?.presets.get('default')?.design).toMatchObject({
      fontFamily: 'NotoSans-Bold',
      fontPx: 96,
      uppercase: true,
      stroke: { color: '#000000', widthPx: 6 },
    });
  });

  it('reads the pop highlight of the presets fixture', async () => {
    const style = await read(await stylesWith(PRESETS));
    const preset = style.ok ? style.value.captions?.presets.get('word-pop') : undefined;
    expect(preset?.design.highlight).toEqual({ kind: 'pop', scale: 1.15, ms: 180 });
  });

  it('reads the reveal highlight of the presets fixture', async () => {
    const style = await read(await stylesWith(PRESETS));
    const preset = style.ok ? style.value.captions?.presets.get('reveal') : undefined;
    expect(preset?.design.highlight).toEqual({ kind: 'reveal' });
  });

  it('reads the presets fixture: eight presets, two-lines by default', async () => {
    const style = await read(await stylesWith(PRESETS));
    const set = style.ok ? style.value.captions : undefined;
    expect(set?.defaultId).toBe('two-lines');
    expect([...(set?.presets.keys() ?? [])]).toEqual([
      'two-lines',
      'one-line',
      'word',
      'box-line',
      'karaoke-box',
      'keyword-pill',
      'word-pop',
      'reveal',
    ]);
    expect(set?.presets.get('word')?.design.lines).toEqual({ kind: 'word' });
    expect(set?.presets.get('one-line')?.design.lines).toEqual({
      kind: 'lines',
      max: 1,
      chars: 18,
    });
  });

  it('reads the karaoke highlight of the presets fixture', async () => {
    const style = await read(await stylesWith(PRESETS));
    const set = style.ok ? style.value.captions : undefined;
    expect(set?.presets.get('karaoke-box')?.design.highlight).toEqual({
      kind: 'karaoke',
      upcomingColor: '#6B5A10',
    });
  });

  it('reports captions.json that is not JSON as CAPTIONS_INVALID', async () => {
    const style = await read(await stylesWith(WITH_CAPTIONS, '{ "font": '));
    expect(style.ok ? undefined : style.error.code).toBe('CAPTIONS_INVALID');
  });

  it('reports a bad field as CAPTIONS_INVALID', async () => {
    const style = await read(await stylesWith(WITH_CAPTIONS, '{ "sizePx": 20 }'));
    expect(style.ok ? undefined : style.error.code).toBe('CAPTIONS_INVALID');
  });

  it('reports a caption font missing from fonts/ as FONT_MISSING', async () => {
    const captions = await readFile(join(WITH_CAPTIONS, 'captions.json'), 'utf8');
    const style = await read(await stylesWith(PLAIN, captions));
    expect(style.ok ? undefined : style.error.code).toBe('FONT_MISSING');
  });
});

describe('createRenderer: a broken captions.json is reported before any render', () => {
  it('lists the style with its problem, and validateStyleSlots reports it', async () => {
    const renderer = createRenderer({ stylesDir: await stylesWith(WITH_CAPTIONS, '[]') });
    const [listed] = await renderer.listStyles();
    expect(listed).toMatchObject({
      id: 'neon',
      slots: null,
      problem: { code: 'CAPTIONS_INVALID' },
    });
    const { plan, analysis } = billboardExample();
    const issues = await renderer.validateStyleSlots(
      { ...plan, style: { ...plan.style, id: 'neon' } },
      analysis,
    );
    expect(issues.map((issue) => [issue.code, issue.path])).toEqual([
      ['CAPTIONS_INVALID', 'style.id'],
    ]);
  });
});

describe('fs style source: GUIDE.md', () => {
  it('leaves the guide out when the style has no GUIDE.md', async () => {
    const style = await read(await stylesWith(PLAIN));
    expect(style.ok && 'guide' in style.value).toBe(false);
  });

  it('leaves the guide out when GUIDE.md is blank', async () => {
    const dir = await stylesWith(PLAIN);
    await writeFile(join(dir, 'neon', 'GUIDE.md'), '  \n');
    const style = await read(dir);
    expect(style.ok && 'guide' in style.value).toBe(false);
  });

  it('reads GUIDE.md and listStyles passes it on', async () => {
    const dir = await stylesWith(PLAIN);
    await writeFile(join(dir, 'neon', 'GUIDE.md'), '# Neon guide\nFeature the hook word.\n');
    const style = await read(dir);
    expect(style.ok && style.value.guide).toBe('# Neon guide\nFeature the hook word.\n');
    const [listed] = await createRenderer({ stylesDir: dir }).listStyles();
    expect(listed?.guide).toBe('# Neon guide\nFeature the hook word.\n');
  });
});

describe('fs style source: hooks.json', () => {
  it('loads a style without hooks.json exactly as before', async () => {
    const style = await read(await stylesWith(PLAIN));
    expect(style.ok && Object.keys(style.value).sort()).toEqual(['id', 'slotSchema', 'template']);
  });

  it('reads the stand-in pills preset and its Lottie from the presets fixture', async () => {
    const style = await read(await stylesWith(PRESETS));
    if (!style.ok) throw new Error(style.error.message);
    const { hooks, hookTemplates } = style.value;
    expect(hooks?.defaultPreset).toBe('pills');
    expect(hooks?.presets.pills).toMatchObject({
      file: 'hooks/pills.json',
      maxLines: 3,
      lineStepPx: 132,
      captionsDuringHook: 'hide',
      defaultPalette: 'white',
    });
    const pills = JSON.parse(await readFile(join(PRESETS, 'hooks/pills.json'), 'utf8')) as unknown;
    expect(hookTemplates).toEqual({ pills });
  });

  it('reports hooks.json that is not JSON as HOOKS_INVALID', async () => {
    const dir = await stylesWith(PRESETS);
    await writeFile(join(dir, 'neon', 'hooks.json'), '{ "presets": ');
    const style = await read(dir);
    expect(style.ok ? undefined : style.error.code).toBe('HOOKS_INVALID');
  });

  it('reports a bad hooks.json field as HOOKS_INVALID', async () => {
    const dir = await stylesWith(PRESETS);
    await writeFile(join(dir, 'neon', 'hooks.json'), '{ "defaultPreset": "x", "presets": {} }');
    const style = await read(dir);
    expect(style.ok ? undefined : style.error.code).toBe('HOOKS_INVALID');
  });

  it('reports a missing preset Lottie as TEMPLATE_INVALID', async () => {
    const dir = await stylesWith(PRESETS);
    await rm(join(dir, 'neon', 'hooks', 'pills.json'));
    const style = await read(dir);
    expect(style.ok ? undefined : style.error.code).toBe('TEMPLATE_INVALID');
    expect(style.ok ? undefined : style.error.message).toContain(
      'hooks/pills.json (hook preset "pills") unreadable',
    );
  });

  it('reports a preset Lottie without slot:line-1 as TEMPLATE_SLOT_MISSING', async () => {
    const dir = await stylesWith(PRESETS);
    const path = join(dir, 'neon', 'hooks', 'pills.json');
    const lottie = JSON.parse(await readFile(path, 'utf8')) as { layers: { nm: string }[] };
    lottie.layers = lottie.layers.filter((layer) => layer.nm !== 'slot:line-1');
    await writeFile(path, JSON.stringify(lottie));
    const style = await read(dir);
    expect(style.ok ? undefined : style.error.code).toBe('TEMPLATE_SLOT_MISSING');
  });
});

describe('fs style source: broll.json', () => {
  it('loads a style folder without broll.json exactly as before (no broll key)', async () => {
    const style = await read(await stylesWith(PLAIN));
    expect(style.ok && 'broll' in style.value).toBe(false);
  });

  it('reads a valid broll.json', async () => {
    const dir = await stylesWith(PLAIN);
    const json = {
      defaultTransition: 'none',
      transitions: {
        none: { label: 'None', durationMs: 0, minMs: 0, easing: [0, 0, 1, 1], sound: 'none' },
      },
      card: {
        boxes: { '9:16': { widthPx: 900, heightPx: 1100 } },
        radiusPx: 36,
        frame: { color: '#FFFFFF', widthPx: 8 },
        dimOpacity: 0.5,
      },
      overlay: { widthPx: 420, heightPx: 420, marginPx: 48, radiusPx: 28, align: 'right' },
      fit: { blurPx: 48, darken: 0.35 },
    };
    await writeFile(join(dir, 'neon', 'broll.json'), JSON.stringify(json));
    const style = await read(dir);
    expect(style.ok && style.value.broll?.defaultTransition).toBe('none');
  });

  it('fails readStyle with BROLL_STYLE_INVALID for a broken broll.json', async () => {
    const dir = await stylesWith(PLAIN);
    await writeFile(join(dir, 'neon', 'broll.json'), '{ "transitions": ');
    const style = await read(dir);
    expect(!style.ok && style.error.code).toBe('BROLL_STYLE_INVALID');
    await writeFile(join(dir, 'neon', 'broll.json'), '{}');
    const bad = await read(dir);
    expect(!bad.ok && bad.error.code).toBe('BROLL_STYLE_INVALID');
  });
});
