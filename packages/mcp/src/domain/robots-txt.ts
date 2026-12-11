/**
 * robots.txt as RFC 9309 reads it: the group for our agent token (else `*`), and the longest
 * matching Allow or Disallow rule wins (Allow on a tie). `*` and `$` work in paths.
 */

interface Rule {
  readonly allow: boolean;
  readonly path: string;
}

interface Group {
  readonly agents: string[];
  readonly rules: Rule[];
}

interface Parsed {
  readonly groups: Group[];
  current?: Group;
  lastWasAgent: boolean;
}

function addLine(state: Parsed, key: string, value: string): void {
  if (key === 'user-agent') {
    if (state.current === undefined || !state.lastWasAgent) {
      state.current = { agents: [], rules: [] };
      state.groups.push(state.current);
    }
    state.current.agents.push(value.toLowerCase());
    state.lastWasAgent = true;
    return;
  }
  state.lastWasAgent = false;
  if (state.current !== undefined && (key === 'allow' || key === 'disallow') && value !== '')
    state.current.rules.push({ allow: key === 'allow', path: value });
}

function groupsOf(text: string): Group[] {
  const state: Parsed = { groups: [], lastWasAgent: false };
  for (const raw of text.split(/\r?\n/u)) {
    const match = /^([a-z-]+)\s*:\s*(.*)$/iu.exec(raw.replace(/#.*$/u, '').trim());
    if (match !== null) addLine(state, (match[1] ?? '').toLowerCase(), (match[2] ?? '').trim());
  }
  return state.groups;
}

function matches(rule: string, path: string): boolean {
  const pattern = rule
    .replace(/[.+?^{}()|[\]\\]/gu, '\\$&')
    .replace(/\*/gu, '.*')
    .replace(/\\\$$|\$$/u, '$');
  return new RegExp(`^${pattern}`, 'u').test(path);
}

/** True when `agent` may fetch `path` (path plus query) under these robots rules. */
export function robotsAllow(text: string, agent: string, path: string): boolean {
  const groups = groupsOf(text);
  const token = agent.toLowerCase();
  const own = groups.filter((g) => g.agents.some((a) => a !== '*' && token.includes(a)));
  const chosen = own.length > 0 ? own : groups.filter((g) => g.agents.includes('*'));
  const rules = chosen.flatMap((g) => g.rules).filter((r) => matches(r.path, path));
  const best = rules.sort(
    (a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow),
  )[0];
  return best?.allow ?? true;
}
