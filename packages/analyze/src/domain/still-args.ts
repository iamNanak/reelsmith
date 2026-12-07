import {
  stillColour,
  STILL_SCALE_FLAGS,
  type ColourStep,
  type StreamColour,
} from '@reelsmith/platform';

/** Stills are at most this wide (height follows the aspect, kept even). */
const STILL_MAX_WIDTH = 720;

export interface StillArgsInput {
  readonly input: string;
  readonly atMs: number;
  readonly output: string;
  /** The clip's colour tags (ProbeFacts.streamColour). */
  readonly colour: StreamColour;
}

/** `name=k=v:k=v` or `name=v:v`. Values here are fixed identifiers from platform: no escaping. */
function stepText(step: ColourStep): string {
  const options = Array.isArray(step.args)
    ? step.args
    : Object.entries(step.args).map(([key, value]) => `${key}=${value}`);
  return `${step.name}=${options.join(':')}`;
}

/**
 * The still's filters: the reel's HDR approximation (HDR only), then a scale that reads the
 * clip's own matrix and range (never ffmpeg's `auto`) and writes full-range BT.601 for JPEG.
 */
function stillFilters(colour: StreamColour): string {
  const plan = stillColour(colour);
  const { in_color_matrix, in_range, out_range, out_color_matrix } = plan.scale;
  const scaleOptions = [
    `w='min(${String(STILL_MAX_WIDTH)},iw)'`,
    'h=-2',
    `flags=${STILL_SCALE_FLAGS}`,
    `in_color_matrix=${in_color_matrix}:in_range=${in_range}`,
    `out_range=${out_range}:out_color_matrix=${out_color_matrix}`,
  ];
  const scale = `scale=${scaleOptions.join(':')}`;
  return [...plan.steps.map(stepText), scale, 'format=yuv420p'].join(',');
}

/** One upright JPEG (ffmpeg autorotates) at `atMs`, at most 720 px wide, true colours. */
export function stillArgs({ input, atMs, output, colour }: StillArgsInput): string[] {
  return [
    ...['-nostdin', '-v', 'error', '-y', '-ss', (atMs / 1000).toFixed(3), '-i', input],
    ...['-map', '0:v:0', '-frames:v', '1', '-vf', stillFilters(colour)],
    ...['-c:v', 'mjpeg', '-q:v', '3', output],
  ];
}
