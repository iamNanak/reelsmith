import { engineError, err, type EngineError, type Result } from '@reelsmith/schema';
import { classifyBrollMedia, type BrollMediaFacts } from '../domain/broll-media.js';
import { heicCacheName, isHeif } from '../domain/heif-sniff.js';
import { sipsArgs } from '../domain/sips-command.js';
import type { HostOs } from '../domain/toolchain.js';
import type { FileHead } from '../ports/file-head.port.js';
import type { ProcessRunner } from '../ports/process-runner.port.js';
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
const HEAD_BYTES = 32;

const heicUnsupported = (path: string): EngineError =>
  engineError(
    'BROLL_HEIC_UNSUPPORTED',
    `${path} is a HEIC picture, which this computer cannot open.`,
    'Save it as JPEG or PNG and use that file.',
  );

const unsupported = (path: string, detail: string): EngineError =>
  engineError(
    'BROLL_UNSUPPORTED',
    `B-roll file ${path} could not be read: ${detail}`,
    'Use a JPEG, PNG, WebP, GIF, MP4 or MOV file.',
  );

/** Converts a HEIC once with macOS `sips` into <workDir>/broll-cache/; later calls reuse it. */
async function convertHeic(
  deps: ProbeBrollDeps,
  req: BrollProbeRequest,
): Promise<Result<string, EngineError>> {
  const dir = `${req.workDir}/broll-cache`;
  const output = `${dir}/${heicCacheName(req.path, req.sizeBytes, req.mtimeMs)}`;
  if (await deps.fileHead.exists(output)) return { ok: true, value: output };
  const made = await deps.fileHead.makeDir(dir);
  if (!made.ok) return made;
  const options = req.signal === undefined ? {} : { signal: req.signal };
  const ran = await deps.runner.run({ file: SIPS, args: sipsArgs(req.path, output) }, options);
  if (!ran.ok) {
    const aborted = ran.error.kind === 'aborted';
    return err(
      aborted
        ? engineError('ABORTED', 'Stopped by request.')
        : unsupported(req.path, `sips failed (${ran.error.stderrTail.trim() || ran.error.kind})`),
    );
  }
  return { ok: true, value: output };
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
      : err(unsupported(req.path, probed.error.message));
  }
  return classifyBrollMedia(probed.value, path);
}
