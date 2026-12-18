import { icons } from 'lucide';
import type { IconNode as LucideIconNode } from 'lucide';
import tagIndex from './lucide-tags.json' with { type: 'json' };

/**
 * Lucide icons (ISC, see LICENSE-lucide.txt) by their kebab name, as on lucide.dev. Shapes come
 * from the `lucide` package; search words come from the lucide-static tag index, refreshed by
 * scripts/lucide-tags.mjs.
 */

/** One icon's SVG elements in its 24x24 viewBox: [tag, attributes]. */
export type IconNode = readonly (readonly [tag: string, attrs: Readonly<Record<string, string>>])[];

const shapes: Readonly<Record<string, LucideIconNode | undefined>> = icons;
const tags: Readonly<Record<string, readonly string[] | undefined>> = tagIndex;

/** `a-arrow-down` -> `AArrowDown`, `dice-1` -> `Dice1`: the key in lucide's `icons`. */
function lucideKey(name: string): string {
  return name
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

/** Only real kebab names: the PascalCase key itself must not match. */
function shapeOf(name: string): LucideIconNode | undefined {
  if (name !== name.toLowerCase()) return undefined;
  return Object.hasOwn(shapes, lucideKey(name)) ? shapes[lucideKey(name)] : undefined;
}

/** `AArrowDown` -> `a-arrow-down`, `Dice1` -> `dice-1`; only kept when it maps back to the key. */
function kebabOf(key: string): string | undefined {
  const kebab = key
    .replace(/([a-z])([A-Z0-9])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .replace(/([0-9])([A-Z])/g, '$1-$2')
    .toLowerCase();
  return lucideKey(kebab) === key ? kebab : undefined;
}

interface NameIndex {
  readonly names: readonly string[];
  /** name -> one id per distinct shape (aliases share it). */
  readonly shapeIds: ReadonlyMap<string, string>;
  /** name -> search tags, taken from whichever name of the shape is in the tag index. */
  readonly tagsOf: ReadonlyMap<string, readonly string[]>;
}

/** Lucide's names grouped by shape (an alias is the same array as its canonical icon). */
function groupByShape(): Map<LucideIconNode, string[]> {
  const groups = new Map<LucideIconNode, string[]>();
  const add = (shape: LucideIconNode | undefined, name: string | undefined): void => {
    if (shape === undefined || name === undefined) return;
    const group = groups.get(shape) ?? [];
    if (!group.includes(name)) groups.set(shape, [...group, name]);
  };
  for (const [key, shape] of Object.entries(shapes)) add(shape, kebabOf(key));
  for (const name of Object.keys(tags)) add(shapeOf(name), name);
  return groups;
}

function buildIndex(): NameIndex {
  const shapeIds = new Map<string, string>();
  const tagsOf = new Map<string, readonly string[]>();
  for (const group of groupByShape().values()) {
    const named = group.find((name) => Object.hasOwn(tags, name));
    const found = named === undefined ? [] : (tags[named] ?? []);
    for (const name of group) {
      shapeIds.set(name, named ?? group[0] ?? name);
      tagsOf.set(name, found);
    }
  }
  return { names: [...shapeIds.keys()].sort(), shapeIds, tagsOf };
}

let index: NameIndex | undefined;

function nameIndex(): NameIndex {
  index ??= buildIndex();
  return index;
}

/**
 * Every Lucide name with a shape, sorted, aliases included (`home` and `house`). Names that
 * share a shape have the same `currentIconName`; search dedupes on it.
 */
export function iconNames(): readonly string[] {
  return nameIndex().names;
}

export function hasIcon(name: string): boolean {
  return nameIndex().shapeIds.has(name);
}

/**
 * The current name of an icon, the one in the tag index: `home` gives `house`. Lucide drops
 * aliases in later majors, so suggest this name; `hasIcon` still accepts the alias.
 */
export function currentIconName(name: string): string | undefined {
  return nameIndex().shapeIds.get(name);
}

/** Search words for the icon (shared by its aliases); empty when it has none or is unknown. */
export function iconTags(name: string): readonly string[] {
  return nameIndex().tagsOf.get(name) ?? [];
}

/** The icon's SVG elements with every attribute as a string, or undefined when unknown. */
export function iconNode(name: string): IconNode | undefined {
  const shape = shapeOf(name);
  if (shape === undefined) return undefined;
  return shape.map(([tag, attrs]) => {
    const strings: Record<string, string> = {};
    for (const [key, value] of Object.entries(attrs)) {
      if (value !== undefined) strings[key] = String(value);
    }
    return [tag, strings] as const;
  });
}
