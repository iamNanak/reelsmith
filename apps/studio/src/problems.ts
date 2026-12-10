// The problems list (plan_edit / revise warnings, rejected edits, local plan checks) and the
// edit history. Clicking a problem selects the timeline item it belongs to.
import type { PlanIssue } from '@reelsmith/schema';
import type { StudioState } from './store.js';
import { h } from './ui/dom.js';
import { icon } from './ui/icons.js';

function title(name: Parameters<typeof icon>[0], text: string, extra?: HTMLElement): HTMLElement {
  return h('h2', { class: 'side-title' }, [icon(name, 16), h('span', { text }), extra ?? null]);
}

function historyItem(line: string): HTMLElement {
  const current = line.includes('← current');
  return h('li', { class: current ? 'current' : '', text: line.replace('← current', '').trim() });
}

export function createProblems(onPick: (issue: PlanIssue) => void) {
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
    const items = issues.map((issue) => problemItem(issue, onPick));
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

function problemItem(issue: PlanIssue, onPick: (issue: PlanIssue) => void): HTMLElement {
  const button = h('button', { type: 'button', class: `problem sev-${issue.severity}` }, [
    h('span', { class: 'sev', text: issue.severity === 'error' ? 'Error' : 'Warning' }),
    h('code', { text: issue.code }),
    h('span', { class: 'msg', text: issue.message }),
    issue.hint === undefined ? null : h('span', { class: 'hint', text: issue.hint }),
    issue.path === '' ? null : h('code', { class: 'path', text: issue.path }),
  ]);
  button.addEventListener('click', () => {
    onPick(issue);
  });
  return h('li', {}, [button]);
}
