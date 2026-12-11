import type { TextFinder } from '@reelsmith/analyze';
import { engineError, err, ok } from '@reelsmith/schema';
import type { BrollLibrary } from '../../ports/broll-library.port.js';
import type { FootageIndex } from './footage-index.adapter.js';
import type { FolderSource } from './folder-broll.adapter.js';
import type { OpenverseSource } from './openverse-broll.adapter.js';

export interface BrollSources {
  readonly folder?: FolderSource;
  /** Undefined when web search is switched off (REELSMITH_BROLL_WEB=0). */
  readonly web?: OpenverseSource;
  /** The folder's long videos cut into shots; absent without a folder. */
  readonly footage?: FootageIndex;
  /** Burned-in text in footage frames (Apple Vision); absent off macOS. */
  readonly text?: TextFinder;
}

function split(id: string): { source: string; key: string } {
  const at = id.indexOf(':');
  return at < 0 ? { source: '', key: id } : { source: id.slice(0, at), key: id.slice(at + 1) };
}

/** The port's text lookup on analyze's Vision text finder. */
function textLookup(text: TextFinder): NonNullable<BrollLibrary['findText']> {
  return (req) =>
    text.find({
      input: req.path,
      atMs: req.atMs,
      size: req.size,
      ...(req.signal ? { signal: req.signal } : {}),
    });
}

/** The user's own pictures first, then CC0 / public-domain ones from the web. */
export function createBrollLibrary(sources: BrollSources): BrollLibrary {
  const { folder, web, footage, text } = sources;
  return {
    ...(footage === undefined ? {} : { footage: (options) => footage.report(options) }),
    ...(text === undefined ? {} : { findText: textLookup(text) }),
    async search(query, options) {
      const own = (await folder?.search(query, options.limit)) ?? [];
      const room = options.limit - own.length;
      if (room <= 0 || web === undefined) return ok(own);
      const found = await web.search(query, room, options.signal);
      if (!found.ok) return own.length > 0 ? ok(own) : found;
      return ok([...own, ...found.value]);
    },
    async fetch(id, options) {
      const { source, key } = split(id);
      if (source === 'folder' && folder !== undefined) return folder.fetch(key);
      if (source === 'openverse' && web !== undefined) return web.fetch(key, options.signal);
      return err(
        engineError(
          'BROLL_UNKNOWN',
          `No B-roll picture "${id}".`,
          web === undefined && source === 'openverse'
            ? 'Web pictures are switched off (REELSMITH_BROLL_WEB=0); use your own folder.'
            : 'Use an id find_broll returned (folder:… or openverse:…).',
        ),
      );
    },
    async thumbnail(id, options) {
      const { source, key } = split(id);
      if (source === 'folder') return folder?.thumbnail(key);
      if (source === 'openverse') return web?.thumbnail(key, options.signal);
      return undefined;
    },
  };
}
