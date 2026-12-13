// Named versions: name the current edit ("v2 – punchy"), see every version with its thumbnail,
// restore one in a click. A restore is a new step in the history; nothing is lost.
import { snapshot } from '../player/frame-grab.js';
import type { InspectorCtx } from '../inspector/context.js';
import { field, h, input, section } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import { restoreVersion, saveVersion } from './producer-actions.js';
import type { VersionView } from './producer-api.js';
import { versionName } from './pure.js';

function when(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

function versionCard(ctx: InspectorCtx, v: VersionView): HTMLElement {
  const current = v.planId === ctx.state.planId;
  const thumb =
    v.thumb === undefined
      ? h('div', { class: 'version-thumb empty' })
      : h('img', { class: 'version-thumb', src: v.thumb, alt: '' });
  const restore = textButton(
    current ? 'Current' : 'Restore',
    () => void restoreVersion(ctx.store, v.id),
    current ? '' : 'primary',
  );
  restore.disabled = current;
  return h('li', { class: `version-card${current ? ' current' : ''}` }, [
    thumb,
    h('div', { class: 'version-main' }, [
      h('strong', { text: v.name }),
      h('span', { class: 'muted', text: when(v.createdAt) }),
    ]),
    restore,
  ]);
}

export function versionsTab(ctx: InspectorCtx): HTMLElement[] {
  const name = input({
    placeholder: versionName('', ctx.state.versions.length),
    'aria-label': 'Version name',
  });
  const save = () => {
    const video = document.querySelector<HTMLVideoElement>('.player-video');
    const thumb = video === null ? undefined : snapshot(video, 240);
    const label = versionName(name.value, ctx.state.versions.length);
    void saveVersion(ctx.store, thumb === undefined ? { name: label } : { name: label, thumb });
  };
  const versions = [...ctx.state.versions].reverse();
  return [
    section('Name this version', [
      field('Name', name),
      textButton('Save version', save, 'primary'),
    ]),
    section(`Versions (${String(versions.length)})`, [
      versions.length === 0
        ? h('p', {
            class: 'hint',
            text: 'Name a version to come back to it later. Restoring adds a step, so you can undo it.',
          })
        : h(
            'ol',
            { class: 'list versions' },
            versions.map((v) => versionCard(ctx, v)),
          ),
    ]),
  ];
}
