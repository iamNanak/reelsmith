// One-click fixes for problems. The engine's hint carries the numbers as fixed text
// (`bottomY: N`), so a pure parser reads them and the schema needs no fix field.
import type { PlanIssue } from '@reelsmith/schema';
import type { Edit } from './commands.js';

export interface ProblemAction {
  readonly label: string;
  readonly edit: Edit;
}

/** The integer in the hint's `bottomY: N`, or undefined when it is absent or malformed. */
export function parseBottomY(hint: string | undefined): number | undefined {
  const match = /bottomY:\s*(\d+)(?![\d.])/.exec(hint ?? '');
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

function sourceCaptionActions(issue: PlanIssue): ProblemAction[] {
  const off: ProblemAction = {
    label: 'Turn captions off',
    edit: {
      commands: [{ op: 'set_captions_enabled', enabled: false }],
      description: 'Captions off',
    },
  };
  const bottomY = parseBottomY(issue.hint);
  if (bottomY === undefined) return [off];
  const top: ProblemAction = {
    label: 'Move captions to top',
    edit: {
      commands: [{ op: 'set_caption_tweaks', tweaks: { bottomY } }],
      description: 'Move captions to top',
    },
  };
  return [off, top];
}

/** The fixes a problem offers; every code without a fix gets none. */
export function problemActions(issue: PlanIssue): ProblemAction[] {
  return issue.code === 'SOURCE_HAS_CAPTIONS' ? sourceCaptionActions(issue) : [];
}
