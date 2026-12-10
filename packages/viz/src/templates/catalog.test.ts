import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { listTemplates } from '../application/templates.js';

const here = import.meta.dirname;

describe('template catalog', () => {
  const folders = readdirSync(here, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  it('imports every template folder', () => {
    const catalog = readFileSync(join(here, 'catalog.ts'), 'utf8');
    const missing = folders.filter((name) => !catalog.includes(`import './${name}/index.js';`));
    expect(missing, 'add these folders to src/templates/catalog.ts').toEqual([]);
  });

  it('registers one template per folder, with the folder name as its id', () => {
    expect(listTemplates().map((t) => t.id)).toEqual(folders);
  });

  it('ships the first 8 templates from the brief, plus picture B-roll', () => {
    expect(folders).toEqual([
      'before-after',
      'comparison-bars',
      'line-reveal',
      'map-highlight',
      'photo',
      'progress-ring',
      'stat-counter',
      'steps-list',
      'timeline',
      'video',
    ]);
  });
});
