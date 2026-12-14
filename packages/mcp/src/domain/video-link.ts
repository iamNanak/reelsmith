import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';

export interface VideoLink {
  readonly videoId: string;
  /** The one URL yt-dlp is ever given: rebuilt from the ID, never the user's text. */
  readonly url: string;
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
/** "youtu.be:443/x" is a host and port, not a scheme called "youtu.be". */
const HOST_AND_PORT = /^[^/?#:]+:\d+(?:[/?#]|$)/;
const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
]);
/** `/embed/videoseries?list=` is a playlist; "videoseries" happens to be 11 letters. */
const NOT_IDS = new Set(['videoseries']);
const PATH_KINDS = new Set(['shorts', 'live', 'embed']);

/** The plain watch URL of one video: the only URL yt-dlp is given, and the one credited. */
export function watchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

function invalid(): EngineError {
  return engineError(
    'LINK_INVALID',
    'That does not look like a link.',
    'Paste the full link of a YouTube video, for example https://www.youtube.com/watch?v=dY7Gt90_O98.',
  );
}

function unsupported(): EngineError {
  return engineError(
    'LINK_UNSUPPORTED',
    'Only YouTube links work for now.',
    'Use a youtube.com or youtu.be video link, or point analyze at a clip on this computer.',
  );
}

function notAVideo(): EngineError {
  return engineError(
    'LINK_NOT_A_VIDEO',
    'That link is not a single video (it is a playlist, channel, search or an empty link).',
    'Open the one video you want and paste its own link (youtube.com/watch?v=… or youtu.be/…).',
  );
}

function parseUrl(raw: string): URL | undefined {
  const text = raw.trim();
  if (text === '' || /\s/.test(text)) return undefined;
  const withScheme = HAS_SCHEME.test(text) && !HOST_AND_PORT.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withScheme);
    return url.hostname.includes('.') || url.protocol !== 'https:' ? url : undefined;
  } catch {
    return undefined;
  }
}

function idFromPath(host: string, segments: readonly string[], url: URL): string | undefined {
  if (host === 'youtu.be') return segments[0];
  const [first, second] = segments;
  if (first === 'watch') return url.searchParams.get('v') ?? undefined;
  if (first !== undefined && PATH_KINDS.has(first)) return second;
  return undefined;
}

/** Checks a pasted link and rebuilds it as the plain watch URL of that one video. */
export function parseVideoLink(raw: string): Result<VideoLink, EngineError> {
  const url = parseUrl(raw);
  if (url === undefined) return err(invalid());
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return err(unsupported());
  const host = url.hostname.toLowerCase();
  if (host !== 'youtu.be' && !YOUTUBE_HOSTS.has(host)) return err(unsupported());
  const segments = url.pathname.split('/').filter((s) => s !== '');
  const videoId = idFromPath(host, segments, url);
  if (videoId === undefined || NOT_IDS.has(videoId) || !VIDEO_ID.test(videoId))
    return err(notAVideo());
  return ok({ videoId, url: watchUrl(videoId) });
}
