import { randomBytes } from 'node:crypto';
import { basename } from 'node:path';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import {
  brollUnsupported,
  classifyBrollMedia,
  type BrollMediaFacts,
} from '../domain/broll-media.js';
import { jpegOrientation, pngOrientation } from '../domain/exif-orientation.js';
import { filesToPrune } from '../domain/cache-prune.js';
import { heicCacheName, isHeif } from '../domain/heif-sniff.js';
import { sipsArgs, sipsUprightArgs } from '../domain/sips-command.js';
import type { HostOs } from '../domain/toolchain.js';
import type { FileHead } from '../ports/file-head.port.js';
import type { ProcessError, ProcessRunner } from '../ports/process-runner.port.js';
import type { SourceProbe } from '../ports/source-probe.port.js';

export interface BrollProbeRequest {
  /** Real path. */
  readonly path: string;
  readonly sizeBytes: number;
  readonly mtimeMs: number;
  readonly workDir: string;
  readonly signal?: AbortSignal;
}

export interface ProbeBrollDeps {
  readonly runner: ProcessRunner;
  readonly probe: SourceProbe;
  readonly fileHead: FileHead;
  readonly os: HostOs;
}

const SIPS = '/usr/bin/sips';
/** Enough for the HEIF brand and a JPEG's Exif segment (it sits among the first markers). */
const HEAD_BYTES = 64 * 1024;

const heicUnsupported = (path: string): EngineError =>
  engineError(
    'BROLL_HEIC_UNSUPPORTED',
    `${path} is a HEIC picture, which this computer cannot open.`,
    'Save it as JPEG or PNG and use that file.',
  );

interface SipsRuns {
  readonly args: readonly string[][];
  readonly signal: AbortSignal | undefined;
}

/** Runs sips once per argument list, stopping at the first failure. */
async function runSips(deps: ProbeBrollDeps, runs: SipsRuns): Promise<Result<true, ProcessError>> {
  const options = runs.signal === undefined ? {} : { signal: runs.signal };
  for (const args of runs.args) {
    const ran = await deps.runner.run({ file: SIPS, args }, options);
    if (!ran.ok) return ran;
  }
  return ok(true);
}

/** Bakes the orientation sips kept as PNG metadata into the pixels (see sipsUprightArgs). */
async function turnUpright(
  deps: ProbeBrollDeps,
  file: { readonly part: string; readonly signal: AbortSignal | undefined },
): Promise<Result<true, ProcessError>> {
  const head = await deps.fileHead.readHead(file.part, HEAD_BYTES);
  const orientation = head.ok ? pngOrientation(head.value) : undefined;
  if (orientation === undefined) return ok(true);
  return runSips(deps, { args: sipsUprightArgs(orientation, file.part), signal: file.signal });
}

/**
 * Trims the conversion cache in the background. Nothing here is awaited by the probe and
 * every failure is ignored: cleanup must never fail or slow a probe.
 */
function pruneCache(deps: ProbeBrollDeps, dir: string, keep: string): void {
  void (async () => {
    const listed = await deps.fileHead.list(dir);
    if (!listed.ok) return;
    for (const name of filesToPrune(listed.value, keep, Date.now())) {
      await deps.fileHead.remove(`${dir}/${name}`);
    }
  })().catch(() => undefined);
}

/** Converts a HEIC once with macOS `sips` into <workDir>/broll-cache/; later calls reuse it. */
async function convertHeic(
  deps: ProbeBrollDeps,
  req: BrollProbeRequest,
): Promise<Result<string, EngineError>> {
  const dir = `${req.workDir}/broll-cache`;
  const output = `${dir}/${heicCacheName(req.path, req.sizeBytes, req.mtimeMs)}`;
  if (await deps.fileHead.exists(output)) {
    await deps.fileHead.touch(output);
    pruneCache(deps, dir, basename(output));
    return ok(output);
  }
  const made = await deps.fileHead.makeDir(dir);
  if (!made.ok) return made;
  // sips writes a `.part` file that is renamed only on success, so a killed run never
  // leaves a truncated PNG that a later call would reuse. The process id and a random suffix
  // keep two jobs converting the same new HEIC at once off each other's file.
  const part = `${output}.${String(process.pid)}-${randomBytes(4).toString('hex')}.part`;
  const ran = await runSips(deps, { args: [sipsArgs(req.path, part)], signal: req.signal });
  const upright = ran.ok ? await turnUpright(deps, { part, signal: req.signal }) : ran;
  if (!upright.ok) {
    await deps.fileHead.remove(part);
    return err(sipsFailure(req.path, upright.error));
  }
  const moved = await deps.fileHead.rename(part, output);
  if (!moved.ok) await deps.fileHead.remove(part);
  if (!moved.ok) return moved;
  pruneCache(deps, dir, basename(output));
  return ok(output);
}

function sipsFailure(path: string, error: ProcessError): EngineError {
  if (error.kind === 'aborted') return engineError('ABORTED', 'Stopped by request.');
  return brollUnsupported(
    path,
    `could not be converted by sips (${error.stderrTail.trim() || error.kind})`,
  );
}

/** Describes one B-roll file: an image, or a video with its length. HEIC → PNG on macOS. */
export async function probeBroll(
  deps: ProbeBrollDeps,
  req: BrollProbeRequest,
): Promise<Result<BrollMediaFacts, EngineError>> {
  const head = await deps.fileHead.readHead(req.path, HEAD_BYTES);
  if (!head.ok) return head;
  let path = req.path;
  if (isHeif(head.value)) {
    if (deps.os !== 'darwin') return err(heicUnsupported(req.path));
    const converted = await convertHeic(deps, req);
    if (!converted.ok) return converted;
    path = converted.value;
  }
  const probed = await deps.probe.probe(path, req.signal);
  if (!probed.ok) {
    return probed.error.code === 'ABORTED'
      ? probed
      : err(brollUnsupported(req.path, `could not be read (${probed.error.message})`));
  }
  // A JPEG's EXIF orientation is applied by the decoder, so the probe reports that upright
  // size; a converted HEIC is already upright (turnUpright).
  const orientation = path === req.path ? jpegOrientation(head.value) : undefined;
  return classifyBrollMedia(probed.value, { path, orientation });
}
