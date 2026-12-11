import { boxFor, cropBox, round2 } from './broll-crop.js';
import type { PixelFindings } from './broll-qc.js';
import {
  type BrollWindow,
  type Candidate,
  type CropRegion,
  RESEARCH_GOALS,
  type WindowVerdict,
} from './broll-research.js';

/** What the agent saw on the stills: the checks pixels cannot make. */
export interface Eyes {
  readonly logos: boolean;
  readonly hud: boolean;
  readonly cursor: boolean;
  readonly subtitles: boolean;
  readonly subjectCentred: boolean;
  /** The frame shows the beat's claimed thing (not just the scene). */
  readonly showsClaim: boolean;
}

export interface WindowRequest {
  readonly id: string;
  readonly candidate: Candidate;
  readonly beat: string;
  readonly inSec: number;
  readonly outSec: number;
  readonly cx: number;
  /** The high-res source size the crop is cut from. */
  readonly source: { readonly width: number; readonly height: number };
  readonly findings: PixelFindings;
  readonly eyes?: Eyes | undefined;
  readonly others: readonly BrollWindow[];
  readonly otherCandidates: readonly Candidate[];
}

const MIN_SHARE = 0.4;
const OFF_CENTRE = 0.2;

function eyeProblems(eyes: Eyes, candidate: Candidate): string[] {
  const seen: [boolean, string][] = [
    [eyes.logos, 'a logo or watermark is in frame'],
    [eyes.hud, 'a HUD or game UI is in frame'],
    [eyes.cursor, 'a mouse cursor is in frame'],
    [eyes.subtitles, 'burned-in subtitles or captions remain'],
    [!eyes.subjectCentred, 'the subject is not centred: pick another moment'],
  ];
  const claim = candidate.use === 'claim' && !eyes.showsClaim;
  return [
    ...seen.filter(([bad]) => bad).map(([, why]) => why),
    ...(claim ? ['this moment does not show the claimed thing'] : []),
  ];
}

function overlaps(a: { inSec: number; outSec: number }, b: { inSec: number; outSec: number }) {
  return a.inSec < b.outSec && b.inSec < a.outSec;
}

/** The same moment of the same video on two beats repeats a shot (allowed only on a call-back). */
function reuseProblems(req: WindowRequest): string[] {
  const keyOf = (id: string) => req.otherCandidates.find((c) => c.id === id)?.sourceKey;
  const twins = req.others.filter(
    (w) =>
      w.id !== req.id &&
      w.verdict !== 'reject' &&
      keyOf(w.candidate) === req.candidate.sourceKey &&
      overlaps(w, req),
  );
  return twins.map((w) => `repeats the shot in ${w.id} (${w.beat}): pick another moment`);
}

function regionProblems(region: CropRegion): string[] {
  const tooSmall = region.x1 - region.x0 < MIN_SHARE || region.y1 - region.y0 < MIN_SHARE;
  return tooSmall ? ['too little clean picture is left after trimming overlays'] : [];
}

function detailNote(detailX: number): string[] {
  if (Math.abs(detailX - 0.5) <= OFF_CENTRE) return [];
  const side = detailX < 0.5 ? 'left' : 'right';
  return [
    `most detail sits to the ${side} (x ${detailX.toFixed(2)}): check the subject is centred`,
  ];
}

function verdictOf(problems: readonly string[], eyes: Eyes | undefined): WindowVerdict {
  if (problems.length > 0) return 'reject';
  return eyes === undefined ? 'needs-eyes' : 'pass';
}

/**
 * A picked window judged: the crop in the house box for its shape, its upscale (rejected
 * above 1.3x), shot changes at its edges, trimmed overlays, repeats, and the agent's eyes.
 */
export function judgeWindow(req: WindowRequest): BrollWindow {
  const { findings, source } = req;
  const size = boxFor(source.width, source.height);
  const crop = cropBox({ source, region: findings.region, box: size, cx: req.cx });
  const scale = round2(crop.scale);
  const problems = [
    ...(findings.cutAtStart ? ['a shot change right at the start: start after it'] : []),
    ...(findings.cutAtEnd ? ['a shot change right at the end: end before it'] : []),
    ...(findings.cutInside ? ['more than one shot in the window: keep to one shot'] : []),
    ...(scale > RESEARCH_GOALS.maxScale
      ? [`blown up ${String(scale)}x (over ${String(RESEARCH_GOALS.maxScale)}x): soft`]
      : []),
    ...regionProblems(findings.region),
    ...reuseProblems(req),
    ...(req.eyes === undefined ? [] : eyeProblems(req.eyes, req.candidate)),
  ];
  return {
    id: req.id,
    candidate: req.candidate.id,
    beat: req.beat,
    inSec: req.inSec,
    outSec: req.outSec,
    region: findings.region,
    cx: req.cx,
    size,
    scale,
    verdict: verdictOf(problems, req.eyes),
    problems,
    notes: [...findings.trims, ...detailNote(findings.detailX)],
  };
}

/** Times to sample a window at: first, just after, middle, just before the end, last. */
export function sampleTimesMs(inSec: number, outSec: number): number[] {
  const gap = Math.min(0.2, (outSec - inSec) / 4);
  const at = [inSec, inSec + gap, (inSec + outSec) / 2, outSec - gap, outSec - 1 / 30];
  return at.map((t) => Math.max(0, Math.round(t * 1000)));
}
