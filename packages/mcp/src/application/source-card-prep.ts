import type { EditPlan, PlanIssue, Visual } from '@reelsmith/schema';
import { SourceCardSlots, type FractionBox, type SourceCardData } from '@reelsmith/viz';
import { quoteBoxes, tooShortToFind } from '../domain/source-text-match.js';
import type { BrollLibrary, SeenTextLine } from '../ports/broll-library.port.js';
import type { BrollMedia, BrollProbe } from '../ports/broll-probe.port.js';
import type { FileInspector } from '../ports/work-store.port.js';

export interface SourceCardDeps {
  readonly files: FileInspector;
  readonly probe: BrollProbe;
  readonly broll?: Pick<BrollLibrary, 'findText'> | undefined;
}

export interface SourceCardsPrepared {
  readonly plan: EditPlan;
  readonly warnings: PlanIssue[];
}

/** Vision decodes at most this size; a taller page is read scaled down. */
const MAX_DECODE = { width: 4096, height: 16384 } as const;

const NOT_FOUND =
  'could not find this quote in the screenshot, so it will show without a highlight';
const NO_FINDER_HINT =
  "this computer cannot read the screenshot's text (Windows, Linux, or no Vision helper): pass boxes as 0–1 fractions of the screenshot around each quoted line";
const MISREAD_HINT = 'copy the sentence exactly as the page shows it, or pass boxes';
const SHORT_HINT = 'quote at least 3 words, or pass boxes';

type Seen = { readonly lines: readonly SeenTextLine[] } | 'no-finder';

/**
 * Source cards ready to render: each screenshot's pixel size from the probe, and the boxes of
 * every quote the agent left without them, found by reading the screenshot's text once. A quote
 * still without boxes gets a SOURCE_TEXT_NOT_FOUND warning. A card whose data does not parse, or
 * whose screenshot cannot be probed, stays as it was for the validator to report. The returned
 * plan is the one hashed and saved, so the same input gives the same planId.
 */
export async function prepareSourceCards(
  deps: SourceCardDeps,
  plan: EditPlan,
): Promise<SourceCardsPrepared> {
  const visuals = plan.visuals ?? [];
  if (!visuals.some((visual) => visual.template === 'source-card')) return { plan, warnings: [] };
  const prepared = await Promise.all(visuals.map((visual, at) => prepareOne(deps, visual, at)));
  return {
    plan: { ...plan, visuals: prepared.map((one) => one.visual) },
    warnings: prepared.flatMap((one) => one.warnings),
  };
}

async function prepareOne(
  deps: SourceCardDeps,
  visual: Visual,
  at: number,
): Promise<{ visual: Visual; warnings: PlanIssue[] }> {
  const unchanged = { visual, warnings: [] };
  if (visual.template !== 'source-card') return unchanged;
  const parsed = SourceCardSlots.safeParse(visual.data);
  if (!parsed.success) return unchanged;
  const media = await probeImage(deps, parsed.data.image);
  if (media === undefined) return unchanged;
  const imageSize = { width: media.width, height: media.height };
  const needBoxes = parsed.data.quotes.some((quote) => quote.boxes === undefined);
  const seen = needBoxes ? await seenText(deps.broll, media) : undefined;
  const quotes = parsed.data.quotes.map((quote) => withBoxes(quote, seen));
  const warnings = quotes.flatMap((quote, k) =>
    quote.boxes === undefined
      ? [notFound(`visuals[${String(at)}].data.quotes[${String(k)}]`, quote.text, seen)]
      : [],
  );
  return { visual: { ...visual, data: { ...visual.data, imageSize, quotes } }, warnings };
}

async function probeImage(deps: SourceCardDeps, path: string): Promise<BrollMedia | undefined> {
  const facts = await deps.files.inspect(path);
  if (!facts.ok) return undefined;
  const { realPath, sizeBytes, mtimeMs } = facts.value;
  const probed = await deps.probe.probe({ path: realPath, sizeBytes, mtimeMs });
  return probed.ok ? probed.value : undefined;
}

/** The screenshot's text lines, read once at a size Vision can decode. */
async function seenText(broll: SourceCardDeps['broll'], media: BrollMedia): Promise<Seen> {
  if (broll?.findText === undefined) return 'no-finder';
  const size = decodeSize(media);
  // A finder that throws could not look, the same as one that answers undefined.
  const frames = await broll.findText({ path: media.path, atMs: [0], size }).catch(() => undefined);
  return frames === undefined ? 'no-finder' : { lines: frames[0] ?? [] };
}

/** Scaled to fit MAX_DECODE, never up, rounded to even numbers. */
function decodeSize(image: { readonly width: number; readonly height: number }): {
  width: number;
  height: number;
} {
  const scale = Math.min(1, MAX_DECODE.width / image.width, MAX_DECODE.height / image.height);
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  return { width: even(image.width * scale), height: even(image.height * scale) };
}

type Quote = SourceCardData['quotes'][number];

function withBoxes(quote: Quote, seen: Seen | undefined): Quote {
  if (quote.boxes !== undefined || seen === undefined || seen === 'no-finder') return quote;
  const boxes = (quoteBoxes(quote.text, seen.lines) ?? []).flatMap(clampBox);
  return boxes.length === 0 ? quote : { ...quote, boxes };
}

/** A found box kept inside the image; none when nothing of it is left. */
function clampBox(box: FractionBox): FractionBox[] {
  const x = Math.min(1, Math.max(0, box.x));
  const y = Math.min(1, Math.max(0, box.y));
  const width = Math.min(box.x + box.width, 1) - x;
  const height = Math.min(box.y + box.height, 1) - y;
  return width > 0 && height > 0 ? [{ x, y, width, height }] : [];
}

/** Why a quote has no boxes: too short to look for, nothing could read the page, or a misread. */
function notFoundHint(text: string, seen: Seen | undefined): string {
  if (tooShortToFind(text)) return SHORT_HINT;
  return seen === 'no-finder' ? NO_FINDER_HINT : MISREAD_HINT;
}

function notFound(path: string, text: string, seen: Seen | undefined): PlanIssue {
  const hint = notFoundHint(text, seen);
  return { severity: 'warning', code: 'SOURCE_TEXT_NOT_FOUND', path, message: NOT_FOUND, hint };
}
