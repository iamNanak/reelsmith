import type { PlanIssue } from '@reelsmith/schema';
import { el, panelTitle } from '../dom.js';
import type { ViewModel } from '../model.js';

function issueItem(issue: PlanIssue): HTMLElement {
  const label = issue.severity === 'error' ? 'ERROR' : 'WARNING';
  const children: Node[] = [
    el('div', { className: 'issue-line' }, [
      el('span', { className: `severity severity-${issue.severity}`, text: label }),
      el('code', { className: 'issue-code', text: issue.code }),
      el('code', {
        className: 'issue-path',
        text: issue.path === '' ? '(whole plan)' : issue.path,
      }),
    ]),
    el('p', { className: 'issue-message', text: issue.message }),
  ];
  if (issue.hint !== undefined) {
    children.push(el('p', { className: 'issue-hint', text: `Hint: ${issue.hint}` }));
  }
  return el('li', { className: `issue issue-${issue.severity}` }, children);
}

function summary(issues: readonly PlanIssue[]): HTMLElement {
  if (issues.length === 0) {
    return el('p', { className: 'valid', text: '✓ Plan is valid' });
  }
  const errors = issues.filter((issue) => issue.severity === 'error').length;
  const warnings = issues.length - errors;
  return el('p', {
    className: errors > 0 ? 'invalid' : 'warned',
    text: `${String(errors)} error(s), ${String(warnings)} warning(s)`,
  });
}

export function renderIssues(model: ViewModel): Node[] {
  const issues = model.issues();
  const stage = model.plan === undefined ? 'parseEditPlan' : 'checkPlanAgainstAnalysis';
  return [
    panelTitle('issues-title', 'Issues'),
    el('p', { className: 'muted', text: `From ${stage}` }),
    summary(issues),
    el('ul', { className: 'issue-list' }, issues.map(issueItem)),
  ];
}
