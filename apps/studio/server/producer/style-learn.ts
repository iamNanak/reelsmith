// Style from a reference: a local file, or a Reels/TikTok/Shorts link fetched with the person's own
// yt-dlp (used only when it is already on PATH; never bundled or installed), then clone_style.
import { createHash } from 'node:crypto';
import { pollJob } from '../job-stream.js';
import { outcomeBody, type ToolCaller } from '../tool-port.js';
import { BridgeError } from '../work-files.js';
import type { ProcessPort } from './process-run.js';
import type { StudioStore } from './studio-store.js';

export const YTDLP_MISSING =
  'yt-dlp is not installed, so links cannot be fetched. Install it yourself (for example "brew install yt-dlp" or "pipx install yt-dlp") — Reelsmith never downloads it — or pick a reel file on this computer instead.';

export function checkLink(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new BridgeError(400, 'That is not a link. Paste a Reels, TikTok or Shorts URL.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new BridgeError(400, 'Only http and https links can be fetched.');
  }
  return url;
}

export async function fetchReference(
  deps: { proc: ProcessPort; store: StudioStore },
  link: string,
): Promise<string> {
  const url = checkLink(link);
  const ytdlp = await deps.proc.which('yt-dlp');
  if (ytdlp === undefined) throw new BridgeError(424, YTDLP_MISSING);
  const id = createHash('sha256').update(url.href).digest('hex').slice(0, 12);
  const template = await deps.store.path(`references/ref-${id}.%(ext)s`);
  const args = ['--no-playlist', '--max-filesize', '300M', '-f', 'mp4/best', '-o', template];
  const out = await deps.proc.run(ytdlp, [
    ...args,
    '--print',
    'after_move:filepath',
    '--',
    url.href,
  ]);
  const path = out.stdout.trim().split('\n').at(-1) ?? '';
  if (out.code !== 0 || path === '') {
    throw new BridgeError(
      502,
      `yt-dlp could not fetch that link: ${out.stderr.trim().split('\n').at(-1) ?? ''}`,
    );
  }
  return path;
}

/** clone_style, following its job when it runs long, then asking again (instant once done). */
export async function learnStyle(
  tools: ToolCaller,
  req: { files: readonly string[]; name: string; pollMs: number },
): Promise<Record<string, unknown>> {
  const args = { files: req.files, name: req.name };
  const first = await tools.call('clone_style', args);
  const jobId = first.structured['jobId'];
  if (first.isError || first.structured['profile'] !== undefined || typeof jobId !== 'string') {
    return outcomeBody(first);
  }
  const done = await pollJob({
    tools,
    jobId,
    waitMs: req.pollMs,
    signal: new AbortController().signal,
    onStatus: () => undefined,
  });
  if (done?.['state'] !== 'succeeded') return { ...done, ok: false };
  return outcomeBody(await tools.call('clone_style', args));
}
