import { resolveUserPath } from './resolve-user-path.js';

/** Settings read once at start-up from environment variables. */
export interface ServerConfig {
  /** Root folder: finished reels go here, working files under `<home>/.work`. */
  readonly home: string;
  /** How long a tool call waits for a job before returning a jobId to poll. */
  readonly waitMs: number;
  /** REELSMITH_FAKE=1: run with fake engines (no analyze/render/encode packages needed). */
  readonly fake: boolean;
  /** Problems found while reading the environment; logged, never fatal. */
  readonly warnings: readonly string[];
}

export const DEFAULT_WAIT_MS = 40_000;
/** Hosts time a call out at 60 s by default (D4); stay well under it. */
export const MAX_WAIT_MS = 55_000;

type Env = Readonly<Record<string, string | undefined>>;

/** Pure: reads REELSMITH_HOME, REELSMITH_WAIT_MS and REELSMITH_FAKE. */
export function readConfig(env: Env, homeDir: string): ServerConfig {
  const warnings: string[] = [];
  return {
    home: readHome(env['REELSMITH_HOME'], homeDir, warnings),
    waitMs: readWaitMs(env['REELSMITH_WAIT_MS'], warnings),
    fake: env['REELSMITH_FAKE'] === '1' || env['REELSMITH_FAKE'] === 'true',
    warnings,
  };
}

function readHome(value: string | undefined, homeDir: string, warnings: string[]): string {
  const fallback = `${homeDir.replace(/\/+$/, '')}/Movies/Reelsmith`;
  if (value === undefined || value.trim() === '') {
    return fallback;
  }
  const resolved = resolveUserPath(value, homeDir);
  if (resolved.ok) {
    return resolved.value;
  }
  warnings.push(`REELSMITH_HOME "${value}" ignored (${resolved.error.message}); using ${fallback}`);
  return fallback;
}

function readWaitMs(value: string | undefined, warnings: string[]): number {
  if (value === undefined || value.trim() === '') {
    return DEFAULT_WAIT_MS;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    warnings.push(
      `REELSMITH_WAIT_MS "${value}" is not a whole number of ms; using ${String(DEFAULT_WAIT_MS)}`,
    );
    return DEFAULT_WAIT_MS;
  }
  if (parsed > MAX_WAIT_MS) {
    warnings.push(`REELSMITH_WAIT_MS ${value} is above ${String(MAX_WAIT_MS)}; capped`);
    return MAX_WAIT_MS;
  }
  return parsed;
}
