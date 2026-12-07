import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AnalysisSchema, type Analysis } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { pinAnalysis, seedPinnedCache } from './pin.js';

const examples = join(import.meta.dirname, '../../../docs/examples');
const example = AnalysisSchema.parse(
  JSON.parse(readFileSync(join(examples, 'billboard-analysis.json'), 'utf8')),
);

function setup(masks: Analysis['masks']['person'] = 'ready') {
  const root = mkdtempSync(join(tmpdir(), 'golden-pin-'));
  const clipPath = join(root, 'clip.webm');
  writeFileSync(clipPath, 'clip bytes');
  const sha256 = createHash('sha256').update('clip bytes').digest('hex');
  const analysis = { ...example, media: { ...example.media, sha256 }, masks: { person: masks } };
  const expectedCase = join(root, 'expected', 'case');
  mkdirSync(expectedCase, { recursive: true });
  writeFileSync(join(expectedCase, 'analysis.json'), JSON.stringify(analysis));
  return { root, clipPath, expectedCase, home: join(root, 'home'), analysis };
}

describe('pinAnalysis', () => {
  it('points the approved analysis at the local clip and the new work folder', () => {
    const pinned = pinAnalysis(example, { clipPath: '/here/clip.webm', workDir: '/home/.work' });

    expect(pinned.media.path).toBe('/here/clip.webm');
    const stillsDir = join('/home/.work', example.id, 'stills');
    expect(pinned.stills.every((s) => s.path.startsWith(stillsDir))).toBe(true);
    expect(pinned.transcript).toEqual(example.transcript);
  });
});

describe('seedPinnedCache', () => {
  it('writes analysis.json with a fresh stamp and copies the person mask', async () => {
    const s = setup();
    writeFileSync(join(s.expectedCase, 'person-mask.mkv'), 'mask');

    const seeded = await seedPinnedCache({ ...s });

    expect(seeded).toEqual({ ok: true, value: s.analysis.id });
    const workCase = join(s.home, '.work', s.analysis.id);
    const stored = JSON.parse(readFileSync(join(workCase, 'analysis.json'), 'utf8')) as {
      analysis: Analysis;
      stamp: { sizeBytes: number };
    };
    expect(stored.analysis.media.path).toBe(s.clipPath);
    expect(stored.stamp.sizeBytes).toBe(10);
    expect(readFileSync(join(workCase, 'person-mask.mkv'), 'utf8')).toBe('mask');
  });

  it('fails when the mask is ready but the approved mask file is missing', async () => {
    const s = setup();

    const seeded = await seedPinnedCache({ ...s });

    expect(seeded.ok ? '' : seeded.error).toContain('person-mask.mkv');
  });

  it('needs no mask file when the approved analysis has none', async () => {
    const s = setup('unavailable');

    expect((await seedPinnedCache({ ...s })).ok).toBe(true);
  });

  it('refuses a local clip that is not the approved one', async () => {
    const s = setup('none');
    writeFileSync(s.clipPath, 'other bytes');

    const seeded = await seedPinnedCache({ ...s });

    expect(seeded.ok ? '' : seeded.error).toContain('is not the clip the approved analysis');
    expect(existsSync(join(s.home, '.work'))).toBe(false);
  });
});
