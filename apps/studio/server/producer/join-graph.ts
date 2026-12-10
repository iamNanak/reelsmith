// FFmpeg arguments that join clips into one intermediate file: every clip scaled and padded to
// the first clip's frame and rate, audio to 48 kHz stereo (silence for a clip without sound),
// encoded with the OS encoder the engine uses (VideoToolbox, Media Foundation, OpenH264).
// No libx264: the bundle stays LGPL.

export interface ProbedClip {
  readonly path: string;
  readonly width: number;
  readonly height: number;
  /** e.g. "30000/1001" */
  readonly rate: string;
  readonly durationMs: number;
  readonly hasAudio: boolean;
}

export interface JoinSegment {
  readonly path: string;
  readonly startMs: number;
  readonly endMs: number;
}

const VIDEO: Readonly<Record<string, readonly string[]>> = {
  darwin: ['-c:v', 'h264_videotoolbox', '-allow_sw', '1', '-b:v', '12M'],
  win32: ['-c:v', 'h264_mf', '-b:v', '12M'],
  linux: ['-c:v', 'libopenh264', '-b:v', '12M'],
};

export function encoderArgs(platform: NodeJS.Platform): string[] {
  const audio = platform === 'darwin' ? 'aac_at' : 'aac';
  return [...(VIDEO[platform] ?? VIDEO['linux'] ?? []), '-c:a', audio, '-b:a', '192k'];
}

/** Even sizes: H.264 4:2:0 needs them. */
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

function clipFilters(clip: ProbedClip, req: { i: number; frame: ProbedClip }): string[] {
  const w = even(req.frame.width);
  const h = even(req.frame.height);
  const n = String(req.i);
  const video =
    `[${n}:v]scale=${String(w)}:${String(h)}:force_original_aspect_ratio=decrease,` +
    `pad=${String(w)}:${String(h)}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${req.frame.rate},format=yuv420p[v${n}]`;
  const seconds = (clip.durationMs / 1000).toFixed(3);
  const audio = clip.hasAudio
    ? `[${n}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[a${n}]`
    : `anullsrc=r=48000:cl=stereo,atrim=duration=${seconds}[a${n}]`;
  return [video, audio];
}

export function joinArgs(req: {
  clips: readonly ProbedClip[];
  output: string;
  platform: NodeJS.Platform;
}): string[] {
  const frame = req.clips[0];
  if (frame === undefined) return [];
  const inputs = req.clips.flatMap((c) => ['-i', c.path]);
  const filters = req.clips.flatMap((clip, i) => clipFilters(clip, { i, frame }));
  const pairs = req.clips.map((_, i) => `[v${String(i)}][a${String(i)}]`).join('');
  const graph = [...filters, `${pairs}concat=n=${String(req.clips.length)}:v=1:a=1[v][a]`].join(
    ';',
  );
  return [
    '-hide_banner',
    '-y',
    ...inputs,
    '-filter_complex',
    graph,
    '-map',
    '[v]',
    '-map',
    '[a]',
    ...encoderArgs(req.platform),
    '-ar',
    '48000',
    '-ac',
    '2',
    '-movflags',
    '+faststart',
    '-f',
    'mp4',
    req.output,
  ];
}

/** Where each clip lands in the joined file, by its probed length. */
export function joinSegments(clips: readonly ProbedClip[]): JoinSegment[] {
  let at = 0;
  return clips.map((clip) => {
    const segment = { path: clip.path, startMs: at, endMs: at + clip.durationMs };
    at += clip.durationMs;
    return segment;
  });
}

interface ProbeJson {
  streams?: { codec_type?: string; width?: number; height?: number; r_frame_rate?: string }[];
  format?: { duration?: string };
}

/** ffprobe `-print_format json -show_streams -show_format` → a clip, or undefined without video. */
export function readProbe(path: string, json: string): ProbedClip | undefined {
  const data = JSON.parse(json) as ProbeJson;
  const video = data.streams?.find((s) => s.codec_type === 'video');
  const duration = Number(data.format?.duration);
  if (video?.width === undefined || video.height === undefined || !Number.isFinite(duration))
    return undefined;
  return {
    path,
    width: video.width,
    height: video.height,
    rate:
      video.r_frame_rate !== undefined && video.r_frame_rate !== '0/0' ? video.r_frame_rate : '30',
    durationMs: Math.round(duration * 1000),
    hasAudio: data.streams?.some((s) => s.codec_type === 'audio') === true,
  };
}
