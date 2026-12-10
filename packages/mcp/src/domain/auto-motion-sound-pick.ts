/** A sound effect the pass may use (list_assets' sounds). */
export interface SoundOption {
  readonly id: string;
  readonly category?: string;
  /** Where the sound is loudest, ms from its start; it starts this much before its moment. */
  readonly peakAtMs?: number;
  /** An old id that plays the same file as this kit id; never picked, only recognised. */
  readonly aliasOf?: string;
}

/** Categories to fall back on when the kit has none of the one asked for. */
const FALLBACK: Readonly<Record<string, readonly string[]>> = {
  whoosh: ['whoosh', 'swoosh'],
  swoosh: ['swoosh', 'whoosh'],
  impact: ['impact', 'pop'],
  pop: ['pop', 'ui-click'],
};

/** Kit sounds by category, in index order; aliases and uncategorised sounds left out. */
export type SoundKit = ReadonlyMap<string, readonly SoundOption[]>;

export function soundKit(sounds: readonly SoundOption[]): SoundKit {
  const kit = new Map<string, SoundOption[]>();
  for (const sound of sounds) {
    if (sound.category === undefined || sound.aliasOf !== undefined) continue;
    kit.set(sound.category, [...(kit.get(sound.category) ?? []), sound]);
  }
  return kit;
}

/** The variants for a wanted category, or its fallback's; empty when the kit has neither. */
export function variantsFor(kit: SoundKit, category: string): readonly SoundOption[] {
  for (const option of FALLBACK[category] ?? [category]) {
    const found = kit.get(option);
    if (found !== undefined && found.length > 0) return found;
  }
  return [];
}

/** The file a sound id plays: an old alias and its kit id are the same sound. */
export function fileOf(id: string, sounds: readonly SoundOption[]): string {
  return sounds.find((sound) => sound.id === id)?.aliasOf ?? id;
}

/**
 * Round-robin through a category's variants, skipping the one the previous hit (in time) used,
 * so a row of hits never repeats the same file back to back.
 */
export class VariantRotation {
  private readonly next = new Map<string, number>();

  constructor(private readonly kit: SoundKit) {}

  pick(category: string, previousFile: string | undefined): SoundOption | undefined {
    const variants = variantsFor(this.kit, category);
    const key = variants[0]?.category ?? category;
    const start = this.next.get(key) ?? 0;
    for (let k = 0; k < variants.length; k += 1) {
      const option = variants[(start + k) % variants.length];
      if (option === undefined || (option.id === previousFile && variants.length > 1)) continue;
      this.next.set(key, (start + k + 1) % variants.length);
      return option;
    }
    return undefined;
  }
}
