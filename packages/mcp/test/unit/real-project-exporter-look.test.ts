import { ok, type EngineError, type RenderReport, type Result } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  createRealProjectExporter,
  type ProjectEngines,
} from '../../src/adapters/real/real-project-exporter.adapter.js';
import type { RenderLook } from '../../src/domain/render-look.js';
import { exampleAnalysis, examplePlan } from '../fixtures.js';
import { report } from './real-reel-stub.js';

interface Sink {
  abort(): Promise<void>;
}

type RenderReq = Parameters<ProjectEngines<string, Sink>['render']>[0];

function engines(seen: RenderReq[]): ProjectEngines<string, Sink> {
  return {
    openSourceFrames: () => ok('source'),
    openOverlayEncoder: () => ok({ abort: () => Promise.resolve() }),
    render: (req): Promise<Result<RenderReport, EngineError>> => {
      seen.push(req);
      return Promise.resolve(ok(report('/out/take1 overlay.mov')));
    },
    emojiPops: (words, overrides) => [
      ...words.slice(0, 1).map((w) => ({ word: w.i, atMs: w.output.startMs, emoji: '1f525' })),
      ...overrides.map((o) => ({ word: o.word, atMs: 0, emoji: o.emoji ?? '' })),
    ],
    maskPath: () => undefined,
    faceTrackPath: () => undefined,
    exists: () => Promise.resolve(true),
    remove: () => Promise.resolve(),
  };
}

async function overlayWith(look?: RenderLook): Promise<RenderReq | undefined> {
  const seen: RenderReq[] = [];
  const exporter = createRealProjectExporter(engines(seen));
  const drawn = await exporter.renderOverlay({
    plan: examplePlan(),
    analysis: exampleAnalysis(),
    canvas: '9:16',
    outPath: '/out/take1 overlay.mov',
    ...(look === undefined ? {} : { look }),
  });
  expect(drawn.ok).toBe(true);
  return seen[0];
}

describe('real ProjectExporter overlay with the reel look', () => {
  it('draws the same emoji pops and transitions as the reel, graphics only', async () => {
    const look = {
      emojis: 'auto',
      emojiOverrides: [{ word: 3, emoji: '1f602' }],
      transitions: 'auto',
      autoColour: 'on',
    } as const;
    const req = await overlayWith(look);
    expect(req?.graphicsOnly).toBe(true);
    expect(req?.transitions).toBe('auto');
    expect(req?.emojis?.map((pop) => pop.emoji)).toEqual(['1f525', '1f602']);
  });

  it('adds nothing without a look', async () => {
    const req = await overlayWith();
    expect(req?.transitions).toBeUndefined();
    expect(req?.emojis).toBeUndefined();
  });
});
