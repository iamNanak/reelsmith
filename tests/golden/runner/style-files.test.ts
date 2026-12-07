// style:check's folder checks, on copies of render's billboard-fixture.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AnalysisSchema, EditPlanSchema } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { CheckResult } from '../harness/checks/check-result.js';
import { repoRoot } from '../../smoke/flow.js';
import { checkStyleFolder, checkStyleSlots, templateFonts } from '../../smoke/style-files.js';

const root = repoRoot(import.meta.dirname);
const fixture = join(root, 'packages/render/test/fixtures/static-style/billboard-fixture');
const examples = join(root, 'docs/examples');
const analysis = AnalysisSchema.parse(
  JSON.parse(readFileSync(join(examples, 'billboard-analysis.json'), 'utf8')),
);
const examplePlan = EditPlanSchema.parse(
  JSON.parse(readFileSync(join(examples, 'billboard-plan.json'), 'utf8')),
);
const plan = { ...examplePlan, style: { ...examplePlan.style, id: 'bb' } };

function copyStyle(): string {
  const stylesDir = mkdtempSync(join(tmpdir(), 'style-check-'));
  cpSync(fixture, join(stylesDir, 'bb'), { recursive: true });
  return stylesDir;
}

const byName = (checks: CheckResult[], name: string) => checks.find((c) => c.name === name);

describe('checkStyleFolder', () => {
  it('passes billboard-fixture, warning that its font falls back to Noto Sans', async () => {
    const checks = await checkStyleFolder(copyStyle(), 'bb');

    expect(byName(checks, 'files')?.status).toBe('pass');
    expect(byName(checks, 'fonts')).toMatchObject({ status: 'skip' });
    expect(checks.some((c) => c.status === 'fail')).toBe(false);
  });

  it('fails when fonts/ exists but a font the template names was removed', async () => {
    const stylesDir = copyStyle();
    mkdirSync(join(stylesDir, 'bb', 'fonts'));
    writeFileSync(join(stylesDir, 'bb', 'fonts', 'Other-Regular.ttf'), 'x');

    const checks = await checkStyleFolder(stylesDir, 'bb');

    expect(byName(checks, 'fonts')).toMatchObject({
      status: 'fail',
      detail: 'fonts/ is missing Anton-Regular.ttf named in template.json',
    });
  });

  it('passes the font when fonts/ has it', async () => {
    const stylesDir = copyStyle();
    mkdirSync(join(stylesDir, 'bb', 'fonts'));
    writeFileSync(join(stylesDir, 'bb', 'fonts', 'Anton-Regular.ttf'), 'x');

    expect(byName(await checkStyleFolder(stylesDir, 'bb'), 'fonts')?.status).toBe('pass');
  });

  it('fails a template that is not JSON, and captions.json that is not JSON', async () => {
    const stylesDir = copyStyle();
    writeFileSync(join(stylesDir, 'bb', 'captions.json'), '{ nope');
    expect(byName(await checkStyleFolder(stylesDir, 'bb'), 'captions.json')?.status).toBe('fail');

    writeFileSync(join(stylesDir, 'bb', 'template.json'), '{ nope');
    const checks = await checkStyleFolder(stylesDir, 'bb');
    expect(checks[0]).toMatchObject({ name: 'files', status: 'fail' });
    expect(checks[0]?.detail).toContain('TEMPLATE_INVALID');
  });

  it('fails a missing folder', async () => {
    expect((await checkStyleFolder(copyStyle(), 'nope'))[0]?.status).toBe('fail');
  });
});

describe('checkStyleSlots', () => {
  it('passes the fixture with a featured word', async () => {
    expect((await checkStyleSlots(copyStyle(), { plan, analysis })).status).toBe('pass');
  });

  it('fails naming the problem when the template lost its markers', async () => {
    const stylesDir = copyStyle();
    const file = join(stylesDir, 'bb', 'template.json');
    const template = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    writeFileSync(file, JSON.stringify({ ...template, markers: [] }));

    const result = await checkStyleSlots(stylesDir, { plan, analysis });

    expect(result.status).toBe('fail');
    expect(result.detail).toMatch(/^TEMPLATE_INVALID: .*marker/i);
  });
});

describe('templateFonts', () => {
  it('reads fonts.list[].fName', () => {
    expect(templateFonts({ fonts: { list: [{ fName: 'Anton-Regular' }, {}] } })).toEqual([
      'Anton-Regular',
    ]);
    expect(templateFonts(null)).toEqual([]);
  });
});
