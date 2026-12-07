// Command-line options for golden:run and golden:approve.
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { err, ok, type Result } from '@reelsmith/schema';
import { goldenDir } from '../manifest.js';

export type RunMode = 'auto' | 'pinned' | 'fresh';

export interface RunOptions {
  readonly set: 'smoke' | 'all';
  readonly clip: string | undefined;
  readonly style: string | undefined;
  /** auto: pinned when an approved analysis exists, else fresh. */
  readonly mode: RunMode;
  readonly expectedDir: string;
  readonly outputDir: string;
}

const RUN_USAGE =
  'usage: pnpm golden:run [--set smoke|all] [--clip id] [--style id] [--pinned|--fresh] [--expected dir] [--out dir]';
const APPROVE_USAGE = 'usage: pnpm golden:approve [--clip id] [--run dir] [--expected dir] --yes';

const folders = {
  expected: { type: 'string' },
  out: { type: 'string' },
} as const;

function dirs(values: { expected?: string | undefined; out?: string | undefined }) {
  return {
    expectedDir: resolve(values.expected ?? join(goldenDir, 'expected')),
    outputDir: resolve(values.out ?? join(goldenDir, 'output')),
  };
}

function modeOf(values: { pinned?: boolean; fresh?: boolean }): RunMode | undefined {
  if (values.pinned === true && values.fresh === true) return undefined;
  if (values.pinned === true) return 'pinned';
  return values.fresh === true ? 'fresh' : 'auto';
}

function readRun(argv: readonly string[]): Result<RunOptions, string> {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      set: { type: 'string', default: 'smoke' },
      clip: { type: 'string' },
      style: { type: 'string' },
      pinned: { type: 'boolean' },
      fresh: { type: 'boolean' },
      ...folders,
    },
  });
  const mode = modeOf(values);
  if (mode === undefined) return err(`choose --pinned or --fresh, not both\n${RUN_USAGE}`);
  if (values.set !== 'smoke' && values.set !== 'all')
    return err(`--set is smoke or all, not "${values.set}"\n${RUN_USAGE}`);
  const { clip, style } = values;
  return ok({ set: values.set, clip, style, mode, ...dirs(values) });
}

export function parseRunArgs(argv: readonly string[]): Result<RunOptions, string> {
  try {
    return readRun(argv);
  } catch (error) {
    return err(`${error instanceof Error ? error.message : String(error)}\n${RUN_USAGE}`);
  }
}

export interface ApproveOptions {
  readonly clip: string | undefined;
  /** Without it, approve only prints what would change. */
  readonly yes: boolean;
  /** The run folder to approve; undefined = the newest one under outputDir. */
  readonly run: string | undefined;
  readonly expectedDir: string;
  readonly outputDir: string;
}

export function parseApproveArgs(argv: readonly string[]): Result<ApproveOptions, string> {
  try {
    const { values } = parseArgs({
      args: [...argv],
      options: {
        clip: { type: 'string' },
        yes: { type: 'boolean', default: false },
        run: { type: 'string' },
        ...folders,
      },
    });
    const run = values.run === undefined ? undefined : resolve(values.run);
    return ok({ clip: values.clip, yes: values.yes, run, ...dirs(values) });
  } catch (error) {
    return err(`${error instanceof Error ? error.message : String(error)}\n${APPROVE_USAGE}`);
  }
}

/** A sortable run folder name in UTC, e.g. 20261207-142233. */
export function runName(now: Date): string {
  const iso = now.toISOString().replace(/[-:]/g, '');
  return `${iso.slice(0, 8)}-${iso.slice(9, 15)}`;
}
