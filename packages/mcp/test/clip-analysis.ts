import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeClipAnalyzer } from '../src/adapters/fakes/fake-clip-analyzer.adapter.js';
import { createNodeFileInspector } from '../src/adapters/node-file-inspector.adapter.js';
import { createSystemClock } from '../src/adapters/system.adapter.js';
import type { ClipAnalyzer } from '../src/ports/clip-analyzer.port.js';
import { timedWords } from './clip-words.js';
import { exampleAnalysis } from './fixtures.js';

const STRONG = 'Why do 9 of 10 new stores fail in year one?';
const BODY = 'We tested prices every week and learned what our buyers wanted.';
const TOPIC = 'Shipping costs ate our whole margin in March.';

/** About two minutes of talk: a strong opening, then a stretch about shipping. */
export function longTalk(): string {
  const body = (n: number) => Array.from({ length: n }, () => BODY).join(' ');
  return `${STRONG} ${body(11)} | Um and then it was fine. ${body(6)} ${TOPIC} ${body(10)}`;
}

/** An analyzer whose every clip is a two-minute talk (the example analysis, re-worded). */
export async function longTalkAnalyzer(): Promise<ClipAnalyzer> {
  const words = timedWords(longTalk(), { startMs: 400 });
  const durationMs = (words.at(-1)?.range.endMs ?? 0) + 1_000;
  const example = exampleAnalysis();
  const analysis = {
    ...example,
    media: { ...example.media, durationMs },
    transcript: { ...example.transcript, words },
    speech: [],
    suggestedCuts: [],
  };
  const dir = await mkdtemp(join(tmpdir(), 'reelsmith-clips-'));
  const examplePath = join(dir, 'long-analysis.json');
  await writeFile(examplePath, JSON.stringify(analysis));
  return createFakeClipAnalyzer({
    examplePath,
    files: createNodeFileInspector(),
    clock: createSystemClock(),
  });
}
