// Shared test data: a 10-word clip with one filler ("um") and one long silence (2.8 s – 5.0 s).
import { AnalysisSchema, type Analysis, type AnalysisInput } from '../src/domain/analysis.js';
import { EditPlanSchema, type EditPlan, type EditPlanInput } from '../src/domain/edit-plan.js';

const words: [string, number, number, boolean][] = [
  ['So', 500, 700, false],
  ['today', 750, 1100, false],
  ['um', 1300, 1500, true],
  ['I', 1700, 1800, false],
  ['want', 1850, 2100, false],
  ['to', 2150, 2250, false],
  ['show', 2300, 2600, false],
  ['you', 2650, 2800, false],
  ['something', 5000, 5600, false],
  ['big', 5700, 6100, false],
];

export const analysisInput: AnalysisInput = {
  version: 1,
  id: 'an-0001',
  createdAt: '2026-12-07T10:00:00Z',
  media: {
    path: '/clips/take1.mov',
    sha256: 'a'.repeat(64),
    sizeBytes: 12_000_000,
    durationMs: 8000,
    width: 1080,
    height: 1920,
    rotation: 0,
    fps: 30,
    isVfr: false,
    hasAudio: true,
    colour: { transfer: 'sdr' },
  },
  transcript: {
    language: 'en',
    model: 'whisper-small',
    words: words.map(([text, startMs, endMs, filler], i) => ({
      i,
      text,
      range: { startMs, endMs },
      confidence: 0.9,
      filler,
    })),
  },
  speech: [
    { startMs: 500, endMs: 2800 },
    { startMs: 5000, endMs: 6100 },
  ],
  suggestedCuts: [],
  stills: [{ atMs: 1000, path: '/work/an-0001/still-1.jpg' }],
  masks: { person: 'ready' },
};

/** Cuts the filler (1250–1550) and the dead air (2950–4850), 150 ms clear of every kept word. */
export const planInput: EditPlanInput = {
  version: 1,
  source: { kind: 'clip', path: '/clips/take1.mov', analysisId: 'an-0001' },
  canvases: ['9:16'],
  cuts: [
    { id: 'cut-filler', range: { startMs: 1250, endMs: 1550 }, reason: 'filler' },
    { id: 'cut-gap', range: { startMs: 2950, endMs: 4850 }, reason: 'dead-air' },
  ],
  style: {
    id: 'billboard',
    slots: { featured: [{ id: 'f1', anchor: { startWord: 9, endWord: 9 } }] },
  },
};

export function parsedAnalysis(changes: Partial<AnalysisInput> = {}): Analysis {
  return AnalysisSchema.parse({ ...analysisInput, ...changes });
}

export function parsedPlan(changes: Partial<EditPlanInput> = {}): EditPlan {
  return EditPlanSchema.parse({ ...planInput, ...changes });
}
