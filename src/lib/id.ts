// ⚙️ [INÍCIO: LIB - ID]
/**
 * Geração de identificadores únicos.
 * Usa `crypto.randomUUID` quando disponível e faz fallback para base36.
 */
export const generateId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
};
// ⚙️ [FIM: LIB - ID]
