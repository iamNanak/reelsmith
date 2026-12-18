import { z } from 'zod';
import type { DisplayColor, DisplayItem } from './display-list.js';
import { packEmojis } from './emoji-assets.js';
import { emojiCode } from './emoji-moments.js';
import { currentIconName, hasIcon, iconNames } from './icons/lucide-icons.js';
import { iconItems } from './icons/icon-path.js';
import type { Box } from './safe-area.js';

/** A picture a visual can show: a Lucide icon or a Noto emoji from the installed pack. */
export type Glyph = { kind: 'icon'; name: string } | { kind: 'emoji'; code: string };

const MAX_LENGTH = 64;
const SUGGESTIONS = 3;
const BAD_PREFIX = 'glyph must be "icon:<name>" (find one with find_icon) or "emoji:<emoji>"';

/** Edit distance between two short strings. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
      next.push(Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, (row[j - 1] ?? 0) + cost));
    }
    row = next;
  }
  return row[b.length] ?? 0;
}

/**
 * Up to 3 current icon names: those containing the query (or inside it) first, then by edit
 * distance. An alias scores for its current name, so only current names are suggested.
 */
function closestIcons(query: string): string[] {
  const q = query.toLowerCase();
  const best = new Map<string, number>();
  for (const name of iconNames()) {
    const related = name.includes(q) || (q.includes(name) && name.length >= 4);
    const score = distance(q, name) - (related ? 100 : 0);
    const current = currentIconName(name) ?? name;
    if (score < (best.get(current) ?? Infinity)) best.set(current, score);
  }
  return [...best]
    .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
    .slice(0, SUGGESTIONS)
    .map(([name]) => name);
}

/** The pack's emoji as characters, for an error that says what is allowed. */
function packCharacters(): string {
  return packEmojis()
    .map((code) => String.fromCodePoint(...code.split('_').map((cp) => Number.parseInt(cp, 16))))
    .join(' ');
}

/** The glyph a string names, or undefined when it names none that exists. */
export function parseGlyph(value: string): Glyph | undefined {
  const text = value.trim();
  if (text.startsWith('icon:')) {
    const name = text.slice('icon:'.length);
    return hasIcon(name) ? { kind: 'icon', name } : undefined;
  }
  if (text.startsWith('emoji:')) {
    const code = emojiCode(text.slice('emoji:'.length));
    return code !== undefined && packEmojis().includes(code) ? { kind: 'emoji', code } : undefined;
  }
  return undefined;
}

/** Why a string is not a glyph, worded for the agent that wrote it. */
function whyNot(text: string): string {
  if (text.startsWith('icon:')) {
    const name = text.slice('icon:'.length);
    if (name.trim() === '') return BAD_PREFIX;
    return `no Lucide icon "${name}"; closest: ${closestIcons(name).join(', ')} (or call find_icon)`;
  }
  if (text.startsWith('emoji:')) {
    return `emoji "${text.slice('emoji:'.length)}" is not in the emoji pack; use one of: ${packCharacters()} (or an icon)`;
  }
  return BAD_PREFIX;
}

/** `icon:<lucide-kebab-name>` or `emoji:<emoji or code point hex>`, parsed to a Glyph. */
export const glyphSlot = z
  .string()
  .trim()
  .max(MAX_LENGTH)
  .transform((value, ctx): Glyph => {
    const glyph = parseGlyph(value);
    if (glyph === undefined) {
      ctx.addIssue({ code: 'custom', message: whyNot(value) });
      return z.NEVER;
    }
    return glyph;
  });

/** Display items for a glyph: icon paths, or one emoji image as a square centred in the box. */
export function glyphItems(
  glyph: Glyph,
  place: { box: Box; color: DisplayColor; opacity?: number },
): DisplayItem[] {
  if (glyph.kind === 'icon') return iconItems(glyph.name, place);
  const { box, opacity } = place;
  const side = Math.min(box.width, box.height);
  return [
    {
      kind: 'image',
      ref: `emoji:${glyph.code}`,
      x: box.x + (box.width - side) / 2,
      y: box.y + (box.height - side) / 2,
      width: side,
      height: side,
      ...(opacity === undefined ? {} : { opacity }),
    },
  ];
}
