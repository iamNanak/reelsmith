// Approving a run: copy each case into expected/<clip>.<style>/ atomically and rewrite the lock.
// Files are copied into a staging folder first and only then swapped in with renames, so an
// interrupted approve never leaves half a case in expected/.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { err, ok, type Result } from '@reelsmith/schema';
import type { ClipReport } from '../harness/report.js';
import { APPROVED_FILES } from './artifacts.js';
import { hashTree, sha256File, writeLock } from './lock.js';

/** Checks that compare with the old reference; failing them is why one approves. */
const REFERENCE_CHECKS = new Set(['ssim', 'caption-drift']);

const RUN_NAME = /^\d{8}-\d{6}$/;

export function newestRun(outputDir: string): string | undefined {
  const runs = existsSync(outputDir) ? readdirSync(outputDir).filter((n) => RUN_NAME.test(n)) : [];
  const done = runs.filter((name) => existsSync(join(outputDir, name, 'report.json'))).sort();
  const newest = done.at(-1);
  return newest === undefined ? undefined : join(outputDir, newest);
}

/** Cases in the run (or just `clip`'s); refuses any case whose own checks failed. */
export function approvableCases(run: string, clip: string | undefined): Result<string[], string> {
  const report = JSON.parse(readFileSync(join(run, 'report.json'), 'utf8')) as {
    clips: ClipReport[];
  };
  const picked = report.clips.filter((c) => clip === undefined || c.clip.startsWith(`${clip}.`));
  if (picked.length === 0) return err(`no case for ${clip ?? 'any clip'} in ${run}`);
  for (const c of picked) {
    const failed = c.checks.find((k) => k.status === 'fail' && !REFERENCE_CHECKS.has(k.name));
    if (failed !== undefined)
      return err(`${c.clip} failed ${failed.name}; fix it and run again before approving`);
    if (!existsSync(join(run, c.clip, 'reel.mp4')))
      return err(`${c.clip} has no reel.mp4 in ${run}`);
  }
  return ok(picked.map((c) => c.clip));
}

/** The files approve copies from one case folder, relative to it. */
function caseFiles(caseDir: string): string[] {
  const stillsDir = join(caseDir, 'stills');
  const stills = existsSync(stillsDir)
    ? readdirSync(stillsDir)
        .sort()
        .map((n) => `stills/${n}`)
    : [];
  return [...APPROVED_FILES.filter((name) => existsSync(join(caseDir, name))), ...stills];
}

export interface FileChange {
  readonly file: string;
  readonly change: 'new' | 'changed' | 'same';
}

export async function diffCase(source: string, expectedCase: string): Promise<FileChange[]> {
  const changes: FileChange[] = [];
  for (const file of caseFiles(source)) {
    const old = join(expectedCase, file);
    if (!existsSync(old)) changes.push({ file, change: 'new' });
    else {
      const same = (await sha256File(old)) === (await sha256File(join(source, file)));
      changes.push({ file, change: same ? 'same' : 'changed' });
    }
  }
  return changes;
}

export interface ApproveRequest {
  readonly run: string;
  readonly expectedDir: string;
  readonly gitCommit: string;
  readonly now: Date;
  /** Injected in tests to simulate an interruption. */
  readonly copy?: (from: string, to: string) => Promise<void>;
}

async function stage(ids: readonly string[], req: ApproveRequest, staging: string) {
  const copy = req.copy ?? copyFile;
  for (const id of ids) {
    const files = caseFiles(join(req.run, id));
    await mkdir(join(staging, id, 'stills'), { recursive: true });
    for (const file of files) await copy(join(req.run, id, file), join(staging, id, file));
  }
}

/** Moves staged cases into expected/; the old folder goes back into staging and is deleted. */
export async function swapIn(
  ids: readonly string[],
  dirs: { staging: string; expectedDir: string },
) {
  for (const id of ids) {
    const target = join(dirs.expectedDir, id);
    if (existsSync(target)) await rename(target, join(dirs.staging, `${id}.old`));
    await rename(join(dirs.staging, id), target);
  }
}

export async function approveCases(ids: readonly string[], req: ApproveRequest): Promise<void> {
  await mkdir(req.expectedDir, { recursive: true });
  const staging = await mkdtemp(join(req.expectedDir, '.staging-'));
  try {
    await stage(ids, req, staging);
    await swapIn(ids, { staging, expectedDir: req.expectedDir });
    const files = await hashTree(req.expectedDir);
    const createdAt = req.now.toISOString();
    await writeLock(req.expectedDir, { version: 1, gitCommit: req.gitCommit, createdAt, files });
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
