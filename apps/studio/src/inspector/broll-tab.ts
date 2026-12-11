// B-roll: the director (plan → approve → get → place → check) first, then the quick ways to put
// one picture on the selected words: a receipt from a link, your own folder, free stock photos.
import { section } from '../ui/dom.js';
import type { InspectorCtx } from './context.js';
import { planSection } from './broll-director.js';
import { checkSection } from './broll-check.js';
import { footageSection } from './broll-footage.js';
import { folderSection, stockSection } from './broll-library.js';
import { sourceSection } from './broll-place.js';
import { receiptSection } from './broll-receipt.js';
import { more } from './panel-kit.js';

export function brollTab(ctx: InspectorCtx): HTMLElement[] {
  const source = sourceSection(ctx);
  return [
    section('1 · Plan B-roll', planSection(ctx)),
    source.length === 0 ? null : section('2 · Get and place', source),
    section('3 · Check', checkSection(ctx)),
    section('My footage', [more('Shots in my footage', footageSection(ctx))]),
    section('Add one on the selected words', [
      more('Receipt from a link', receiptSection(ctx)),
      more('My B-roll folder', folderSection(ctx)),
      more('Free stock photos (CC0)', stockSection(ctx)),
    ]),
  ].filter((n): n is HTMLElement => n !== null);
}
