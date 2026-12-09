// style:check's caption rules: text vs plate/pill contrast, and the caption font height bound.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { CheckResult } from '../harness/checks/check-result.js';
import { contrastRatio, fontExtentCheck } from '../../smoke/caption-checks.js';
import { repoRoot } from '../../smoke/flow.js';
import { checkStyleFolder } from '../../smoke/style-files.js';

const root = repoRoot(import.meta.dirname);
const MURAL = join(root, 'styles', 'mural');
const byName = (checks: CheckResult[], name: string) => checks.find((c) => c.name === name);

type Json = Record<string, unknown>;

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A copy of Mural whose captions.json has `presets.probe` set to `probe`. */
function muralWith(probe: Json): string {
  const stylesDir = mkdtempSync(join(tmpdir(), 'caption-check-'));
  made.push(stylesDir);
  cpSync(MURAL, join(stylesDir, 'mural'), { recursive: true });
  const file = join(stylesDir, 'mural', 'captions.json');
  const captions = JSON.parse(readFileSync(file, 'utf8')) as Json & { presets: Json };
  const presets = { ...captions.presets, probe: { label: 'Probe', ...probe } };
  writeFileSync(file, JSON.stringify({ ...captions, presets }));
  return stylesDir;
}

const DARK_TRANSLATION = { sizePx: 62, lineHeight: 1.2, gapPx: 14, maxLines: 2, uppercase: false };
const PLATE = { kind: 'box', shape: 'line', color: '#FFE14D', radiusPx: 18, padX: 24, padY: 6 };

describe('contrastRatio', () => {
  it('is the WCAG ratio: 21 for black on white, 1 for a colour on itself', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 6);
    expect(contrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 6);
    expect(contrastRatio('#FFE14D', '#FFE14D')).toBe(1);
    expect(contrastRatio('#111111', '#FFE14D')).toBeCloseTo(14.5, 1);
  });
});

describe('caption contrast', () => {
  it("passes Mural's shipped presets", async () => {
    const checks = await checkStyleFolder(join(root, 'styles'), 'mural');
    expect(byName(checks, 'caption contrast')?.status).toBe('pass');
    expect(checks.some((c) => c.status === 'fail')).toBe(false);
  });

  it('text equal to plate colour fails style:check', async () => {
    const stylesDir = muralWith({ color: '#FFE14D', treatment: PLATE });
    const check = byName(await checkStyleFolder(stylesDir, 'mural'), 'caption contrast');
    expect(check?.status).toBe('fail');
    expect(check?.detail).toContain('probe: color #FFE14D on plate #FFE14D is 1.00:1');
  });

  it('checks highlight, emphasis and karaoke upcoming colours on the plate', async () => {
    const stylesDir = muralWith({
      color: '#111111',
      highlightColor: '#D7263D',
      emphasisColor: '#FFFFFF',
      treatment: PLATE,
      highlight: { kind: 'karaoke', upcomingColor: '#FFE14E' },
    });
    const detail = byName(await checkStyleFolder(stylesDir, 'mural'), 'caption contrast')?.detail;
    expect(detail).toContain('probe: highlightColor #D7263D on plate #FFE14D is 3.81:1');
    expect(detail).toContain('probe: emphasisColor #FFFFFF on plate');
    expect(detail).toContain('probe: highlight.upcomingColor #FFE14E on plate');
    expect(detail).not.toContain('probe: color ');
  });

  it('fails a highlight colour that matches its box or keyword pill', async () => {
    const box = muralWith({ highlight: { kind: 'box', color: '#FFE14D' } });
    const pill = muralWith({ highlight: { kind: 'keyword', style: 'pill', color: '#FFE14D' } });
    for (const stylesDir of [box, pill]) {
      const check = byName(await checkStyleFolder(stylesDir, 'mural'), 'caption contrast');
      expect(check?.status).toBe('fail');
      expect(check?.detail).toContain('probe: highlightColor #FFE14D on pill #FFE14D is 1.00:1');
    }
  });

  it('blends see-through text over its plate before measuring', async () => {
    const faint = muralWith({ color: '#11111133', treatment: PLATE });
    const check = byName(await checkStyleFolder(faint, 'mural'), 'caption contrast');
    expect(check?.status).toBe('fail');
    expect(check?.detail).toContain('probe: color #11111133 on plate #FFE14D');
    // The probe would otherwise inherit Mural's white second line, which fails on a plate.
    const translation = { ...DARK_TRANSLATION, color: '#111111' };
    const solid = muralWith({
      color: '#111111FF',
      highlightColor: '#B3122E',
      treatment: PLATE,
      translation,
    });
    expect(byName(await checkStyleFolder(solid, 'mural'), 'caption contrast')?.status).toBe('pass');
  });

  it('ignores text with nothing behind it', async () => {
    const stylesDir = muralWith({ color: '#FFE14D', highlightColor: '#FFE14D' });
    const check = byName(await checkStyleFolder(stylesDir, 'mural'), 'caption contrast');
    expect(check?.status).toBe('pass');
  });
});

describe('caption font height', () => {
  it("passes Mural's Anton (1.51 em)", async () => {
    const check = byName(await checkStyleFolder(join(root, 'styles'), 'mural'), 'caption fonts');
    expect(check?.status).toBe('pass');
    expect(check?.detail).toContain('fonts/Anton-Regular.ttf 1.51 em');
  });

  it("measures a preset's own font too", async () => {
    const stylesDir = muralWith({ font: 'fonts/NotoSans-Bold.ttf' });
    const noto = join(root, 'packages/render/assets/fonts/NotoSans-Bold.ttf');
    cpSync(noto, join(stylesDir, 'mural', 'fonts', 'NotoSans-Bold.ttf'));
    const check = byName(await checkStyleFolder(stylesDir, 'mural'), 'caption fonts');
    expect(check?.status).toBe('pass');
    expect(check?.detail).toContain('fonts/NotoSans-Bold.ttf 1.36 em');
  });

  const metrics = (ascentEm: number, descentEm: number) => ({ ascentEm, descentEm });

  it('fails a font taller than 1.8 em, naming it and its measured height', () => {
    const fonts = [
      { font: 'fonts/Tall.ttf', metrics: metrics(1.45, 0.41) },
      { font: 'fonts/Anton-Regular.ttf', metrics: metrics(1.176, 0.329) },
    ];
    expect(fontExtentCheck(fonts)).toMatchObject({
      status: 'fail',
      detail: expect.stringContaining('fonts/Tall.ttf is 1.86 em tall') as unknown,
    });
    expect(fontExtentCheck(fonts.slice(1)).status).toBe('pass');
    expect(fontExtentCheck([{ font: 'fonts/Edge.ttf', metrics: metrics(1.5, 0.3) }]).status).toBe(
      'pass',
    );
  });

  it("fails an ascender above the band's 1.5 em even when the total fits", () => {
    const check = fontExtentCheck([{ font: 'fonts/High.ttf', metrics: metrics(1.6, 0.1) }]);
    expect(check.status).toBe('fail');
    expect(check.detail).toContain('fonts/High.ttf has a 1.60 em ascender');
  });

  it('fails a font whose metrics cannot be read', () => {
    const check = fontExtentCheck([{ font: 'fonts/Broken.ttf', metrics: undefined }]);
    expect(check).toMatchObject({ status: 'fail' });
    expect(check.detail).toContain('fonts/Broken.ttf');
  });
});
