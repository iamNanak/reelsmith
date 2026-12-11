import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { proxyItems, sectionItems } from '../domain/broll-approval.js';
import type {
  ApprovalList,
  DownloadedFile,
  DownloadItem,
  ResearchRecord,
} from '../domain/broll-research.js';
import { canonicalJson } from '../domain/plan-input.js';
import type { BrollResearchKit } from '../ports/broll-research.port.js';
import type { Clock } from '../ports/clock.port.js';
import type { Hasher } from '../ports/work-store.port.js';

export interface DownloadDeps {
  readonly kit: BrollResearchKit;
  readonly hasher: Hasher;
  readonly clock: Clock;
}

export interface PlanDownloadRequest {
  readonly researchId: string;
  readonly kind: 'proxy' | 'sections';
  /** Proxy lists: the candidates to fetch low-res copies of. */
  readonly candidates?: readonly string[] | undefined;
  /** Section lists: the height to fetch at (1080 or 2160). */
  readonly height: number;
}

function itemsFor(
  record: ResearchRecord,
  req: PlanDownloadRequest,
): Result<DownloadItem[], EngineError> {
  if (req.kind === 'sections')
    return ok(
      sectionItems({ candidates: record.candidates, windows: record.windows, height: req.height }),
    );
  const wanted = req.candidates ?? [];
  const unknown = wanted.find((id) => !record.candidates.some((c) => c.id === id));
  if (unknown !== undefined)
    return err(
      engineError('BROLL_CANDIDATE_UNKNOWN', `There is no candidate "${unknown}" in ${record.id}.`),
    );
  return ok(proxyItems(record.candidates.filter((c) => wanted.includes(c.id))));
}

/**
 * The list the user approves before anything is downloaded: file names, sources and
 * estimated sizes, with a token that names exactly this list. Nothing is fetched here.
 */
export async function planDownload(
  deps: DownloadDeps,
  req: PlanDownloadRequest,
): Promise<Result<{ record: ResearchRecord; approval: ApprovalList }, EngineError>> {
  const loaded = await deps.kit.store.load(req.researchId);
  if (!loaded.ok) return loaded;
  const items = itemsFor(loaded.value, req);
  if (!items.ok) return items;
  if (items.value.length === 0)
    return err(
      engineError(
        'BROLL_NOTHING_TO_DOWNLOAD',
        req.kind === 'sections' ? 'No window has passed QC yet.' : 'No candidates were named.',
        req.kind === 'sections'
          ? 'Run check_broll_window until windows pass, then plan the sections.'
          : 'Pass the candidate ids to fetch proxies for.',
      ),
    );
  const body = canonicalJson({ id: req.researchId, kind: req.kind, items: items.value });
  const token = `ok-${deps.hasher.sha256Hex(body).slice(0, 10)}`;
  const approval: ApprovalList = { kind: req.kind, items: items.value, token };
  const record = { ...loaded.value, approval };
  const saved = await deps.kit.store.save(record);
  return saved.ok ? ok({ record, approval }) : saved;
}

function notApproved(record: ResearchRecord, token: string): EngineError | undefined {
  if (record.approval !== undefined && record.approval.token === token) return undefined;
  return engineError(
    'BROLL_NOT_APPROVED',
    record.approval === undefined
      ? 'There is no approved download list for this research.'
      : `Token "${token}" does not match the last list shown (${record.approval.token}).`,
    'Call plan_broll_download, show the user every file, source and size, and pass its token only after the user says yes.',
  );
}

export interface DownloadOutcome {
  readonly record: ResearchRecord;
  readonly done: readonly DownloadedFile[];
  readonly left: readonly DownloadItem[];
  readonly commands: readonly (readonly string[])[];
}

function already(record: ResearchRecord, item: DownloadItem): boolean {
  return record.downloads.some(
    (d) => d.fileName === item.fileName && d.candidate === item.candidate,
  );
}

function fileOf(item: DownloadItem, path: string): DownloadedFile {
  return {
    fileName: item.fileName,
    candidate: item.candidate,
    kind: item.kind,
    path,
    ...(item.fromSec === undefined ? {} : { fromSec: item.fromSec }),
    ...(item.toSec === undefined ? {} : { toSec: item.toSec }),
  };
}

/**
 * Downloads the approved list, one file at a time, until `budgetMs` runs out; files already
 * on disk are skipped, so calling again with the same token carries on. `dryRun` only returns
 * the commands it would run.
 */
export async function runDownload(
  deps: DownloadDeps,
  req: {
    readonly researchId: string;
    readonly token: string;
    readonly dryRun: boolean;
    readonly budgetMs: number;
    readonly signal?: AbortSignal | undefined;
  },
): Promise<Result<DownloadOutcome, EngineError>> {
  const loaded = await deps.kit.store.load(req.researchId);
  if (!loaded.ok) return loaded;
  const refused = notApproved(loaded.value, req.token);
  if (refused !== undefined) return err(refused);
  const folder = deps.kit.store.folderFor(req.researchId);
  const items = (loaded.value.approval?.items ?? []).filter((i) => !already(loaded.value, i));
  const commands = items
    .filter((i) => i.kind !== 'on-disk')
    .map((i) => deps.kit.downloader.command(i, folder));
  if (req.dryRun) return ok({ record: loaded.value, done: [], left: items, commands });
  const tool = await deps.kit.downloader.available();
  const needsTool = items.some((i) => i.kind !== 'on-disk');
  if (needsTool && !tool.ok) return tool;
  return fetchAll(deps, { record: loaded.value, items, folder, commands, ...req });
}

async function fetchAll(
  deps: DownloadDeps,
  at: {
    record: ResearchRecord;
    items: readonly DownloadItem[];
    folder: string;
    commands: readonly (readonly string[])[];
    budgetMs: number;
    signal?: AbortSignal | undefined;
  },
): Promise<Result<DownloadOutcome, EngineError>> {
  const stopAt = deps.clock.now() + at.budgetMs;
  const done: DownloadedFile[] = [];
  let failed: EngineError | undefined;
  for (const item of at.items) {
    if (deps.clock.now() > stopAt) break;
    const path =
      item.kind === 'on-disk'
        ? ok(item.source)
        : await deps.kit.downloader.download(item, { folder: at.folder, signal: at.signal });
    if (!path.ok) {
      failed = path.error;
      break;
    }
    done.push(fileOf(item, path.value));
  }
  // Files fetched before a failure are kept, so the next call skips them.
  const record = { ...at.record, downloads: [...at.record.downloads, ...done] };
  const saved = await deps.kit.store.save(record);
  if (failed !== undefined) return err(failed);
  const left = at.items.filter((i) => !done.some((d) => d.fileName === i.fileName));
  return saved.ok ? ok({ record, done, left, commands: at.commands }) : saved;
}
