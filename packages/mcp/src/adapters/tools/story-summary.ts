import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { Analysis } from '@reelsmith/schema';
import type { Services } from '../../application/services.js';
import { formatTranscript, type TranscriptPage } from '../../domain/format-transcript.js';
import { starterStoryPlan } from '../../domain/story.js';
import { storyHook } from '../../domain/story-hook.js';
import type { StyleInfo } from '../../ports/catalog.port.js';
import { momentLine, templateLines } from './find-visual-moments.tool.js';
import { guideLines } from './style-guides.js';
import { errorResult, textResult } from './tool-kit.js';
import { defaultStyle } from '../../domain/default-style.js';

/** Used in the starter plan when no style is installed; plan_edit then names the real ones. */
const FALLBACK_STYLE_ID = 'billboard';

export interface StorySummaryRequest {
  readonly analysisId: string;
  readonly page: number;
  readonly styleId: string | undefined;
  /** The story's title: the starter plan's hook text when the style has hook presets. */
  readonly title: string | undefined;
  readonly voiced: boolean;
}

/** What the agent needs to finish a story: words, visual moments and a plan to start from. */
export async function storySummary(
  services: Services,
  req: StorySummaryRequest,
): Promise<CallToolResult> {
  const stored = await services.work.loadAnalysis(req.analysisId);
  if (!stored.ok) {
    return errorResult(stored.error);
  }
  const { analysis } = stored.value;
  const style = await pickStyle(services, req.styleId);
  const starterPlan = starterFor(analysis, style, req.title);
  const moments = services.visuals.findMoments(analysis.transcript.words);
  const transcript = formatTranscript(analysis.transcript.words, req.page);
  const lines = [
    ...headerLines(analysis, req.voiced),
    ...wordLines(transcript),
    `visual moments (${String(moments.length)}):`,
    ...moments.map(momentLine),
    ...templateLines(moments, services.visuals.listTemplates()),
    ...styleLines(style),
    'starter plan:',
    JSON.stringify(starterPlan),
    'next: fill style.slots, add visuals (data only from the words) and caption emphasis, then plan_edit → render → look.',
  ];
  const structured = {
    analysisId: analysis.id,
    backdropPath: analysis.media.path,
    durationMs: analysis.media.durationMs,
    timing: req.voiced ? 'voiceover' : analysis.transcript.model,
    transcriptPage: transcript.page,
    transcriptPages: transcript.pageCount,
    moments,
    starterPlan,
  };
  return textResult(lines.join('\n'), structured);
}

/** The starter plan on the backdrop; its hook card shows the title when the style has hooks. */
function starterFor(
  analysis: Analysis,
  style: StyleInfo | undefined,
  title: string | undefined,
): Record<string, unknown> {
  return starterStoryPlan({
    backdropPath: analysis.media.path,
    analysisId: analysis.id,
    styleId: style?.id ?? FALLBACK_STYLE_ID,
    hook: storyHook(title, style?.hookPresets ?? []),
  });
}

function wordLines(transcript: TranscriptPage): string[] {
  const more =
    transcript.page < transcript.pageCount
      ? [`(more: call story again with transcriptPage: ${String(transcript.page + 1)})`]
      : [];
  const heading = `words (page ${String(transcript.page)} of ${String(transcript.pageCount)}; "i:word"):`;
  return [heading, transcript.text, ...more];
}

function headerLines(analysis: Analysis, voiced: boolean): string[] {
  const { media, transcript } = analysis;
  const timing = voiced
    ? 'timed from your voiceover (whisper word timings); its suggested cuts are below'
    : `fixed reading pace (${transcript.model}); nothing needs cutting`;
  const cuts = analysis.suggestedCuts.map(
    (cut) =>
      `  ${cut.id} ${cut.reason} (startMs ${String(cut.range.startMs)}, endMs ${String(cut.range.endMs)})`,
  );
  return [
    `analysisId: ${analysis.id}`,
    `backdrop: ${media.path} (the plan's source.path)`,
    `duration: ${(media.durationMs / 1000).toFixed(1)}s · ${String(media.width)}×${String(media.height)} · ${String(media.fps)} fps · ${String(transcript.words.length)} words · language ${transcript.language}`,
    `timing: ${timing}`,
    ...(cuts.length === 0 ? [] : ['suggested cuts:', ...cuts]),
  ];
}

async function pickStyle(
  services: Services,
  styleId: string | undefined,
): Promise<StyleInfo | undefined> {
  const styles = await services.styles.listStyles();
  return styleId === undefined
    ? defaultStyle(styles)
    : styles.find((style) => style.id === styleId);
}

function styleLines(style: StyleInfo | undefined): string[] {
  if (style === undefined) {
    return ['style: none installed (list_assets); plan_edit will name the ones it knows.'];
  }
  return [
    `style ${style.id} slots (JSON Schema for style.slots): ${JSON.stringify(style.slots)}`,
    ...guideLines(style),
  ];
}
