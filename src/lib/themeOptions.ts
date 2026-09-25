// ⚙️ [INÍCIO: LIB - THEMEOPTIONS]
import type { ThemeMode } from '../types/index.ts';
import type { IconName } from './icons.tsx';

/** Opções do seletor de tema (usadas na barra superior e em Configurações). */
export const THEME_OPTIONS: { value: ThemeMode; label: string; icon: IconName }[] = [
  { value: 'light', label: 'Claro', icon: 'sun' },
  { value: 'dark', label: 'Escuro', icon: 'moon' },
  { value: 'violet', label: 'Violeta', icon: 'sparkles' },
];
// ⚙️ [FIM: LIB - THEMEOPTIONS]
