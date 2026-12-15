import type { CutNotes } from '@reelsmith/analyze';
import type { Analysis, EditPlan, EngineError, FaceTrack, Result } from '@reelsmith/schema';
import type { BrandTerm } from '../domain/brand-terms.js';
import type { SavedBurnedCaptions } from '../domain/burned-captions.js';
import type { StoredBrollPlan } from '../domain/broll-plan-record.js';
import type { RevisionLog } from '../domain/revision-log.js';
import type { LearnedStyleResult } from './style-learner.port.js';

/** Size and modification time of the clip when it was analysed: a cheap freshness check. */
interface ClipStamp {
  readonly sizeBytes: number;
  readonly mtimeMs: number;
}

export interface StoredAnalysis {
  readonly analysis: Analysis;
  readonly stamp: ClipStamp;
}

/**
 * The working folder `<REELSMITH_HOME>/.work` (analyses and plans by id) and the reels folder
 * `<REELSMITH_HOME>`. Every write is atomic and stays under REELSMITH_HOME.
 */
export interface WorkStore {
  /** `<REELSMITH_HOME>/.work`, handed to the analyzer as its workDir. */
  readonly workDir: string;
  /** `<REELSMITH_HOME>`, where finished reels go. */
  readonly reelsDir: string;
  saveAnalysis(stored: StoredAnalysis): Promise<void>;
  /** ANALYSIS_NOT_FOUND when unknown or unreadable. */
  loadAnalysis(analysisId: string): Promise<Result<StoredAnalysis, EngineError>>;
  /** Saved as `.work/<analysisId>/plan-<hash>.json`. */
  savePlan(req: { analysisId: string; planId: string; plan: EditPlan }): Promise<void>;
  /** PLAN_NOT_FOUND when unknown. */
  loadPlan(planId: string): Promise<Result<EditPlan, EngineError>>;
  /** A path in the reels folder with this file name that is not taken ("take1 (2).mp4"). */
  freeReelPath(fileName: string): Promise<string>;
  /**
   * Free paths for files that belong together (one reel in several canvases): the same
   * " (n)" suffix on every name, so "take1.mp4" and "take1 16x9.mp4" stay a pair.
   */
  freeReelPaths(fileNames: readonly string[]): Promise<string[]>;
  /** Saved as `.work/styles/<id>.json`; a later clone with the same id replaces it. */
  saveStyleProfile(learned: LearnedStyleResult): Promise<void>;
  /** STYLE_PROFILE_NOT_FOUND when unknown. */
  loadStyleProfile(id: string): Promise<Result<LearnedStyleResult, EngineError>>;
  listStyleProfileIds(): Promise<string[]>;
  /** A clip's edit history (`.work/<analysisId>/revisions.json`); undefined when none. */
  loadRevisions(analysisId: string): Promise<RevisionLog | undefined>;
  saveRevisions(analysisId: string, log: RevisionLog): Promise<void>;
  /** The user's brand vocabulary (`.work/brand-vocabulary.json`); empty when none. */
  loadBrandTerms(): Promise<BrandTerm[]>;
  saveBrandTerms(terms: readonly BrandTerm[]): Promise<void>;
  /** Saved as `.work/broll-plans/<id>.json` (plan_broll). */
  saveBrollPlan(plan: StoredBrollPlan): Promise<void>;
  /** BROLL_PLAN_NOT_FOUND when unknown or unreadable. */
  loadBrollPlan(id: string): Promise<Result<StoredBrollPlan, EngineError>>;
  /**
   * Writes a text file (a subtitle file) atomically as UTF-8 without a BOM, replacing any file
   * of that name. PATH_OUTSIDE_HOME (nothing written) when the path is outside REELSMITH_HOME.
   */
  writeReelText(path: string, text: string): Promise<Result<void, EngineError>>;
  /** Removes a file if it exists; paths outside REELSMITH_HOME are ignored. */
  removeFile(path: string): Promise<void>;
  /** Why analyze suggested its cuts (`.work/<analysisId>/cut-notes.json`); undefined when none. */
  loadCutNotes(analysisId: string): Promise<CutNotes | undefined>;
  /** The face track analyze wrote (`.work/<analysisId>/face-track.json`); undefined when none. */
  loadFaceTrack(analysisId: string): Promise<FaceTrack | undefined>;
  /**
   * Burned-in captions found in the source (`.work/<analysisId>/burned-captions.json`), worked
   * out once by the plan check, or `{ status: 'unknown' }` when its frames could not be read;
   * undefined when not checked yet or unreadable.
   */
  loadBurnedCaptions(analysisId: string): Promise<SavedBurnedCaptions | undefined>;
  saveBurnedCaptions(analysisId: string, saved: SavedBurnedCaptions): Promise<void>;
}

export interface FileFacts {
  /** Symlinks resolved: the identity of the file. */
  readonly realPath: string;
  readonly sizeBytes: number;
  readonly mtimeMs: number;
}

export interface FileInspector {
  /**
   * Resolves and checks that a file can be read. Codes: CLIP_NOT_FOUND, NOT_A_FILE,
   * CLIP_NOT_READABLE (macOS privacy; the hint names the System Settings fix).
   */
  inspect(path: string): Promise<Result<FileFacts, EngineError>>;
  sha256(path: string): Promise<string>;
  freeBytes(dir: string): Promise<number>;
}

export interface Hasher {
  /** Lowercase hex SHA-256 of UTF-8 text. */
  sha256Hex(text: string): string;
}
