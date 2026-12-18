import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { formatBytes } from '@reelsmith/platform';
import type { Services } from '../../application/services.js';
import type { AssetStatus } from '../../ports/asset-installer.port.js';
import type {
  AssetInfo,
  HookPresetInfo,
  MusicLibrary,
  MusicTrackInfo,
  StyleInfo,
} from '../../ports/catalog.port.js';
import { guideLines } from './style-guides.js';
import { textResult } from './tool-kit.js';

const CANVASES = ['9:16', '16:9', '1:1', '4:5', '4:3'] as const;

/** The lines after the template rows: entrances for every template, glyphs for key-word. */
const GLYPH_AND_ENTRANCE_LINES = [
  "  every template also takes data.entrance: fade, rise, pop, bounce, slide-up, slide-left, draw-on, count-up, type (absent: the style's motion family; a split never plays it)",
  '  glyphs (key-word\'s glyph): "icon:<name>" (any Lucide icon; find_icon finds one) or "emoji:<emoji>" (the emoji pack, install_assets emoji:noto)',
];

/** The visual template rows, then the lines every template shares. */
function templateLines(templates: ReturnType<Services['visuals']['listTemplates']>): string[] {
  return [
    'visual templates (visuals[].template):',
    ...templates.map(
      (t) =>
        `  ${t.id} (layouts: ${t.layouts.join(', ')}): ${t.summary} Example data: ${JSON.stringify(t.example)}`,
    ),
    ...GLYPH_AND_ENTRANCE_LINES,
  ];
}

const DESCRIPTION = `List every id a plan can name: styles (style.id), data-visual templates (visuals[].template, with layouts and example data), colour LUTs (grade.lutId), sound effects (audio.sfx[].trackId), music tracks (audio.music.trackId, with mood, bpm, length and whether each is installed), saved style profiles (style.profileId, from clone_style), canvases, each style's caption presets (captions.preset) with their second line for bilingual captions (captions.translation), and each style's B-roll transitions (broll[].transition; the sound each plays is in brackets, and broll[].sound can name any sound effect or "none"). Call it before writing a plan that uses any of them.
Also lists the optional downloads (font families, models): bundled, installed or available, with size and licence. Install what a plan needs with install_assets after telling the user the size.`;

