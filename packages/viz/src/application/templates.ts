import type { VisualTemplate } from '../domain/template.js';
import '../templates/catalog.js';
import * as registry from '../templates/registry.js';

/** Every built-in template, sorted by id: id, summary, layouts and slot schema for the agent. */
export function listTemplates(): readonly VisualTemplate[] {
  return registry.listTemplates();
}

export function findTemplate(id: string): VisualTemplate | undefined {
  return registry.findTemplate(id);
}
