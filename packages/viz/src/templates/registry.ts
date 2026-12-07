import type { VisualTemplate } from '../domain/template.js';

const templates = new Map<string, VisualTemplate>();

/**
 * Adds a template to the catalog. Each template folder's index.ts calls this once when it is
 * imported (see catalog.ts). Two templates with one id is a bug, so it throws.
 */
export function registerTemplate(template: VisualTemplate): void {
  if (templates.has(template.id)) {
    throw new Error(`Visual template "${template.id}" is registered twice`);
  }
  templates.set(template.id, template);
}

export function findTemplate(id: string): VisualTemplate | undefined {
  return templates.get(id);
}

/** Every registered template, sorted by id. */
export function listTemplates(): readonly VisualTemplate[] {
  return [...templates.values()].sort((a, b) => a.id.localeCompare(b.id));
}
