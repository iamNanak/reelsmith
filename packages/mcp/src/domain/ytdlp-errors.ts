import { engineError, type EngineError } from '@reelsmith/schema';

const UPDATE_COMMANDS = 'brew upgrade yt-dlp, pip install -U yt-dlp, or yt-dlp -U';
const FALLBACK_HINT_CHARS = 400;

/** Same install wording as the B-roll downloader: yt-dlp builds carry GPL parts, so we never ship it. */
export function downloaderMissing(): EngineError {
  return engineError(
    'DOWNLOADER_MISSING',
    'yt-dlp is not installed, and Reelsmith does not ship it (its builds include GPL parts).',
    'Ask the user to install it themselves (macOS: brew install yt-dlp; others: https://github.com/yt-dlp/yt-dlp#installation), or to save the video onto this computer and point analyze at the file.',
  );
}

const NO_SIGN_IN_HINT =
  'Reelsmith never signs in or reads browser cookies. Use another video, or save the file yourself and open it from this computer.';

/** Shared by the probe's details check and the stderr rules below. */
export function privateVideo(): EngineError {
  return engineError(
    'LINK_PRIVATE',
    'This video is private.',
    'Only its owner can open it. Ask for an unlisted or public link.',
  );
}

export function membersOnly(): EngineError {
  return engineError(
    'LINK_MEMBERS_ONLY',
    'This video is only for channel members or paying viewers.',
    'Reelsmith cannot sign in. Use a public video, or save the file yourself and open it from this computer.',
  );
}

/** `why` is added to the message, e.g. " (age check)". */
export function signInNeeded(why = ''): EngineError {
  return engineError(
    'LINK_SIGN_IN',
    `This video needs a signed-in YouTube account${why}.`,
    NO_SIGN_IN_HINT,
  );
}

type Rule = { readonly match: readonly string[]; readonly build: () => EngineError };

const RULES: readonly Rule[] = [
  {
    match: ['not a bot'],
    build: () =>
      engineError(
        'LINK_BOT_CHECK',
        'YouTube asked for a human check before it would give this video.',
        'Update yt-dlp, install deno (yt-dlp needs a JavaScript runtime for YouTube), and avoid a VPN or shared network. Reelsmith never uses browser cookies. This often happens after many downloads in a row, so wait a while (an hour) and try again.',
      ),
  },
  { match: ['private video'], build: privateVideo },
  { match: ['members-only', 'members only', 'join this channel'], build: membersOnly },
  {
    match: ['confirm your age', 'age-restricted', 'age restricted'],
    build: () => signInNeeded(' (age check)'),
  },
  {
    match: [
      'not made this video available in your country',
      'not available in your country',
      'blocked it in your country',
    ],
    build: () =>
      engineError(
        'LINK_GEO_BLOCKED',
        'This video is not available in your country.',
        'Try a different video, or save the file yourself and open it from this computer.',
      ),
  },
  {
    match: [
      'video unavailable',
      'this video is unavailable',
      'has been removed',
      'no longer available',
    ],
    build: () =>
      engineError(
        'LINK_UNAVAILABLE',
        'This video is unavailable or has been removed.',
        'Check the link in a browser. Only the video ID is used, so a wrong ID gives this error too.',
      ),
  },
  {
    match: [
      'http error 403',
      'nsig extraction',
      'nsig function',
      'signature extraction failed',
      'unable to extract',
    ],
    build: () =>
      engineError(
        'DOWNLOADER_OUTDATED',
        'YouTube changed and this copy of yt-dlp can no longer read the video.',
        `Update yt-dlp (${UPDATE_COMMANDS}), and install deno if it is missing, then try again.`,
      ),
  },
  {
    match: [
      'urlopen error',
      'nodename nor servname',
      'name resolution',
      'name or service not known',
      'timed out',
      'connection refused',
      'connection reset',
      'network is unreachable',
      'unable to download api page',
      'unable to download webpage',
    ],
    build: () =>
      engineError(
        'LINK_NETWORK',
        'Could not reach YouTube.',
        'Check the internet connection (and any VPN or proxy), then try again.',
      ),
  },
];

function lastErrorLine(stderr: string): string | undefined {
  const lines = stderr.split('\n').filter((l) => /^\s*error:/i.test(l));
  return lines[lines.length - 1]?.toLowerCase();
}

function fallback(stderr: string): EngineError {
  const tail = stderr.trim().slice(-FALLBACK_HINT_CHARS);
  return engineError(
    'DOWNLOAD_FAILED',
    'yt-dlp could not download this video.',
    tail === '' ? 'yt-dlp gave no details. Run it by hand on the link to see why.' : tail,
  );
}

/** Turns the tail of yt-dlp's stderr into one engine error, from its last "ERROR:" line. */
export function classifyYtDlpError(stderrTail: string): EngineError {
  const line = lastErrorLine(stderrTail);
  if (line === undefined) return fallback(stderrTail);
  const rule = RULES.find((r) => r.match.some((m) => line.includes(m)));
  return rule === undefined ? fallback(stderrTail) : rule.build();
}
