import { ENTRANCE_NAMES, type EntranceName } from './entrances.js';

/** The reel-wide way data visuals enter, set once in the style slots (`motion.family`). */
export type MotionFamily = 'pop' | 'slide' | 'type';

const FAMILY_ENTRANCE = {
  pop: 'pop',
  slide: 'slide-up',
  type: 'type',
} as const satisfies Record<MotionFamily, EntranceName>;

/** The named entrance a motion family uses. */
export function familyEntrance(family: MotionFamily): EntranceName {
  return FAMILY_ENTRANCE[family];
}

function isEntranceName(value: unknown): value is EntranceName {
  return typeof value === 'string' && (ENTRANCE_NAMES as readonly string[]).includes(value);
}

/**
 * The entrance one visual uses: its own `data.entrance` when that is a known entrance name,
 * else its reel's family, else undefined (today's gentle rise and fade, untouched).
 */
export function entranceFor(request: {
  readonly family?: MotionFamily;
  readonly data: Readonly<Record<string, unknown>>;
}): EntranceName | undefined {
  const own = request.data['entrance'];
  if (isEntranceName(own)) return own;
  return request.family === undefined ? undefined : familyEntrance(request.family);
}
