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

let names: readonly string[] | undefined;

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

/** Every icon name that has both a shape and search tags, sorted. */
export function iconNames(): readonly string[] {
  names ??= Object.keys(tags)
    .filter((name) => shapeOf(name) !== undefined)
    .sort();
  return names;
}

export function hasIcon(name: string): boolean {
  return Object.hasOwn(tags, name) && shapeOf(name) !== undefined;
}

/** Search words for the icon; empty for an unknown name. */
export function iconTags(name: string): readonly string[] {
  return Object.hasOwn(tags, name) ? (tags[name] ?? []) : [];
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
