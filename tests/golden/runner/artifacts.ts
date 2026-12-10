// What a run keeps for each case in output/<run>/<clip>.<style>/: the files approve copies into
// expected/ (reel, render report, analysis, mask, stills) and the before/after comparisons.
import { existsSync } from 'node:fs';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { verdict, type CheckResult } from '../harness/checks/check-result.js';
import type { Reel } from '../../smoke/flow.js';
import { compareStill, grabStill } from './measure.js';
import { PINNED_FILES } from './pin.js';
import { brollStillTimes, stillTimes } from './still-times.js';

/** The files approve copies; stills/ is copied as a folder. */
export const APPROVED_FILES = ['reel.mp4', 'report.json', 'analysis.json', ...PINNED_FILES];

export async function saveArtifacts(reel: Reel, req: { caseDir: string; home: string }) {
  await mkdir(req.caseDir, { recursive: true });
  await copyFile(reel.outputPath, join(req.caseDir, 'reel.mp4'));
  const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
  if (reel.report !== undefined)
    await writeFile(join(req.caseDir, 'report.json'), json(reel.report));
  await writeFile(join(req.caseDir, 'analysis.json'), json(reel.analysis));
  const workCase = join(req.home, '.work', reel.analysis.id);
  for (const name of PINNED_FILES) {
    const from = join(workCase, name);
    if (existsSync(from)) await copyFile(from, join(req.caseDir, name));
  }
}

export interface StillsRequest {
  readonly caseId: string;
  readonly runDir: string;
  /** expected/<case>/reel.mp4; may not exist. */
  readonly expectedReel: string;
}

/** Stills of the new reel, and expected | new pairs when a reference exists. */
export async function makeStills(
  reel: Reel,
  req: StillsRequest,
): Promise<{ stills: string[]; problems: CheckResult[] }> {
  const caseDir = join(req.runDir, req.caseId);
  await mkdir(join(caseDir, 'stills'), { recursive: true });
  const compare = existsSync(req.expectedReel);
  if (compare) await mkdir(join(caseDir, 'compare'), { recursive: true });
  const stills: string[] = [];
  const errors: string[] = [];
  const times = [
    ...(reel.report === undefined ? [] : stillTimes(reel.report)),
    ...brollStillTimes(reel.plan, reel.analysis),
  ];
  for (const { name, atMs } of times) {
    const file = `${name}.jpg`;
    const grabbed = await grabStill({
      reel: reel.outputPath,
      atMs,
      out: join(caseDir, 'stills', file),
    });
    const out = join(caseDir, 'compare', file);
    const paired = compare
      ? await compareStill({ actual: reel.outputPath, expected: req.expectedReel, atMs, out })
      : grabbed;
    for (const result of [grabbed, paired]) if (!result.ok) errors.push(result.error);
    stills.push(`${req.caseId}/${compare ? 'compare' : 'stills'}/${file}`);
  }
  const problems =
    errors.length === 0 ? [] : [verdict('stills', { pass: false, detail: errors[0] ?? '' })];
  return { stills, problems };
}
