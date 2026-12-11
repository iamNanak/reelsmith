import { joinPath, resolveUserPath } from './resolve-user-path.js';

/** Settings read once at start-up from environment variables. */
export interface ServerConfig {
  /** Root folder: finished reels go here, working files under `<home>/.work`. */
  readonly home: string;
  /** How long a tool call waits for a job before returning a jobId to poll. */
  readonly waitMs: number;
  /** REELSMITH_FAKE=1: run with fake engines (no analyze/render/encode packages needed). */
  readonly fake: boolean;
  /** REELSMITH_FAKE_STEP_MS: pause per fake progress step (20 steps per fake render). */
  readonly fakeStepMs: number;
  /** REELSMITH_BROLL_DIR: the user's own B-roll pictures; default `<home>/B-roll`. */
  readonly brollDir: string;
  /** REELSMITH_BROLL_WEB=0 turns off CC0 picture search on the web (Openverse). */
  readonly brollWeb: boolean;
  /** Problems found while reading the environment; logged, never fatal. */
  readonly warnings: readonly string[];
}

export const DEFAULT_WAIT_MS = 40_000;
/** Hosts time a call out at 60 s by default (D4); stay well under it. */
export const MAX_WAIT_MS = 55_000;
const DEFAULT_FAKE_STEP_MS = 100;
/** 20 steps × 60 s: fake renders up to 20 minutes, for host timeout checks (D4). */
const MAX_FAKE_STEP_MS = 60_000;

type Env = Readonly<Record<string, string | undefined>>;

/**
 * Pure: reads REELSMITH_HOME, REELSMITH_WAIT_MS, REELSMITH_FAKE and REELSMITH_FAKE_STEP_MS.
 * `platform` (process.platform) picks the default home folder; it defaults to macOS.
 */
export function readConfig(env: Env, homeDir: string, platform = 'darwin'): ServerConfig {
  const warnings: string[] = [];
  const home = readHome({ value: env['REELSMITH_HOME'], homeDir, platform }, warnings);
  return {
    home,
    waitMs: readMs(
      { name: 'REELSMITH_WAIT_MS', env, fallback: DEFAULT_WAIT_MS, max: MAX_WAIT_MS },
      warnings,
    ),
    fake: env['REELSMITH_FAKE'] === '1' || env['REELSMITH_FAKE'] === 'true',
    fakeStepMs: readMs(
      {
        name: 'REELSMITH_FAKE_STEP_MS',
        env,
        fallback: DEFAULT_FAKE_STEP_MS,
        max: MAX_FAKE_STEP_MS,
      },
      warnings,
    ),
    ...readBroll(env, { home, homeDir }, warnings),
    warnings,
  };
}

function readBroll(env: Env, at: { home: string; homeDir: string }, warnings: string[]) {
  const fallback = joinPath(at.home, 'B-roll');
  const value = env['REELSMITH_BROLL_DIR'];
  const resolved =
    value === undefined || value.trim() === '' ? undefined : resolveUserPath(value, at.homeDir);
  if (resolved !== undefined && !resolved.ok) {
    warnings.push(
      `REELSMITH_BROLL_DIR "${String(value)}" ignored (${resolved.error.message}); using ${fallback}`,
    );
  }
  const web = (env['REELSMITH_BROLL_WEB'] ?? '').trim().toLowerCase();
  return {
    brollDir: resolved?.ok === true ? resolved.value : fallback,
    brollWeb: web !== '0' && web !== 'false' && web !== 'off',
  };
}

/** The OS's own video folder: ~/Movies on macOS, ~/Videos (Windows' "Videos", XDG) elsewhere. */
export function defaultHome(homeDir: string, platform: string): string {
  return joinPath(homeDir, platform === 'darwin' ? 'Movies' : 'Videos', 'Reelsmith');
}

interface HomeInput {
  readonly value: string | undefined;
  readonly homeDir: string;
  readonly platform: string;
}

function readHome(input: HomeInput, warnings: string[]): string {
  const { value, homeDir } = input;
  const fallback = defaultHome(homeDir, input.platform);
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

interface MsSetting {
  readonly name: string;
  readonly env: Env;
  readonly fallback: number;
  readonly max: number;
}

function readMs(setting: MsSetting, warnings: string[]): number {
  const { name, fallback, max } = setting;
  const value = setting.env[name];
  if (value === undefined || value.trim() === '') {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    warnings.push(`${name} "${value}" is not a whole number of ms; using ${String(fallback)}`);
    return fallback;
  }
  if (parsed > max) {
    warnings.push(`${name} ${value} is above ${String(max)}; capped`);
    return max;
  }
  return parsed;
}
