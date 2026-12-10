// Every rule phrase, through the real revise tool, against the mural style's slot schema: a
// phrase whose commands the engine refuses would show the person an error instead of an edit.
import { AnalysisSchema, parseEditPlan, type EditPlan } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { builtInBrollTransitions, createRenderer } from '../../../../packages/render/src/index.js';
import { createRealSlotValidator } from '../../../../packages/mcp/src/adapters/real/real-slot-validator.adapter.js';
import { createRealStyleCatalog } from '../../../../packages/mcp/src/adapters/real/real-style-catalog.adapter.js';
import {
  analyzedAndPlanned,
  startHarness,
  type Harness,
} from '../../../../packages/mcp/test/harness.js';
import analysisJson from '../../../../docs/examples/billboard-analysis.json';
import { parseComment } from './command-parser.js';
import type { CommentTarget } from './edit-agent.port.js';

const stylesDir = fileURLToPath(new URL('../../../../styles', import.meta.url));
const words = AnalysisSchema.parse(analysisJson).transcript.words;
const SOUNDS = [{ id: 'whoosh', title: 'Whoosh' }];

let h: Harness;
let planId: string;
let plan: EditPlan;

beforeAll(async () => {
  const renderer = createRenderer({ stylesDir });
  const overrides = {
    validator: createRealSlotValidator(renderer),
    styles: createRealStyleCatalog(renderer, { builtIn: builtInBrollTransitions() }),
  };
  h = await startHarness({ overrides });
  const example = h.plan('', '') as { style: { slots: unknown } };
  const style = { id: 'mural', slots: example.style.slots };
  const planned = await analyzedAndPlanned(h, { style });
  planId = planned.planId;
  const parsed = parseEditPlan(h.plan(planned.clipPath, planned.analysisId, { style }));
  if (!parsed.ok) throw new Error('the example plan must parse');
  plan = parsed.value;
});

afterAll(async () => {
  await h.close();
});

const word = (i: number): CommentTarget => ({ kind: 'words', startWord: i, endWord: i });
const CASES: readonly { comment: string; target: CommentTarget }[] = [
  { comment: 'cut this', target: word(3) },
  { comment: 'make this bigger', target: word(5) },
  { comment: 'make this smaller', target: word(5) },
  { comment: 'feature this word', target: word(4) },
  { comment: 'emphasise', target: word(6) },
  { comment: 'add zoom', target: word(9) },
  { comment: 'add a whoosh here', target: word(10) },
  { comment: 'louder music', target: word(1) },
  { comment: 'quieter music', target: word(1) },
  { comment: 'fix spelling to Storefront', target: word(7) },
  { comment: 'remove', target: { kind: 'item', path: 'cuts[0]', startMs: 0, endMs: 1 } },
];

describe('rule phrases through the real revise path (mural slots)', () => {
  it.each(CASES)('"$comment" is applied without errors', async ({ comment, target }) => {
    const ctx = { comment, target, plan, words, sounds: SOUNDS, captionSizePx: 88 };
    const answer = parseComment(ctx);
    if (answer.kind !== 'edit')
      throw new Error(`"${comment}" was not understood: ${answer.message}`);
    const result = await h.call('revise', { planId, commands: answer.commands });
    expect(result.isError ? result.text : 'ok').toBe('ok');
  });
});
