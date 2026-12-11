// Caption presets as a grid of live samples: each card uses the style's own font, colours,
// outline and box from captions.json, and the spoken word moves along like in the reel. The
// motion of each preset (pop, blur-in, karaoke fill…) shows in the render, not here.
import { featureApi, fontUrl } from '../feature-api.js';
import { h, section } from '../ui/dom.js';
import { pressFeedback, prefersReducedMotion } from '../ui/motion.js';
import { one, type InspectorCtx } from './context.js';
import { refresh } from './panel-kit.js';

interface PresetLook {
  readonly label?: string;
  readonly description?: string;
  readonly font?: string;
  readonly color?: string;
  readonly highlightColor?: string;
  readonly uppercase?: boolean;
  readonly stroke?: { readonly color: string; readonly widthPx: number };
  readonly treatment?: { readonly kind: string; readonly color?: string; readonly blurPx?: number };
}

interface StyleCaptions extends PresetLook {
  readonly presets: Readonly<Record<string, PresetLook>>;
  readonly defaultPreset?: string;
}

const SAMPLE = ['Make', 'every', 'word', 'count'];
const cache = new Map<string, StyleCaptions | null>();
const loadedFonts = new Set<string>();
let ticker: ReturnType<typeof setInterval> | undefined;

/** A preset over the style's base look (the preset's own fields win). */
export function lookOf(style: StyleCaptions, id: string): PresetLook {
  return { ...style, ...(style.presets[id] ?? {}) };
}

function fontFamily(styleId: string, file: string | undefined): string {
  if (file === undefined) return 'inherit';
  const family = `rs-${file.replace(/\W+/gu, '-')}`;
  if (!loadedFonts.has(family)) {
    loadedFonts.add(family);
    const face = new FontFace(family, `url(${fontUrl(styleId, file)})`);
    void face
      .load()
      .then((f) => {
        document.fonts.add(f);
      })
      .catch(() => undefined);
  }
  return `'${family}', var(--font)`;
}

function strokeCss(look: PresetLook): string {
  const s = look.stroke;
  if (s === undefined || s.widthPx === 0) return '';
  return `-webkit-text-stroke: ${String(Math.min(2, s.widthPx / 3))}px ${s.color};`;
}

function treatmentCss(look: PresetLook): string {
  const t = look.treatment;
  if (t?.kind === 'glow') return `text-shadow: 0 0 8px ${t.color ?? '#fff'};`;
  if (t?.kind === 'box')
    return `background: ${t.color ?? '#000'}; padding: 2px 6px; border-radius: 6px;`;
  return '';
}

function sample(styleId: string, look: PresetLook): HTMLElement {
  const upper = look.uppercase === true ? 'text-transform: uppercase;' : '';
  const node = h('span', {
    class: 'preset-line',
    style: `font-family: ${fontFamily(styleId, look.font)}; color: ${look.color ?? '#fff'}; ${strokeCss(look)}${treatmentCss(look)}${upper}`,
    'data-hl': look.highlightColor ?? '#FFE14D',
  });
  for (const [i, w] of SAMPLE.entries()) node.append(h('span', { text: i === 0 ? w : ` ${w}` }));
  return h('span', { class: 'preset-sample', 'aria-hidden': 'true' }, [node]);
}

/** One clock for every card: the spoken word steps along each sample line. */
function startTicker(): void {
  if (ticker !== undefined || prefersReducedMotion()) return;
  let k = 0;
  ticker = setInterval(() => {
    k = (k + 1) % SAMPLE.length;
    const lines = document.querySelectorAll<HTMLElement>('.preset-line');
    if (lines.length === 0) {
      clearInterval(ticker);
      ticker = undefined;
    }
    lines.forEach((line) => {
      [...line.children].forEach((w, i) => {
        (w as HTMLElement).style.color = i === k ? (line.dataset['hl'] ?? '') : '';
      });
    });
  }, 420);
}

function card(
  ctx: InspectorCtx,
  req: { styleId: string; id: string; look: PresetLook; on: boolean },
): HTMLElement {
  const name = req.look.label ?? req.id;
  const button = h(
    'button',
    {
      type: 'button',
      role: 'radio',
      'aria-checked': String(req.on),
      class: req.on ? 'preset is-on' : 'preset',
      title: req.look.description ?? name,
      'aria-label': `${name}: ${req.look.description ?? ''}`,
    },
    [sample(req.styleId, req.look), h('span', { class: 'preset-name', text: name })],
  );
  button.addEventListener('click', () => {
    if (!req.on)
      void ctx.edit(one('set_caption_preset', { preset: req.id }, `Caption preset ${name}`));
  });
  pressFeedback(button);
  return button;
}

function loadStyle(ctx: InspectorCtx, styleId: string): StyleCaptions | null {
  const style = cache.get(styleId);
  if (style !== undefined) return style;
  cache.set(styleId, null);
  void featureApi
    .styleCaptions(styleId)
    .then((a) => {
      cache.set(styleId, a.captions as StyleCaptions);
      refresh(ctx.store);
    })
    .catch(() => undefined);
  return null;
}

export function presetSection(ctx: InspectorCtx): HTMLElement {
  const styleId = ctx.state.plan?.style.id ?? '';
  const style = loadStyle(ctx, styleId);
  if (style === null)
    return section('Caption style', [h('p', { class: 'hint', text: 'Loading the presets…' })]);
  const current = ctx.state.plan?.captions.preset ?? style.defaultPreset ?? '';
  startTicker();
  const ids = Object.keys(style.presets);
  return section(`Caption style (${String(ids.length)})`, [
    h(
      'div',
      { class: 'preset-grid', role: 'radiogroup', 'aria-label': 'Caption presets' },
      ids.map((id) => card(ctx, { styleId, id, look: lookOf(style, id), on: id === current })),
    ),
    h('p', { class: 'hint', text: style.presets[current]?.description ?? '' }),
  ]);
}
