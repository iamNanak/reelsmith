// Export: render, the rendered files, subtitles (srt/vtt, with the translated line), and stills
// from `look`.
import { api, type RenderOutput } from '../api.js';
import { toast } from '../actions.js';
import { h, section } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import { optionLines } from '../render-options.js';
import { checkbox, emptyNote, listRow, type InspectorCtx } from './context.js';
import { renderNotice, type RenderNotice } from './render-notice.js';

const stills: { jobId?: string; images: string[] } = { images: [] };

export function exportTab(ctx: InspectorCtx): HTMLElement[] {
  const { render } = ctx.state;
  const notice = renderNotice(render, ctx.state.planId);
  return [
    section('Render', [
      h('p', {
        class: 'hint',
        text: 'Rendering an edit you already rendered shows that reel. Render again writes a new copy beside it; nothing is overwritten.',
      }),
      renderOptionsNote(ctx),
      textButton(
        notice.button,
        () => {
          if (notice.again === true) ctx.renderAgain();
          else ctx.startRender();
        },
        'primary',
      ),
      noticeNote(notice),
      render.status === 'done' && render.planId === ctx.state.planId
        ? textButton('Render again (new copy)', () => {
            ctx.renderAgain();
          })
        : null,
      render.outputs.length === 0
        ? emptyNote('Nothing rendered yet.')
        : h('ul', { class: 'list' }, render.outputs.map(outputRow)),
    ]),
    subtitlesSection(ctx),
    stillsSection(ctx),
  ];
}

/** A failed render's error (an alert, so it is read out) or a cancelled render's note. */
function noticeNote(notice: RenderNotice): HTMLElement | null {
  if (notice.note === undefined) return null;
  const { text, alert } = notice.note;
  return alert
    ? h('p', { class: 'render-failed', role: 'alert', text })
    : h('p', { class: 'hint', text });
}

/** The render options this clip renders with, in plain words; where to change them. */
function renderOptionsNote(ctx: InspectorCtx): HTMLElement {
  const lines = optionLines(ctx.state.renderOptions);
  return h('div', { class: 'render-options', 'aria-label': 'Render options' }, [
    h('p', {
      class: 'hint',
      text:
        lines.length === 0
          ? 'Render options: none (voice as recorded, no emoji, straight cuts).'
          : 'Renders with:',
    }),
    lines.length === 0
      ? null
      : h(
          'ul',
          { class: 'note-list' },
          lines.map((l) => h('li', { text: l })),
        ),
    h('p', {
      class: 'hint',
      text: 'Change them in Look (emoji, transitions, colour) and Music & SFX (voice, censor).',
    }),
  ]);
}

function outputRow(out: RenderOutput): HTMLElement {
  return listRow(
    [
      h('strong', { text: out.canvas }),
      h('span', { class: 'mono path', text: out.outputPath }),
      out.shareOutputPath === undefined || out.shareOutputPath === out.outputPath
        ? null
        : h('span', { class: 'muted path', text: `share copy: ${out.shareOutputPath}` }),
      out.previousPath === undefined
        ? null
        : h('span', { class: 'muted path', text: `Earlier copy: ${out.previousPath}` }),
    ].filter((n): n is HTMLElement => n !== null),
    [],
  );
}

function subtitlesSection(ctx: InspectorCtx): HTMLElement {
  const formats = new Set<string>(['srt']);
  let translation = false;
  const jobId = ctx.state.render.jobId;
  const run = async () => {
    if (jobId === undefined || ctx.state.render.status !== 'done') return;
    const answer = await api.subtitles({ jobId, formats: [...formats], translation });
    const files = (answer['subtitles'] as string[] | undefined) ?? [];
    toast(
      ctx.store,
      answer.ok ? `Wrote ${files.join(', ')}` : (answer.text ?? 'export_subtitles failed'),
      answer.ok ? 'info' : 'error',
    );
  };
  return section('Subtitles', [
    h('div', { class: 'check-grid' }, [
      checkbox('SRT', true, (on) => {
        if (on) formats.add('srt');
        else formats.delete('srt');
      }),
      checkbox('WebVTT', false, (on) => {
        if (on) formats.add('vtt');
        else formats.delete('vtt');
      }),
      checkbox('Translated line too', false, (on) => {
        translation = on;
      }),
    ]),
    textButton('Export subtitles', () => void run()),
    jobId === undefined ? emptyNote('Render first: subtitles follow the rendered timing.') : null,
  ]);
}

function stillsSection(ctx: InspectorCtx): HTMLElement {
  const jobId = ctx.state.render.jobId;
  const shown = stills.jobId === jobId ? stills.images : [];
  const run = async () => {
    if (jobId === undefined || ctx.state.render.status !== 'done') return;
    const answer = await api.look({ jobId, size: 'small' });
    stills.jobId = jobId;
    stills.images = answer.images;
    ctx.store.set({ lastChanges: [`${String(answer.images.length)} still(s) from look`] });
  };
  return section('Look at the render', [
    textButton('Grab stills', () => void run()),
    shown.length === 0
      ? null
      : h(
          'div',
          { class: 'stills' },
          shown.map((src, i) => h('img', { src, alt: `Still ${String(i + 1)} of the render` })),
        ),
  ]);
}
