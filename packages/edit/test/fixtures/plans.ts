import {
  AnalysisSchema,
  parseEditPlan,
  type Analysis,
  type EditPlan,
  type EditPlanInput,
} from '@reelsmith/schema';

const RICH_PLAN: EditPlanInput = {
  version: 1,
  source: { kind: 'clip', path: '/clips/take.mov', analysisId: 'an-1' },
  canvases: ['9:16'],
  cuts: [
    { id: 'cut-um', range: { startMs: 2900, endMs: 3450 }, reason: 'filler' },
    { id: 'cut-pause', range: { startMs: 5150, endMs: 6650 }, reason: 'dead-air' },
  ],
  captions: {
    enabled: true,
    emphasis: [10, 18],
    overrides: [{ word: 11, text: '100' }],
    replace: [{ from: 'word3 word4', to: 'Word 3-4' }],
  },
  style: {
    id: 'billboard',
    slots: { featured: [{ id: 'f-store', anchor: { startWord: 7, endWord: 7 } }] },
  },
  audio: {
    music: { id: 'music-1', trackId: 'lofi-warm-01' },
    sfx: [{ id: 'sfx-whoosh', trackId: 'whoosh-01', atMs: 1200 }],
  },
  visuals: [
    {
      id: 'viz-orders',
      template: 'stat-counter',
      anchor: { startWord: 12, endWord: 13 },
      layout: 'lower-plate',
      data: { value: 100, label: 'orders' },
    },
  ],
  camera: { moves: [{ id: 'cam-hook', range: { startMs: 0, endMs: 1500 } }] },
  grade: { lutId: 'warm-01', strength: 0.8 },
};

const BARE_PLAN: EditPlanInput = {
  version: 1,
  source: { kind: 'clip', path: '/clips/take.mov', analysisId: 'an-1' },
  canvases: ['9:16'],
  style: { id: 'billboard' },
};

function parsed(input: EditPlanInput): EditPlan {
  const result = parseEditPlan(input);
  if (!result.ok) {
    throw new Error(`Fixture plan is invalid: ${JSON.stringify(result.error)}`);
  }
  return result.value;
}

/** A plan using every field a command can touch. A fresh copy on every call. */
export function richPlan(): EditPlan {
  return parsed(RICH_PLAN);
}

/** The rich plan plus two B-roll items (`pic-1` full, `pic-2` card). A fresh copy every call. */
export function brollPlan(): EditPlan {
  return parsed({
    ...RICH_PLAN,
    broll: [
      { id: 'pic-1', path: '/pics/a.jpg', anchor: { startWord: 2, endWord: 4 }, layout: 'full' },
      { id: 'pic-2', path: '/pics/b.jpg', anchor: { startWord: 14, endWord: 16 }, layout: 'card' },
    ],
  });
}

/** A plan with only the required fields: no visuals, camera, music, sfx or grade. */
export function barePlan(): EditPlan {
  return parsed(BARE_PLAN);
}

/** A 10 s analysis with 20 words of 400 ms each, from 0 to 8 s, for `an-1`. */
export function analysis(): Analysis {
  const words = Array.from({ length: 20 }, (_, i) => ({
    i,
    text: `word${String(i)}`,
    range: { startMs: i * 400, endMs: i * 400 + 380 },
    confidence: 0.9,
    filler: false,
  }));
  return AnalysisSchema.parse({
    version: 1,
    id: 'an-1',
    createdAt: '2026-12-07T10:00:00Z',
    media: {
      path: '/clips/take.mov',
      sha256: 'a'.repeat(64),
      sizeBytes: 1000,
      durationMs: 10_000,
      width: 1080,
      height: 1920,
      rotation: 0,
      fps: 30,
      isVfr: false,
      hasAudio: true,
      colour: { transfer: 'sdr' },
    },
    transcript: { language: 'en', model: 'test', words },
    speech: [{ startMs: 0, endMs: 8000 }],
    suggestedCuts: [],
    stills: [],
    masks: { person: 'ready' },
  });
}

/** Freezes a value and everything inside it, so any mutation throws in strict mode. */
export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach((item) => {
      deepFreeze(item);
    });
    Object.freeze(value);
  }
  return value;
}
