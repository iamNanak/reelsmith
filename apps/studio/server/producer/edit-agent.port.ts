// The "edit agent" port: a comment on part of the reel in, revise commands out. The engine never
// calls an LLM, so an agent is either deterministic rules or an optional model behind this port.
import type { Analysis, EditPlan } from '@reelsmith/schema';

export type Command = { readonly op: string } & Record<string, unknown>;

/** What the comment is about: a span of words (captions, a timeline span) or a timeline item. */
export type CommentTarget =
  | { readonly kind: 'words'; readonly startWord: number; readonly endWord: number }
  | {
      readonly kind: 'item';
      /** The plan path of the item, e.g. `visuals[0]`, `audio.sfx[1]`. */
      readonly path: string;
      readonly startMs: number;
      readonly endMs: number;
      readonly label?: string;
    };

export interface CommentContext {
  readonly comment: string;
  readonly target: CommentTarget;
  readonly plan: EditPlan;
  readonly words: Analysis['transcript']['words'];
  /** Sound effects from list_assets, for "add a whoosh here". */
  readonly sounds: readonly { readonly id: string; readonly title: string }[];
  /** The caption size the style draws today, for "make this bigger". */
  readonly captionSizePx: number;
}

export type AgentAnswer =
  | {
      readonly kind: 'edit';
      readonly commands: readonly Command[];
      readonly source: string;
      /** Something the person should know about how the comment was read. */
      readonly note?: string;
    }
  | {
      readonly kind: 'none';
      readonly message: string;
      /** No phrasing matched at all: another agent may still understand it. */
      readonly unmatched?: boolean;
    };

export interface EditAgent {
  readonly name: string;
  propose(ctx: CommentContext): Promise<AgentAnswer>;
}

export function none(message: string, unmatched = false): AgentAnswer {
  return unmatched ? { kind: 'none', message, unmatched } : { kind: 'none', message };
}

export function edit(commands: readonly Command[], note?: string): AgentAnswer {
  return note === undefined
    ? { kind: 'edit', commands, source: 'rules' }
    : { kind: 'edit', commands, source: 'rules', note };
}
