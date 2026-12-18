// Pure helpers for the skill store tab: the remembered agent and what each card offers.
export const STORE_AGENTS = [
  { value: 'claude', label: 'Claude Code' },
  { value: 'codex', label: 'Codex' },
  { value: 'opencode', label: 'OpenCode' },
] as const;

export type StoreAgent = (typeof STORE_AGENTS)[number]['value'];
export type SkillStatus = 'installed' | 'absent' | 'taken';

export interface SkillCard {
  readonly id: string;
  readonly name: string;
  readonly blurb: string;
  readonly license: string;
  readonly source: string;
  readonly status: Record<StoreAgent, SkillStatus>;
}

export const AGENT_STORAGE_KEY = 'reelsmith.skills.agent';

export function loadAgent(storage: Pick<Storage, 'getItem'> | undefined): StoreAgent {
  const saved = storage?.getItem(AGENT_STORAGE_KEY);
  return STORE_AGENTS.find((a) => a.value === saved)?.value ?? 'claude';
}

/** The card's button for this agent, or a note when the store must leave the folder alone. */
export function cardAction(
  status: SkillStatus,
): { op: 'add' | 'remove'; label: string } | { note: string } {
  if (status === 'installed') return { op: 'remove', label: 'Remove' };
  if (status === 'absent') return { op: 'add', label: 'Add' };
  return { note: 'You already have your own skill with this name, so the store leaves it alone.' };
}
