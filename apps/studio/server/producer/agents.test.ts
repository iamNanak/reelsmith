import { AnalysisSchema, parseEditPlan, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import analysisJson from '../../../../docs/examples/billboard-analysis.json';
import planJson from '../../../../docs/examples/billboard-plan.json';
import { agentFromEnv, chainAgents } from './chain-agent.js';
import { createClaudeAgent, DEFAULT_MODEL, type ModelRequest } from './claude-agent.js';
import type { CommentContext, EditAgent } from './edit-agent.port.js';
import { restoreCommands } from './plan-restore.js';
import { pickTrack, styleCommands } from './style-apply.js';

const words = AnalysisSchema.parse(analysisJson).transcript.words;
const parsed = parseEditPlan(planJson);
if (!parsed.ok) throw new Error('example plan must parse');
const plan: EditPlan = parsed.value;

const ctx = (comment: string): CommentContext => ({
  comment,
  target: { kind: 'words', startWord: 2, endWord: 3 },
  plan,
  words,
  sounds: [],
  captionSizePx: 88,
});

const guide = () => Promise.resolve('Ops: add_cut { cut } …');

describe('Claude edit agent', () => {
  it('sends the comment, the target words, the plan and the revise guide; returns its commands', async () => {
    const sent: ModelRequest[] = [];
    const agent = createClaudeAgent({
      model: DEFAULT_MODEL,
      reviseGuide: guide,
      send: (req) => {
        sent.push(req);
        const commands = [{ op: 'set_caption_emphasis', word: 2, emphasized: true }];
        return Promise.resolve({
          text: JSON.stringify({ commands_json: JSON.stringify(commands), reply: 'Done.' }),
          refused: false,
        });
      },
    });
    const answer = await agent.propose(ctx('give this more energy'));
    expect(answer).toEqual({
      kind: 'edit',
      source: 'claude',
      note: 'Done.',
      commands: [{ op: 'set_caption_emphasis', word: 2, emphasized: true }],
    });
    expect(sent[0]?.model).toBe('claude-opus-5-5');
    expect(sent[0]?.user).toContain('Ops: add_cut');
    expect(sent[0]?.user).toContain('"words":"you this"');
    expect(sent[0]?.user).toContain('Comment: give this more energy');
  });

  it('turns unknown ops, an empty answer, a refusal and a network error into a message', async () => {
    const answers = [
      { text: JSON.stringify({ commands_json: '[{"op":"explode"}]', reply: '' }), refused: false },
      { text: JSON.stringify({ commands_json: '[]', reply: 'Which word?' }), refused: false },
      { text: '', refused: true },
    ];
    const agent = createClaudeAgent({
      model: 'm',
      reviseGuide: guide,
      send: () => {
        const next = answers.shift();
        return next === undefined ? Promise.reject(new Error('offline')) : Promise.resolve(next);
      },
    });
    const messages = [];
    for (let i = 0; i < 4; i++) messages.push(await agent.propose(ctx('x')));
    expect(messages.map((m) => (m.kind === 'none' ? m.message : m.kind))).toEqual([
      'Claude\'s edit was not valid: "explode" is not a revise op.',
      'Which word?',
      'Claude declined this comment.',
      'Could not ask Claude: offline',
    ]);
  });
});

describe('agent chain', () => {
  const model: EditAgent = {
    name: 'model',
    propose: () =>
      Promise.resolve({ kind: 'edit', commands: [{ op: 'clear_music' }], source: 'claude' }),
  };

  it('asks the model only when the rules recognise nothing', async () => {
    const chain = chainAgents([agentFromEnv({}, guide), model]);
    expect(await chain.propose(ctx('cut this'))).toMatchObject({ source: 'rules' });
    expect(await chain.propose(ctx('give it more energy'))).toMatchObject({ source: 'claude' });
    expect(await chain.propose(ctx('feature this'))).toMatchObject({
      kind: 'edit',
      source: 'rules',
    });
  });

  it('uses Claude only when ANTHROPIC_API_KEY is set', () => {
    expect(agentFromEnv({}, guide).name).toBe('rules');
    expect(agentFromEnv({ ANTHROPIC_API_KEY: 'k' }, guide).name).toBe('rules+claude');
  });
});

describe('restore commands', () => {
  it('lists what no revise op can bring back', () => {
    const from = {
      ...plan,
      reframe: 'center' as const,
      captions: { ...plan.captions, preset: 'classic' },
    };
    expect(restoreCommands(from, plan).unrestorable).toEqual([
      'caption preset (no op removes one)',
      'reframe',
    ]);
    expect(restoreCommands(plan, plan).commands).toEqual([]);
  });

  it('clears caption tweaks only when the current plan has some', () => {
    const bare = { ...plan.captions, tweaks: undefined };
    const plain = { ...plan, captions: bare };
    const sized = { ...plan, captions: { ...bare, tweaks: { sizePx: 101 } } };
    expect(restoreCommands(plain, sized).commands).toEqual([
      { op: 'set_caption_tweaks', tweaks: { sizePx: 101 } },
    ]);
    expect(restoreCommands(sized, plain).commands).toEqual([{ op: 'clear_caption_tweaks' }]);
    const bigger = { ...plan, captions: { ...bare, tweaks: { sizePx: 120 } } };
    expect(restoreCommands(bigger, sized).commands).toEqual([
      { op: 'clear_caption_tweaks' },
      { op: 'set_caption_tweaks', tweaks: { sizePx: 101 } },
    ]);
  });
});

describe('style from a profile', () => {
  const profile = {
    version: 1 as const,
    id: 'p',
    name: 'Calm',
    reels: 2,
    cuts: { perMinute: 10, medianShotMs: 2000 },
    captions: { yFraction: 0.7, case: 'sentence' as const, wordsPerLine: 4 },
    music: { present: false },
  };

  it('sets caption case and line length, drops music, and punches at the cut pace clear of cuts', () => {
    const commands = styleCommands({ profile, plan, words, tracks: [] });
    expect(commands[0]).toEqual({
      op: 'set_caption_tweaks',
      tweaks: { uppercase: false, lines: { max: 2, chars: 22 } },
    });
    expect(commands[1]).toEqual({ op: 'clear_music' });
    const punches = commands
      .slice(2)
      .map((c) => (c['move'] as { range: { startMs: number } }).range.startMs);
    expect(punches).toEqual([1080, 3600, 6800]);
  });

  it('prefers an installed track whose mood fits the tempo', () => {
    const tracks = [
      { id: 'calm', installed: true, moods: ['calm'] },
      { id: 'fast', installed: true, moods: ['upbeat'] },
      { id: 'fast-missing', installed: false, moods: ['upbeat'] },
    ];
    expect(pickTrack(tracks, 128)?.id).toBe('fast');
    expect(pickTrack(tracks, 80)?.id).toBe('calm');
  });
});
