import type { Canvas } from '@reelsmith/schema';

/** "/x/My Take.final.mov" (or "C:\\x\\My Take.final.mov") → "My Take.final.mp4". */
export function reelFileName(clipPath: string): string {
  const base = clipPath.split(/[\\/]/).at(-1) ?? 'reel';
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  return `${stem === '' ? 'reel' : stem}.mp4`;
}

/**
 * One file name per canvas: 9:16 keeps the plain name ("take1.mp4", as in Phase 1), every
 * other canvas adds its shape ("take1 16x9.mp4").
 */
export function reelFileNames(clipPath: string, canvases: readonly Canvas[]): string[] {
  const name = reelFileName(clipPath);
  const stem = name.slice(0, -'.mp4'.length);
  return canvases.map((canvas) =>
    canvas === '9:16' ? name : `${stem} ${canvas.replace(':', 'x')}.mp4`,
  );
}

/** The path reels of one clip are named after: "/x/talk.mov", "c12-87" → "/x/talk c12-87.mov". */
export function clipNamePath(sourcePath: string, clipId: string): string {
  const dot = sourcePath.lastIndexOf('.');
  const slash = Math.max(sourcePath.lastIndexOf('/'), sourcePath.lastIndexOf('\\'));
  return dot > slash + 1
    ? `${sourcePath.slice(0, dot)} ${clipId}${sourcePath.slice(dot)}`
    : `${sourcePath} ${clipId}`;
}

/** "take1.mp4", 3 → "take1 (3).mp4"; copy 1 is the name itself. */
export function withCopyNumber(fileName: string, copy: number): string {
  if (copy <= 1) {
    return fileName;
  }
  const dot = fileName.lastIndexOf('.');
  const stem = dot > 0 ? fileName.slice(0, dot) : fileName;
  const ext = dot > 0 ? fileName.slice(dot) : '';
  return `${stem} (${String(copy)})${ext}`;
}

/**
 * The plain name a re-render stepped past: ("/r/take1 (2).mp4", "take1.mp4") → "/r/take1.mp4";
 * undefined when the reel already has its plain name.
 */
export function plainReelPath(reelPath: string, fileName: string): string | undefined {
  const base = reelPath.split(/[\\/]/).at(-1) ?? '';
  return base === fileName ? undefined : reelPath.slice(0, -base.length) + fileName;
}

const SHARE_SUFFIX = ' share.mp4';

/** The share copy beside a reel: "/r/take1 (2).mp4" → "/r/take1 (2) share.mp4". */
export function sharePathFor(reelPath: string): string {
  const stem = reelPath.endsWith('.mp4') ? reelPath.slice(0, -'.mp4'.length) : reelPath;
  return `${stem}${SHARE_SUFFIX}`;
}

const COVER_SUFFIX = ' cover.jpg';

/** The cover image beside a reel: "/r/take1 (2).mp4" → "/r/take1 (2) cover.jpg". */
export function coverPathFor(reelPath: string): string {
  const stem = reelPath.endsWith('.mp4') ? reelPath.slice(0, -'.mp4'.length) : reelPath;
  return `${stem}${COVER_SUFFIX}`;
}

/**
 * The subtitle file beside a reel: "/r/take1 (2).mp4" → "/r/take1 (2).srt", and with a
 * translation language (`captions.translation.lang`, verbatim) "/r/take1 (2).en.srt".
 */
export function subtitlePathFor(reelPath: string, ext: 'srt' | 'vtt', lang?: string): string {
  const stem = reelPath.endsWith('.mp4') ? reelPath.slice(0, -'.mp4'.length) : reelPath;
  return lang === undefined ? `${stem}.${ext}` : `${stem}.${lang}.${ext}`;
}

/** The project export's files beside a reel: "/r/take1.mp4" → "/r/take1.fcpxml" and so on. */
export interface ProjectPaths {
  /** FCPXML 1.10 for Final Cut Pro and DaVinci Resolve. */
  readonly fcpxml: string;
  /** Premiere Pro XML (xmeml 4). */
  readonly xmeml: string;
  /** The graphics layer: ProRes 4444 with alpha. */
  readonly overlay: string;
}

const PROJECT_SUFFIXES = ['.fcpxml', ' premiere.xml', ' overlay.mov'] as const;

export function projectPathsFor(reelPath: string): ProjectPaths {
  const stem = reelPath.endsWith('.mp4') ? reelPath.slice(0, -'.mp4'.length) : reelPath;
  const [fcpxml, xmeml, overlay] = PROJECT_SUFFIXES.map((suffix) => `${stem}${suffix}`);
  return { fcpxml: fcpxml ?? '', xmeml: xmeml ?? '', overlay: overlay ?? '' };
}

/**
 * "take1.en.srt", "take1.pt-BR.vtt", "take1.hi-Latn.srt" → the stem "take1" (a language code as
 * `captions.translation.lang` allows: 2–3 letters, then subtags of 2–8 letters or digits).
 */
const SUBTITLE_NAME = /^(.+?)\.[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*\.(?:srt|vtt)$/;
const SUBTITLE_EXT = /^(.+)\.(?:srt|vtt)$/;

/**
 * Names in the reels folder that a new reel must not take: every file, every `.part` under its
 * final name, and for a share copy, a cover or a subtitle file its reel's name too, so a new reel never
 * lands beside an old share copy ("take1.mp4" next to someone else's "take1 share.mp4").
 */
export function takenReelNames(listing: readonly string[]): Set<string> {
  return new Set(
    listing.flatMap((name) => {
      const final = name.replace(/\.part$/, '');
      return [name, final, ...reelNameOf(final)];
    }),
  );
}

/** The reel a share copy, subtitle or project file belongs to ("take1 share.mp4" → "take1.mp4"). */
function reelNameOf(final: string): string[] {
  const suffix = [SHARE_SUFFIX, ...PROJECT_SUFFIXES].find((end) => final.endsWith(end));
  if (suffix !== undefined) {
    return [`${final.slice(0, -suffix.length)}.mp4`];
  }
  if (final.endsWith(COVER_SUFFIX)) {
    return [`${final.slice(0, -COVER_SUFFIX.length)}.mp4`];
  }
  // "x.cut.srt" belongs to "x.cut.mp4", or to "x.mp4" when ".cut" is a language code.
  const whole = SUBTITLE_EXT.exec(final)?.[1];
  const noLang = SUBTITLE_NAME.exec(final)?.[1];
  return [whole, noLang].filter((stem) => stem !== undefined).map((stem) => `${stem}.mp4`);
}

/** Plan ids are "pl-" plus the first 16 hex characters of the plan's content hash. */
export function planIdFromHash(hash: string): string {
  return `pl-${hash.slice(0, 16)}`;
}

/** At most one progress notification per second; the final 100 % always goes out. */
export function shouldSendProgress(
  last: { readonly atMs: number; readonly percent: number } | undefined,
  next: { readonly atMs: number; readonly percent: number },
): boolean {
  if (last === undefined || next.percent >= 100) {
    return last?.percent !== next.percent;
  }
  return next.atMs - last.atMs >= 1_000 && next.percent !== last.percent;
}
