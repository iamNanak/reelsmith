import { access } from 'node:fs/promises';
import { installCall } from '@reelsmith/platform';
import { checkPlanSlotAnchors } from '@reelsmith/render';
import { engineError, err, ok, type EngineError, type PlanIssue } from '@reelsmith/schema';
import type { AssetInstaller } from '../../ports/asset-installer.port.js';
import type {
  AssetCatalog,
  MusicLibrary,
  SlotValidator,
  StyleCatalog,
} from '../../ports/catalog.port.js';
import type { FrameGrabber } from '../../ports/frame-grabber.port.js';

/** An 18×32 grey JPEG (229 bytes), made with ffmpeg's `color` source. */
const TINY_JPEG_BASE64 =
  '/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYzLjI0LjEwMAD/2wBDAAg+Pkk+SVVVVVVVVWRdZGhoaGRkZGRoaGhwcHCDg4NwcHBoaHBwfHyDg4+Tj4eHg4eTk5ubm7q6srLZ2eD/////xABMAAEBAAAAAAAAAAAAAAAAAAAABgEBAQAAAAAAAAAAAAAAAAAAAAQQAQAAAAAAAAAAAAAAAAAAAAARAQAAAAAAAAAAAAAAAAAAAAD/wAARCAAgABIDASIAAhEAAxEA/9oADAMBAAIRAxEAPwCAAVpAAAAAAH//2Q==';

/** The one style the fake engine knows. */
export const FAKE_STYLE_ID = 'billboard';

function tinyJpeg(): Uint8Array {
  return Uint8Array.from(Buffer.from(TINY_JPEG_BASE64, 'base64'));
}

/** CLIP_NOT_FOUND when nothing is at `path`, as the real engine answers. */
export async function missingFile(path: string): Promise<EngineError | undefined> {
  try {
    await access(path);
    return undefined;
  } catch {
    return engineError('CLIP_NOT_FOUND', `There is no file at ${path}.`, 'Check the path.');
  }
}

/** Returns the same tiny JPEG for every requested moment of a file that exists. */
export function createFakeFrameGrabber(): FrameGrabber {
  return {
    grab: async (req) => {
      if (req.signal?.aborted === true) {
        return err(engineError('ABORTED', 'The frame grab was cancelled.'));
      }
      const missing = await missingFile(req.path);
      if (missing !== undefined) {
        return err(missing);
      }
      return ok(req.atMs.map((atMs) => ({ atMs, jpeg: tinyJpeg() })));
    },
  };
}

/**
 * The fake style's slots get render's anchor rules (words exist, ids unique, no overlaps, not
 * all cut), without a slot schema; any other style is STYLE_UNKNOWN, as render says.
 * B-roll: a probed video is BROLL_VIDEO_NOT_YET, as render says; nothing else is checked.
 */
export function createFakeSlotValidator(): SlotValidator {
  return {
    validate: (plan, analysis) =>
      Promise.resolve(
        plan.style.id === FAKE_STYLE_ID
          ? checkPlanSlotAnchors(plan, analysis)
          : [unknownStyle(plan.style.id)],
      ),
    validateBroll: (plan, _analysis, media) =>
      Promise.resolve(
        (plan.broll ?? []).flatMap((item, i): PlanIssue[] =>
          media[item.id]?.kind === 'video'
            ? [
                {
                  severity: 'error',
                  code: 'BROLL_VIDEO_NOT_YET',
                  path: `broll[${String(i)}].path`,
                  message: `B-roll "${item.id}" is a video clip; this version draws pictures only.`,
                  hint: 'Use a picture for now; video B-roll is coming.',
                },
              ]
            : [],
        ),
      ),
  };
}

export function unknownStyle(id: string): PlanIssue {
  return {
    severity: 'error',
    code: 'STYLE_UNKNOWN',
    path: 'style.id',
    message: `There is no style "${id}".`,
    hint: `Available styles: ${FAKE_STYLE_ID}.`,
  };
}

/** The fake style's planning guide (GUIDE.md), so replies that carry guides can be tested. */
export const FAKE_STYLE_GUIDE = '# Fake planning guide\n\nFeature the hook word first.\n';

