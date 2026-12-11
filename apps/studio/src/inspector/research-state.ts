// What the research panel remembers between draws, per clip. The record itself lives on disk
// (the tools save it); this keeps the forms, the stills and the last answers of this visit.
import { toast } from '../actions.js';
import type { LabelledImage } from '../feature-api.js';
import { researchApi } from '../research-api.js';
import type { Store } from '../store.js';
import {
  cleanEyes,
  emptyDraft,
  type CandidateDraft,
  type Eyes,
  type MomentDraft,
} from './research-forms.js';
import type { RApproval, RRecord } from './research-model.js';
import { refresh } from './panel-kit.js';
import { rememberedId } from './research-memory.js';

export interface Looked {
  eyes: Eyes;
  confirmed: boolean;
}

export interface ResearchState {
  analysisId?: string;
  status: 'idle' | 'loading' | 'loaded' | 'failed';
  record?: RRecord;
  topic: string;
  subjects: string;
  /** Per beat id. */
  drafts: Map<string, CandidateDraft>;
  /** Per candidate id. */
  moments: Map<string, MomentDraft>;
  /** Per window id: the three stills from the last check. */
  stills: Map<string, LabelledImage[]>;
  looked: Map<string, Looked>;
  proxies: Set<string>;
  height: number;
  approval?: RApproval;
  dryRun?: readonly (readonly string[])[];
  /** The tool's own words when a download could not run (e.g. yt-dlp missing). */
  downloadProblem?: { code: string; text: string };
  placed: string[];
  credits?: { path: string; text: string };
}

const state: ResearchState = fresh();

function fresh(): ResearchState {
  return {
    status: 'idle',
    topic: '',
    subjects: '',
    drafts: new Map(),
    moments: new Map(),
    stills: new Map(),
    looked: new Map(),
    proxies: new Set(),
    height: 1080,
    placed: [],
  };
}

/** The panel's state for this clip; a new clip starts it over. */
export function researchFor(analysisId: string): ResearchState {
  if (state.analysisId !== analysisId) {
    delete state.record;
    delete state.approval;
    delete state.dryRun;
    delete state.downloadProblem;
    delete state.credits;
    Object.assign(state, fresh(), { analysisId });
  }
  return state;
}

export function draftFor(s: ResearchState, beat: string): CandidateDraft {
  let d = s.drafts.get(beat);
  if (d === undefined) {
    d = emptyDraft();
    s.drafts.set(beat, d);
  }
  return d;
}

export function momentFor(s: ResearchState, candidate: string): MomentDraft {
  let m = s.moments.get(candidate);
  if (m === undefined) {
    m = { inSec: '', outSec: '' };
    s.moments.set(candidate, m);
  }
  return m;
}

export function lookedFor(s: ResearchState, windowId: string): Looked {
  let l = s.looked.get(windowId);
  if (l === undefined) {
    l = { eyes: cleanEyes(), confirmed: false };
    s.looked.set(windowId, l);
  }
  return l;
}

/** Reads the clip's saved record (after every tool call, and once when the tab opens). */
export async function reloadRecord(store: Store, s: ResearchState): Promise<void> {
  const analysisId = s.analysisId;
  if (analysisId === undefined) return;
  if (s.status === 'idle') s.status = 'loading';
  try {
    const { record } = await researchApi.saved(analysisId, rememberedId(analysisId));
    if (s.analysisId !== analysisId) return;
    if (record === null) delete s.record;
    else s.record = record;
    if (record !== null && s.topic === '') {
      s.topic = record.topic;
      s.subjects = record.subjects.join(', ');
    }
    s.status = 'loaded';
  } catch (error) {
    s.status = 'failed';
    toast(store, error instanceof Error ? error.message : String(error), 'error');
  }
  refresh(store);
}
