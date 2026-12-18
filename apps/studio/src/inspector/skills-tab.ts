// Skills: add the creative skills Reelsmith bundles to the user's own agent, one click each.
// The list is kept in module state and loaded once; the inspector redraws on refresh().
import { toast } from '../actions.js';
import {
  cardAction,
  loadAgent,
  STORE_AGENTS,
  type SkillCard,
  type StoreAgent,
} from '../skills-model.js';
import { AGENT_STORAGE_KEY } from '../skills-model.js';
import { h, section } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import type { InspectorCtx } from './context.js';
import { emptyNote } from './context.js';
import { refresh, segmented } from './panel-kit.js';

interface SkillsState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  skills: SkillCard[];
  busy?: string | undefined;
  error?: string;
}

const state: SkillsState = { status: 'idle', skills: [] };

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

let agent: StoreAgent = loadAgent(storage());

async function call<T>(path: string, body?: unknown): Promise<T> {
  const init = body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) };
  const res = await fetch(path, { ...init, headers: { 'content-type': 'application/json' } });
  const json = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? `HTTP ${String(res.status)}`);
  return json;
}

async function load(ctx: InspectorCtx): Promise<void> {
  state.status = 'loading';
  try {
    state.skills = (await call<{ skills: SkillCard[] }>('/api/skills')).skills;
    state.status = 'ready';
  } catch (error) {
    state.status = 'error';
    state.error = error instanceof Error ? error.message : String(error);
  }
  refresh(ctx.store);
}

async function change(ctx: InspectorCtx, req: { id: string; op: 'add' | 'remove' }) {
  state.busy = req.id;
  refresh(ctx.store);
  try {
    await call(`/api/skills/${req.op}`, { id: req.id, agent });
    const name = STORE_AGENTS.find((a) => a.value === agent)?.label ?? agent;
    toast(ctx.store, req.op === 'add' ? `Added to ${name}` : `Removed from ${name}`);
  } catch (error) {
    toast(ctx.store, error instanceof Error ? error.message : String(error));
  }
  state.busy = undefined;
  await load(ctx);
}

function card(ctx: InspectorCtx, skill: SkillCard): HTMLElement {
  const action = cardAction(skill.status[agent]);
  const control =
    'note' in action
      ? h('p', { class: 'hint', text: action.note })
      : textButton(
          state.busy === skill.id ? 'Working…' : action.label,
          () => void change(ctx, { id: skill.id, op: action.op }),
          action.op === 'add' ? 'primary' : '',
        );
  if (control instanceof HTMLButtonElement) control.disabled = state.busy !== undefined;
  const source = h('a', {
    href: skill.source,
    target: '_blank',
    rel: 'noreferrer',
    text: 'Source',
  });
  return h('li', { class: 'skill-card' }, [
    h('div', { class: 'skill-main' }, [
      h('strong', { text: skill.name }),
      h('span', { class: 'muted', text: skill.blurb }),
      h('span', { class: 'skill-meta' }, [h('span', { text: skill.license }), source]),
    ]),
    control,
  ]);
}

function agentPicker(ctx: InspectorCtx): HTMLElement {
  return segmented({
    label: 'Your agent',
    options: STORE_AGENTS,
    value: agent,
    onChange: (value) => {
      agent = value;
      storage()?.setItem(AGENT_STORAGE_KEY, value);
      void load(ctx);
    },
  });
}

export function skillsTab(ctx: InspectorCtx): HTMLElement[] {
  if (state.status === 'idle') void load(ctx);
  if (state.status === 'idle' || state.status === 'loading')
    return [emptyNote('Loading the skills…')];
  if (state.status === 'error')
    return [emptyNote(`Couldn’t load the skills: ${state.error ?? ''}`)];
  return [
    section('Add to', [agentPicker(ctx)]),
    section('Skills', [
      h(
        'ul',
        { class: 'skill-list' },
        state.skills.map((s) => card(ctx, s)),
      ),
      emptyNote('Your agent picks up a new skill the next time it starts.'),
    ]),
  ];
}
