import type { RhythmIssue } from './broll-rhythm.js';
import type { Cadence } from './director-cadence.js';
import type { BrollRoute, DirectorBeat } from './director-types.js';

/** A director's plan saved for approval: plan_broll writes it, source_broll reads it. */
export interface StoredBrollPlan {
  readonly version: 1;
  /** `bp-<hash>`. */
  readonly id: string;
  readonly analysisId: string;
  readonly planId?: string;
  readonly cadence: Cadence;
  readonly routes: readonly BrollRoute[];
  readonly durationMs: number;
  readonly beats: readonly DirectorBeat[];
  readonly issues: readonly RhythmIssue[];
  readonly shares: {
    readonly speakerMs: number;
    readonly overlayMs: number;
    readonly coverMs: number;
    /** Documentary plans; absent in plans saved before stages. */
    readonly stageMs?: number;
  };
}

export function brollPlanIdFromHash(hash: string): string {
  return `bp-${hash.slice(0, 16)}`;
}

export const BROLL_PLAN_ID = /^bp-[0-9a-f]{16}$/u;