export function registerListAssetsTool(server: McpServer, services: Services): void {
  server.registerTool(
    'list_assets',
    {
      title: 'List styles, templates, looks and sounds',
      description: DESCRIPTION,
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => listAssets(services),
  );
}

async function listAssets(services: Services): Promise<CallToolResult> {
  const [styles, luts, sounds, tracks, profiles, downloads] = await Promise.all([
    services.styles.listStyles(),
    services.assets.listLuts(),
    services.assets.listSounds(),
    services.music.listTracks(),
    services.work.listStyleProfileIds(),
    services.installer.list(),
  ]);
  const templates = services.visuals.listTemplates();
  const lines = [
    `styles (style.id): ${idList(styles.map((s) => ({ id: s.id, title: s.title })))}`,
    ...templateLines(templates),
    `colour LUTs (grade.lutId): ${idList(luts)}`,
    ...soundLines(sounds),
    ...musicLines(tracks, services.music),
    `style profiles (style.profileId): ${profiles.length === 0 ? 'none yet (make one with clone_style)' : profiles.join(', ')}`,
    `canvases: ${CANVASES.join(', ')}`,
    ...downloadLines(downloads),
    ...styles.flatMap(presetLines),
    ...styles.flatMap(hookPresetLines),
    ...styles.flatMap(brollTransitionLines),
    ...styles.flatMap(translationLines),
    ...styles.flatMap((style) => guideLines(style)),
  ];
  return textResult(lines.join('\n'), {
    styles: styles.map(styleFields),
    templates,
    luts,
    sounds,
    musicTracks: tracks,
    profiles,
    canvases: CANVASES,
    downloads,
  });
}

/** A style in the structured reply: its id, title and the presets a plan can name. */
function styleFields(s: StyleInfo): Record<string, unknown> {
  return {
    id: s.id,
    title: s.title,
    captionPresets: s.captionPresets,
    hookPresets: s.hookPresets,
    brollTransitions: s.brollTransitions,
  };
}

/**
 * One line per kind (music has its own lines above): every asset with its state, and the
 * download size when not installed.
 */
function downloadLines(downloads: readonly AssetStatus[]): string[] {
  const listed = downloads.filter((asset) => asset.kind !== 'music');
  const kinds = [...new Set(listed.map((asset) => asset.kind))];
  const lines = kinds.map((kind) => {
    const items = listed.filter((asset) => asset.kind === kind).map(downloadText);
    return `${kind} downloads (install_assets ids): ${items.join(', ')}`;
  });
  return lines.length === 0 ? [] : ['optional downloads, each from its upstream source:', ...lines];
}

function downloadText(asset: AssetStatus): string {
  const size =
    asset.state === 'available' ? `available, ${formatBytes(asset.downloadBytes)}` : asset.state;
  return `${asset.id} (${asset.title}, ${asset.licence}, ${size})`;
}

/** One line per track; a track that is not installed can be planned but must be fetched to render. */
function musicLines(tracks: readonly MusicTrackInfo[], music: MusicLibrary): string[] {
  if (tracks.length === 0) return ['music tracks (audio.music.trackId): none'];
  const missing = tracks.filter((t) => !t.installed).map((t) => t.id);
  return [
    'music tracks (audio.music.trackId), CC0:',
    ...tracks.map((t) => {
      const mb = (t.sizeBytes / 1e6).toFixed(1);
      const state = t.installed ? 'installed' : `not installed, ${mb} MB download`;
      const facts = `${t.moods.join('/')}; ${String(Math.round(t.bpm))} bpm, first beat ${String(t.firstBeatMs)} ms; ${String(Math.round(t.durationMs / 1000))} s`;
      return `  ${t.id} (${t.title}; ${facts}; ${state})`;
    }),
    ...(missing.length === 0
      ? []
      : [
          `  Render needs the track installed; tell the user the size, then: ${music.installCall(['<id>'])}`,
        ]),
  ];
}

/**
 * One line per style: its caption presets, the default marked. A style that failed to load has
 * none and gets no line.
 */
function presetLines(style: StyleInfo): string[] {
  if (style.captionPresets.length === 0) return [];
  const presets = style.captionPresets.map(
    (p) => `${p.id}${p.isDefault ? ' (default)' : ''} — ${p.description ?? p.label}`,
  );
  return [`${style.id} caption presets (captions.preset): ${presets.join(', ')}`];
}

/**
 * A style's hook card presets (`style.slots.hook`), one line each with the palette and position
 * names the hook may use and its limits. A style without hooks.json gets no lines.
 */
function hookPresetLines(style: StyleInfo): string[] {
  if (style.hookPresets.length === 0) return [];
  return [
    `${style.id} hook presets (style.slots.hook.preset; no emoji in hook.text):`,
    ...style.hookPresets.map(hookPresetLine),
  ];
}

function hookPresetLine(p: HookPresetInfo): string {
  const palettes = p.palettes.map((name, i) => (i === 0 ? `${name} (default)` : name));
  const limits = `up to ${String(p.maxChars)} characters and ${String(p.maxLines)} lines, ${String(p.defaultMs / 1000)} s unless untilWord`;
  return `  ${p.id}${p.isDefault ? ' (default)' : ''} — ${p.description ?? p.label}; palettes: ${palettes.join(', ')}; positions: auto (default), ${p.positions.join(', ')}; ${limits}`;
}

/**
 * One line per style: the B-roll transitions `broll[].transition` can name, each with its sound
 * when it has one. A style without its own B-roll look says so; a broken style gets no line.
 */
function brollTransitionLines(style: StyleInfo): string[] {
  if (style.brollTransitions.length === 0) return [];
  const names = style.brollTransitions.map((t) =>
    t.sound === 'none' ? t.id : `${t.id} (${t.sound})`,
  );
  const builtIn =
    style.brollBuiltIn === true ? ' (built-in look; the style has no B-roll look of its own)' : '';
  return [`${style.id} B-roll transitions: ${names.join(', ')}${builtIn}`];
}

/**
 * One line per style: each preset's second line for `captions.translation`, or none. Like
 * presetLines, a style with no presets gets no line.
 */
function translationLines(style: StyleInfo): string[] {
  if (style.captionPresets.length === 0) return [];
  const head = `${style.id} second line (captions.translation):`;
  if (style.captionPresets.every((p) => p.translation === undefined)) {
    return [`${head} no preset has one yet`];
  }
  const presets = style.captionPresets.map(({ id, translation: t }) =>
    t === undefined
      ? `${id} — no second line`
      : `${id} — ${String(t.sizePx)} px, about ${String(t.charsPerLine)} characters per line, up to ${String(t.maxLines)} lines`,
  );
  return [`${head} ${presets.join('; ')}`];
}

function idList(items: readonly AssetInfo[]): string {
  return items.length === 0 ? 'none' : items.map((item) => `${item.id} (${item.title})`).join(', ');
}

/**
 * Sounds by category when the index has them (the CC0 kit), else as a plain id list. Old ids
 * that stand for a kit sound are named once at the end.
 */
function soundLines(sounds: readonly AssetInfo[]): string[] {
  const head = 'sound effects (audio.sfx[].trackId)';
  const kit = sounds.filter((s) => s.category !== undefined && s.aliasOf === undefined);
  if (kit.length === 0) return [`${head}: ${idList(sounds)}`];
  const categories = [...new Set(kit.map((s) => s.category ?? ''))];
  const aliases = sounds.filter((s) => s.aliasOf !== undefined);
  return [
    `${head}, real CC0 recordings levelled under the voice at render (gainDb -6 is the default level; lower is quieter):`,
    ...categories.map(
      (c) =>
        `  ${c}: ${kit
          .filter((s) => s.category === c)
          .map((s) => s.id)
          .join(', ')}`,
    ),
    ...(aliases.length === 0
      ? []
      : [`  older ids: ${aliases.map((s) => `${s.id} = ${s.aliasOf ?? ''}`).join(', ')}`]),
  ];
}
