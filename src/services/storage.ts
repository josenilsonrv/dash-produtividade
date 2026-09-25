// 🔄 [INÍCIO: SERVIÇO - STORAGE]
/**
 * Persistência local (localStorage) — usada como ESPELHO do cache e para flags locais
 * (tema, `apiMigrationDone`).
 *
 * A fonte de verdade dos dados é o backend (`src/services/db.ts` → `/api/...`); este
 * módulo existe para o app continuar navegável quando o backend estiver indisponível.
 */
const PREFIX = 'fincontrol:';

// 🔄 [INÍCIO: SERVIÇO - STORAGE - LOAD]
export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
// 🔄 [FIM: SERVIÇO - STORAGE - LOAD]

// 🔄 [INÍCIO: SERVIÇO - STORAGE - SAVE]
export function save<T>(key: string, value: T): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* quota cheia ou storage indisponível: ignora */
  }
}
// 🔄 [FIM: SERVIÇO - STORAGE - SAVE]

// 🔄 [INÍCIO: SERVIÇO - STORAGE - REMOVE]
export function remove(key: string): void {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {
    /* ignora */
  }
}
// 🔄 [FIM: SERVIÇO - STORAGE - REMOVE]
// 🔄 [FIM: SERVIÇO - STORAGE]
