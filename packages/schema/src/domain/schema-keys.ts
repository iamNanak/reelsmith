/** The parts of a zod 4 schema definition this walk reads (see `schema._zod.def`). */
interface SchemaDef {
  readonly shape?: Readonly<Record<string, unknown>>;
  readonly innerType?: unknown;
  readonly element?: unknown;
  readonly valueType?: unknown;
  readonly in?: unknown;
  readonly out?: unknown;
  readonly options?: readonly unknown[];
}

function defOf(schema: unknown): SchemaDef | undefined {
  if (typeof schema !== 'object' || schema === null || !('_zod' in schema)) {
    return undefined;
  }
  const internals = schema._zod;
  if (typeof internals !== 'object' || internals === null || !('def' in internals)) {
    return undefined;
  }
  return internals.def as SchemaDef;
}

function childrenOf(def: SchemaDef): unknown[] {
  const wrapped = [def.innerType, def.element, def.valueType, def.in, def.out];
  const children = [...wrapped, ...(def.options ?? []), ...Object.values(def.shape ?? {})];
  return children.filter((child) => child !== undefined);
}

/** Every object key name reachable in a zod schema, for "did you mean" hints. */
export function collectSchemaKeys(schema: unknown): ReadonlySet<string> {
  const keys = new Set<string>();
  const seen = new Set<unknown>();
  const pending: unknown[] = [schema];
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    const def = defOf(node);
    if (def === undefined || seen.has(node)) {
      continue;
    }
    seen.add(node);
    Object.keys(def.shape ?? {}).forEach((key) => keys.add(key));
    pending.push(...childrenOf(def));
  }
  return keys;
}
