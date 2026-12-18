import { statSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createFakeStyleCatalog,
  FAKE_STYLE_GUIDE,
  FAKE_STYLE_ID,
} from '../../src/adapters/fakes/fake-engine.adapter.js';
import { startHarness, type Harness } from '../harness.js';

let h: Harness;

afterEach(async () => {
  await h.close();
});

const GUIDE_TEXT = FAKE_STYLE_GUIDE.trim();
const HEADER = `--- planning guide for style ${FAKE_STYLE_ID}: follow it for every ${FAKE_STYLE_ID} plan ---`;

function promptText(result: { messages: { content: { type: string; text?: string } }[] }) {
  const [message] = result.messages;
  return message?.content.type === 'text' ? (message.content.text ?? '') : '';
}

describe('style planning guides', () => {
  it('tells every agent, in the server instructions and plan_edit, that guides are mandatory', async () => {
    h = await startHarness();
    expect(h.client.getInstructions()).toContain('Style planning guides are mandatory');
    const { tools } = await h.client.listTools();
    const planEdit = tools.find((tool) => tool.name === 'plan_edit');
    expect(planEdit?.description).toContain('Style planning guides are mandatory');
  });

  it('sends the guide with analyze page 1 and with list_assets', async () => {
    h = await startHarness();
    const analyzed = await h.call('analyze', { clipPath: await h.clip('take1.mov') });
    expect(analyzed.isError).toBe(false);
    expect(analyzed.text).toContain(HEADER);
    expect(analyzed.text).toContain(GUIDE_TEXT);
    const assets = await h.call('list_assets', {});
    expect(assets.text).toContain(GUIDE_TEXT);
  });

  it('sends the chosen style guide with story', async () => {
    h = await startHarness();
    const told = await h.call('story', { script: 'Sleep is a superpower. Dim the lights.' });
    expect(told.isError).toBe(false);
    expect(told.text).toContain(GUIDE_TEXT);
  });

  it('edit_reel loads the guide, with the clip when given', async () => {
    h = await startHarness();
    const { prompts } = await h.client.listPrompts();
    expect(prompts.map((prompt) => prompt.name)).toContain('edit_reel');
    const text = promptText(
      await h.client.getPrompt({ name: 'edit_reel', arguments: { clipPath: '/clips/a.mov' } }),
    );
    expect(text).toContain('Edit my clip /clips/a.mov into a finished reel.');
    expect(text).toContain(`Use the ${FAKE_STYLE_ID} style`);
    expect(text).toContain(GUIDE_TEXT);
  });

  it('edit_reel names an unknown style instead of guessing', async () => {
    h = await startHarness();
    const text = promptText(
      await h.client.getPrompt({ name: 'edit_reel', arguments: { styleId: 'nope' } }),
    );
    expect(text).toContain('No style "nope"; call list_assets');
    expect(text).not.toContain(GUIDE_TEXT);
  });
});

describe('caption presets in list_assets', () => {
  it('lists each style with its caption presets and marks the default', async () => {
    h = await startHarness();
    const assets = await h.call('list_assets', {});
    expect(assets.text).toContain(
      'caption presets (captions.preset): classic (default) — Two lines, bottom third, karaoke-box — Boxed words',
    );
  });

  it("puts each style's caption presets in the structured reply too", async () => {
    h = await startHarness();
    const assets = await h.call('list_assets', {});
    const styles = assets.structured['styles'] as {
      id: string;
      captionPresets: { id: string }[];
    }[];
    const style = styles.find((s) => s.id === FAKE_STYLE_ID);
    expect(style?.captionPresets.map((p) => p.id)).toEqual(['classic', 'karaoke-box']);
  });
});

describe('hook presets in list_assets', () => {
  it('prints each hook preset with its palettes, positions and limits', async () => {
    h = await startHarness();
    const assets = await h.call('list_assets', {});
    expect(assets.text).toContain(
      `${FAKE_STYLE_ID} hook presets (style.slots.hook.preset; no emoji in hook.text):\n  pills (default) — A plate behind each line; palettes: white (default), lime; positions: auto (default), upper, middle, top; up to 60 characters and 3 lines, 3 s unless untilWord`,
    );
  });

  it("puts each style's hook presets in the structured reply too", async () => {
    h = await startHarness();
    const assets = await h.call('list_assets', {});
    const styles = assets.structured['styles'] as { id: string; hookPresets: { id: string }[] }[];
    const style = styles.find((s) => s.id === FAKE_STYLE_ID);
    expect(style?.hookPresets.map((p) => p.id)).toEqual(['pills']);
  });

  it('prints no hook line for a style without hook presets', async () => {
    const styles = await createFakeStyleCatalog().listStyles();
    const bare = styles.map((style) => ({ ...style, hookPresets: [] }));
    h = await startHarness({ overrides: { styles: { listStyles: () => Promise.resolve(bare) } } });
    const assets = await h.call('list_assets', {});
    expect(assets.text).not.toContain('hook presets');
  });
});

describe('bilingual captions for agents', () => {
  it("lists each preset's second line in list_assets", async () => {
    h = await startHarness();
    const assets = await h.call('list_assets', {});
    expect(assets.text).toContain(
      `${FAKE_STYLE_ID} second line (captions.translation): classic — 62 px, about 22 characters per line, up to 2 lines; karaoke-box — no second line`,
    );
  });

  it('tells the agent when and how to write a translation (plan_edit, revise, edit_reel)', async () => {
    h = await startHarness();
    const { tools } = await h.client.listTools();
    const description = (name: string) => tools.find((tool) => tool.name === name)?.description;
    const planEdit = description('plan_edit') ?? '';
    expect(planEdit).toContain('captions.translation');
    expect(planEdit).toContain('only when the user asks');
    expect(planEdit).toContain('Arabic and Hebrew');
    expect(planEdit).toContain('show: false');
    expect(planEdit).toContain('export_subtitles with translation: true');
    expect(description('export_subtitles')).toContain('take1.<lang>.srt next to take1.srt');
    expect(description('revise')).toContain('set_caption_translations');
    const text = promptText(await h.client.getPrompt({ name: 'edit_reel', arguments: {} }));
    expect(text).toContain('only when I ask');
    expect(text).toContain('about 22 characters per line');
    expect(text).toContain('export_subtitles with translation: true');
  });
});

describe('the Mural guide', () => {
  it('the Mural guide stays under 33 500 bytes', () => {
    const guide = new URL('../../../../styles/mural/GUIDE.md', import.meta.url);
    expect(statSync(guide).size).toBeLessThanOrEqual(33_500);
  });
});
