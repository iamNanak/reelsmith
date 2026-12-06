/**
 * Builds FFmpeg -filter_complex strings. ALL escaping lives here, so no other code ever
 * concatenates filter text by hand.
 *
 * FFmpeg parses a filter graph in two levels (see "Notes on filtergraph escaping" in the
 * ffmpeg-filters docs): first the graph (`[ ] , ;` split chains and filters), then each
 * filter's options (`:` splits options). A value is escaped for the option level first,
 * then the whole filter text for the graph level. Both levels also escape `\` and `'`.
 * The graph is passed as one argv entry (never through a shell), so no third level exists.
 */

export type FilterArg = string | number;

export interface Filter {
  readonly name: string;
  /** Named options (`k=v:k=v`) or positional ones (`v:v`). */
  readonly args?: Readonly<Record<string, FilterArg>> | readonly FilterArg[];
}

export interface ChainSpec {
  readonly inputs?: readonly string[];
  readonly filters: readonly Filter[];
  readonly outputs?: readonly string[];
}

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const LABEL = /^[A-Za-z0-9_:.]+$/;

export function escapeOptionValue(value: string): string {
  return value.replace(/[\\':]/g, (c) => `\\${c}`);
}

export function escapeGraphText(text: string): string {
  return text.replace(/[\\'[\],;]/g, (c) => `\\${c}`);
}

function formatArg(value: FilterArg): string {
  if (typeof value === 'string') return value;
  if (!Number.isFinite(value))
    throw new Error(`filter option is not a finite number: ${String(value)}`);
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)));
}

export function filter(name: string, args?: Filter['args']): Filter {
  if (!IDENTIFIER.test(name)) throw new Error(`invalid filter name: ${name}`);
  if (args !== undefined && !Array.isArray(args)) {
    for (const key of Object.keys(args)) {
      if (!IDENTIFIER.test(key)) throw new Error(`invalid option key: ${key}`);
    }
  }
  return args === undefined ? { name } : { name, args };
}

function renderOptions(args: NonNullable<Filter['args']>): string {
  const entries: string[] = Array.isArray(args)
    ? args.map((value: FilterArg) => escapeOptionValue(formatArg(value)))
    : Object.entries(args).map(([key, value]) => `${key}=${escapeOptionValue(formatArg(value))}`);
  return entries.join(':');
}

function renderFilter(f: Filter): string {
  if (f.args === undefined) return f.name;
  const options = renderOptions(f.args);
  return options === '' ? f.name : `${f.name}=${escapeGraphText(options)}`;
}

function renderLabels(labels: readonly string[] | undefined): string {
  return (labels ?? [])
    .map((label) => {
      if (!LABEL.test(label)) throw new Error(`invalid pad label: ${label}`);
      return `[${label}]`;
    })
    .join('');
}

export class FilterGraphBuilder {
  private readonly chains: string[] = [];
  private labelCount = 0;

  /** A fresh pad label, unique within this graph. */
  label(prefix: string): string {
    const label = `${prefix}${String(this.labelCount)}`;
    this.labelCount += 1;
    return label;
  }

  chain(spec: ChainSpec): this {
    if (spec.filters.length === 0) throw new Error('a chain needs at least one filter');
    const body = spec.filters.map(renderFilter).join(',');
    this.chains.push(`${renderLabels(spec.inputs)}${body}${renderLabels(spec.outputs)}`);
    return this;
  }

  build(): string {
    return this.chains.join(';');
  }
}
