import { db } from './db.ts';
import { generateId } from '../lib/id.ts';
import type { ImportTemplate } from '../types/index.ts';

/**
 * Modelos de mapeamento de colunas para importar CSV/Excel.
 *
 * Antes viviam só no `localStorage` (não sincronizavam entre dispositivos). Agora usam
 * o recurso `importTemplates` da API, através da coleção `db.importTemplates`.
 * O tipo `ImportTemplate` mora em `src/types/index.ts`.
 */
export function listTemplates(): ImportTemplate[] {
  return db.importTemplates.all();
}

export function createTemplate(input: Omit<ImportTemplate, 'id'>): ImportTemplate {
  const template: ImportTemplate = { ...input, id: generateId() };
  db.importTemplates.create(template);
  return template;
}

export function updateTemplate(template: ImportTemplate): void {
  db.importTemplates.update(template.id, template);
}

export function deleteTemplate(id: string): void {
  db.importTemplates.remove(id);
}
