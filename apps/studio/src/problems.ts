// The problems list (plan_edit / revise warnings, rejected edits, local plan checks) and the
// edit history. Clicking a problem selects the timeline item it belongs to.
import type { PlanIssue } from '@reelsmith/schema';
import type { StudioState } from './store.js';
import { h } from './ui/dom.js';
import { icon } from './ui/icons.js';
import type { Edit } from './commands.js';
import { problemActions } from './problem-actions.js';
import { issueGroup, issueItem, itemLink } from './issue-target.js';

function title(name: Parameters<typeof icon>[0], text: string, extra?: HTMLElement): HTMLElement {
  return h('h2', { class: 'side-title' }, [icon(name, 16), h('span', { text }), extra ?? null]);
}

function historyItem(line: string): HTMLElement {
  const current = line.includes('← current');
  return h('li', { class: current ? 'current' : '', text: line.replace('← current', '').trim() });
}

export function createProblems(onPick: (issue: PlanIssue) => void, onFix: (edit: Edit) => void) {
  const list = h('ul', { class: 'problems-list' });
  const count = h('span', { class: 'count' });
  const history = h('ol', { class: 'history-list' });
  const changes = h('ul', { class: 'changes-list', 'aria-live': 'polite' });
  const element = h('aside', { class: 'side', 'aria-label': 'Problems and history' }, [
    title('problems', 'Problems', count),
    list,
    title('sparkle', 'Last change'),
    changes,
    title('undo', 'History'),
    history,
  ]);
  const render = (state: StudioState): void => {
    const issues = [...state.issues, ...state.render.warnings];
    count.textContent = String(issues.length);
    const items = grouped(issues).map((entry) =>
      typeof entry === 'string'
        ? h('li', { class: 'problem-group', text: entry })
        : problemItem(entry, { onPick, onFix, link: linkFor(state, entry) }),
    );
    list.replaceChildren(
      ...(items.length === 0 ? [h('li', { class: 'ok', text: 'No problems' })] : items),
    );
    changes.replaceChildren(
      ...state.lastChanges.slice(0, 6).map((c) => h('li', { text: c.trim() })),
    );
    history.replaceChildren(...state.history.lines.map(historyItem));
  };
  return { element, render };
}

/** Issues in groups (talking-head limits, output check, the rest); a heading when mixed. */
function grouped(issues: readonly PlanIssue[]): (PlanIssue | string)[] {
  const order = ['Plan', 'Talking-head limits', 'Output check'] as const;
  const groups = order.map((g) => ({ g, list: issues.filter((i) => issueGroup(i) === g) }));
  const used = groups.filter((x) => x.list.length > 0);
  if (used.length <= 1 && used[0]?.g === 'Plan') return [...issues];
  return used.flatMap((x) => [x.g, ...x.list]);
}

function linkFor(state: StudioState, issue: PlanIssue): string | undefined {
  const { plan, analysis } = state;
  if (plan === undefined || analysis === undefined) return undefined;
  const item = issueItem({ plan, analysis }, issue);
  return item === undefined ? undefined : itemLink(item);
}

function problemItem(
  issue: PlanIssue,
  req: {
    onPick: (issue: PlanIssue) => void;
    onFix: (edit: Edit) => void;
    link: string | undefined;
  },
): HTMLElement {
  const onPick = req.onPick;
  const button = h('button', { type: 'button', class: `problem sev-${issue.severity}` }, [
    h('span', { class: 'sev', text: issue.severity === 'error' ? 'Error' : 'Warning' }),
    h('code', { text: issue.code }),
    h('span', { class: 'msg', text: issue.message }),
    issue.hint === undefined ? null : h('span', { class: 'hint', text: issue.hint }),
    issue.path === '' ? null : h('code', { class: 'path', text: issue.path }),
    req.link === undefined ? null : h('span', { class: 'problem-link', text: req.link }),
  ]);
  button.addEventListener('click', () => {
    onPick(issue);
  });
  return h('li', {}, [button, fixButtons(issue, req.onFix)]);
}

/** Fix buttons sit beside the problem button (never inside it), so a click only fixes. */
function fixButtons(issue: PlanIssue, onFix: (edit: Edit) => void): HTMLElement | null {
  const actions = problemActions(issue);
  if (actions.length === 0) return null;
  const buttons = actions.map((action) => {
    const b = h('button', { type: 'button', class: 'problem-fix', text: action.label });
    b.addEventListener('click', () => {
      onFix(action.edit);
    });
    return b;
  });
  return h('div', { class: 'problem-fixes' }, buttons);
}
