/** yt-dlp's unfinished files: `x.part`, `x.part-Frag3`, `x.ytdl`, and `x.temp.mp4` while fixing up. */
const UNFINISHED = /\.(?:part|ytdl)(?:-.*)?$|\.temp(?:\..*)?$/;

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const lastPart = (path: string): string => path.split(/[\\/]/).at(-1) ?? '';

/**
 * Picks the finished download among the names in its folder: `<videoId>.*`, never an
 * unfinished file. `<videoId>.mp4` first, then the name yt-dlp printed (only a hint: on Windows
 * the printed folder can be garbled), then any .mp4, then anything else.
 */
export function pickDownloadedFile(
  names: readonly string[],
  req: { videoId: string; printed?: string },
): string | undefined {
  const hinted = req.printed === undefined ? undefined : lastPart(req.printed);
  const rank = (name: string): number => {
    if (name === `${req.videoId}.mp4`) return 0;
    if (name === hinted) return 1;
    return name.endsWith('.mp4') ? 2 : 3;
  };
  /** Format-split intermediates such as `<id>.f137.mp4` or `<id>.f251-9.webm`. */
  const intermediate = new RegExp(`^${escapeRegExp(req.videoId)}\\.f[\\w-]+\\.[^.]+$`);
  return names
    .filter(
      (name) =>
        name.startsWith(`${req.videoId}.`) && !UNFINISHED.test(name) && !intermediate.test(name),
    )
    .sort((a, b) => rank(a) - rank(b))[0];
}
