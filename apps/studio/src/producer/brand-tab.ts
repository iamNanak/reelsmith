// The brand kit: colours, logo, intro/outro, music, caption preset, fonts and vocabulary, saved
// for every clip. Apply puts its plan parts on this reel as one step.
import { toast } from '../actions.js';
import { mediaUrl } from '../api.js';
import { checkbox, type InspectorCtx } from '../inspector/context.js';
import type { Store } from '../store.js';
import { field, h, section } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import { brandFields, colourRow, readKit, type BrandForm } from './brand-form.js';
import { applyBrand, joinAndOpen } from './producer-actions.js';
import { producerApi, type BrandKitView } from './producer-api.js';

async function save(store: Store, kit: BrandKitView): Promise<BrandKitView | undefined> {
  const answer = await producerApi.saveBrand(kit);
  if (!answer.ok) {
    toast(store, 'Could not save the brand kit', 'error');
    return undefined;
  }
  store.set({ brandKit: answer.kit });
  return answer.kit;
}

function lookSection(ctx: InspectorCtx, f: BrandForm): HTMLElement {
  const logo =
    f.kit.logoPath === undefined
      ? null
      : h('img', { class: 'brand-logo', src: mediaUrl(f.kit.logoPath), alt: 'Logo' });
  return section('Look', [
    field('Name', f.name),
    field('Colours', colourRow(f)),
    field('Logo image', f.logo, 'A path on this computer (PNG or JPG).'),
    logo,
    field('Caption preset', f.preset),
    field('Fonts', f.fonts, 'Installed through the asset library (OFL fonts).'),
    textButton('Install the fonts', () => {
      void producerApi.installFonts().then((a) => {
        toast(ctx.store, a.text ?? 'Fonts installed', a.ok ? 'info' : 'error');
      });
    }),
  ]);
}

function soundSection(f: BrandForm): HTMLElement {
  return section('Sound and words', [
    field('Default music', f.music),
    field('Music gain (dB)', f.gain),
    field(
      'Vocabulary',
      f.vocabulary,
      'One per line: heard = written, e.g. "reel smith = Reelsmith". Fixes captions wherever it is said.',
    ),
  ]);
}

function introOutro(ctx: InspectorCtx, f: BrandForm): HTMLElement {
  const joinWithClip = () => {
    const source = ctx.state.analysis?.media.path;
    const kit = readKit(f);
    const paths = [kit.introPath, source, kit.outroPath].filter(
      (p): p is string => p !== undefined,
    );
    if (source === undefined || paths.length < 2) {
      toast(ctx.store, 'Add an intro or an outro clip first', 'error');
      return;
    }
    void save(ctx.store, kit).then(() => joinAndOpen(ctx.store, paths));
  };
  return section('Intro and outro', [
    field('Intro clip', f.intro),
    field('Outro clip', f.outro),
    textButton('New edit with intro and outro', joinWithClip),
  ]);
}

export function brandTab(ctx: InspectorCtx): HTMLElement[] {
  const f = brandFields(ctx);
  const apply = () =>
    void save(ctx.store, readKit(f)).then((kit) =>
      kit === undefined ? undefined : applyBrand(ctx.store),
    );
  return [
    lookSection(ctx, f),
    soundSection(f),
    introOutro(ctx, f),
    section('Use it', [
      checkbox('Apply to every new clip', f.kit.applyToNew, (on) => {
        f.applyToNew = on;
      }),
      h('div', { class: 'btn-row' }, [
        textButton(
          'Save kit',
          () =>
            void save(ctx.store, readKit(f)).then((k) => {
              if (k !== undefined) toast(ctx.store, 'Brand kit saved');
            }),
        ),
        textButton('Apply to this reel', apply, 'primary'),
      ]),
      h('p', {
        class: 'hint',
        text: 'Music, caption preset and vocabulary go on the reel as one step you can undo. Colours and the logo are kept in the kit until the plan has a place for them.',
      }),
    ]),
  ];
}
