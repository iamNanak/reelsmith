import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { BinderConfig } from './binder.js';
import { collectSlotSites } from './lottie-layers.js';
import { isObject, numberField, objectsIn, stringField, type JsonObject } from './lottie-json.js';

/**
 * Where a slot's text sits in the template, for placing its cue from the head: the text
 * layer's baseline (its position y; point text draws its baseline at the layer origin) and how
 * far the letters reach above it (the font's `ascent` share of the designed size, else the
 * whole size). Design pixels. Read from the first `slot:<name>` text layer; the precomp or group
 * holding it is taken as unmoved at the hold, as in Mural.
 */
export interface SlotBaseline {
  readonly baselineY: number;
  readonly ascentPx: number;
}

/** One placed slot: its overlap and where its template puts the text, design pixels. */
export interface CueAnchorRule extends SlotBaseline {
  readonly slot: string;
  readonly overlapPx: number;
}

function positionY(layer: JsonObject): number | undefined {
  const transform = isObject(layer.ks) ? layer.ks : {};
  const position = isObject(transform.p) ? transform.p : {};
  const value: unknown = position.a === 1 ? objectsIn(position.k)[0]?.s : position.k;
  const y: unknown = Array.isArray(value) ? value[1] : undefined;
  return typeof y === 'number' && Number.isFinite(y) ? y : undefined;
}

function textDocument(layer: JsonObject): JsonObject | undefined {
  const text = isObject(layer.t) ? layer.t : {};
  const document = isObject(text.d) ? text.d : {};
  const first = objectsIn(document.k)[0];
  return first !== undefined && isObject(first.s) ? first.s : undefined;
}

function ascentShare(root: JsonObject, fontName: string | undefined): number {
  const fonts = isObject(root.fonts) ? objectsIn(root.fonts.list) : [];
  const font = fonts.find((item) => stringField(item, 'fName') === fontName);
  const ascent = font === undefined ? undefined : numberField(font, 'ascent');
  return ascent === undefined || ascent <= 0 ? 1 : ascent / 100;
}

export function slotBaseline(template: unknown, textLayer: string): SlotBaseline | undefined {
  const sites = collectSlotSites(template);
  if (!sites.ok || !isObject(template)) return undefined;
  const site = sites.value.find((item) => item.kind === 'text' && item.name === textLayer);
  if (site?.kind !== 'text') return undefined;
  const baselineY = positionY(site.layer);
  const document = textDocument(site.layer);
  const size = document === undefined ? undefined : numberField(document, 's');
  if (baselineY === undefined || size === undefined) return undefined;
  const share = ascentShare(
    template,
    document === undefined ? undefined : stringField(document, 'f'),
  );
  return { baselineY, ascentPx: size * share };
}

/** A rule for every slot whose binder note asks for placement; TEMPLATE_INVALID if unreadable. */
export function cueAnchorRules(
  configs: readonly BinderConfig[],
  template: unknown,
): Result<CueAnchorRule[], EngineError> {
  const rules: CueAnchorRule[] = [];
  for (const config of configs) {
    if (config.placement === undefined) continue;
    const baseline = slotBaseline(template, config.textLayer);
    if (baseline === undefined) {
      return err(
        engineError(
          'TEMPLATE_INVALID',
          `Slot "${config.slot}" is placed from the head, but slot:${config.textLayer} has no readable position or text size.`,
          'Give the text layer a position (fixed or keyframed) and a text size.',
        ),
      );
    }
    rules.push({ slot: config.slot, overlapPx: config.placement.overlapPx, ...baseline });
  }
  return ok(rules);
}