/** The fake style's one hook card preset, so hook listing and swap fallbacks can be tested. */
export const FAKE_HOOK_PRESET = {
  id: 'pills',
  label: 'Pills (fake)',
  description: 'A plate behind each line',
  palettes: ['white', 'lime'],
  positions: ['upper', 'middle', 'top'],
  maxChars: 60,
  maxLines: 3,
  defaultMs: 3000,
  isDefault: true,
} as const;

export function createFakeStyleCatalog(): StyleCatalog {
  return {
    listStyles: () =>
      Promise.resolve([
        {
          id: FAKE_STYLE_ID,
          title: 'Billboard (fake)',
          slots: { type: 'object', properties: { featured: { type: 'array' } } },
          guide: FAKE_STYLE_GUIDE,
          captionPresets: [
            {
              id: 'classic',
              label: 'Classic',
              description: 'Two lines, bottom third',
              isDefault: true,
              translation: { sizePx: 62, charsPerLine: 22, maxLines: 2 },
            },
            {
              id: 'karaoke-box',
              label: 'Karaoke box',
              description: 'Boxed words',
              isDefault: false,
            },
          ],
          hookPresets: [FAKE_HOOK_PRESET],
          brollTransitions: [
            { id: 'fade', label: 'Fade', sound: 'none' },
            { id: 'slide', label: 'Slide', sound: 'whoosh' },
          ],
        },
      ]),
  };
}

const FAKE_TRACKS = [
  {
    id: 'lofi-warm-01',
    title: 'Warm lofi (fake)',
    moods: ['chill', 'lofi'],
    bpm: 85,
    firstBeatMs: 240,
    sizeBytes: 2e6,
  },
  {
    id: 'trailer-01',
    title: 'Big trailer (fake)',
    moods: ['cinematic'],
    bpm: 100,
    firstBeatMs: 0,
    sizeBytes: 4e6,
  },
];

/**
 * Two tracks. Whether each is installed comes from the (fake) asset store, so install_assets
 * on `music:trailer-01` shows up here as it does in real mode; without a store, only
 * lofi-warm-01 is installed.
 */
export function createFakeMusicLibrary(installer?: AssetInstaller): MusicLibrary {
  return {
    listTracks: async () => {
      const assets = (await installer?.list()) ?? [];
      const state = (id: string) => assets.find((asset) => asset.id === `music:${id}`)?.state;
      return FAKE_TRACKS.map((track) => {
        const known = state(track.id);
        const installed = known === undefined ? track.id === 'lofi-warm-01' : known !== 'available';
        return { ...track, durationMs: 60_000, installed };
      });
    },
    installCall: (ids) => installCall(ids.map((id) => `music:${id}`)),
  };
}

const FAKE_KIT: readonly (readonly [string, string, number, number])[] = [
  ['whoosh-1', 'whoosh', 424, 85],
  ['whoosh-2', 'whoosh', 397, 95],
  ['swoosh-1', 'swoosh', 301, 185],
  ['impact-1', 'impact', 271, 55],
  ['impact-2', 'impact', 548, 35],
  ['pop-1', 'pop', 113, 5],
  ['pop-2', 'pop', 92, 5],
  ['click-1', 'ui-click', 90, 5],
  ['ding-1', 'ding', 285, 5],
];
const FAKE_SOUNDS = [
  ...FAKE_KIT.map(([id, category, durationMs, peakAtMs]) => ({
    id,
    title: `${id} (fake)`,
    category,
    durationMs,
    peakAtMs,
  })),
  ...['whoosh', 'click', 'pop', 'ding'].map((id) => ({
    id,
    title: `${id} (fake, old id)`,
    category: id === 'click' ? 'ui-click' : id,
    aliasOf: `${id}-1`,
  })),
];

/** The same ids as encode's bundled assets, so plans in tool tests carry over to real mode. */
export function createFakeAssetCatalog(): AssetCatalog {
  return {
    listLuts: () =>
      Promise.resolve([
        { id: 'neutral', title: 'Neutral (identity)' },
        { id: 'warm', title: 'Mild warm' },
      ]),
    listSounds: () => Promise.resolve(FAKE_SOUNDS),
  };
}
