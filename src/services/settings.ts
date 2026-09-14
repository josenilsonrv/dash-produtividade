import { db } from './db.ts';
import type { UserProfile } from '../types/index.ts';

/** Id fixo do registro único de perfil no recurso `userProfile` da API. */
const PROFILE_ID = 'profile';

export const defaultProfile: UserProfile = {
  id: PROFILE_ID,
  name: 'Demo',
  surname: 'User',
  email: 'demo@fincontrol.com',
  twoFactor: false,
};

export function loadProfile(): UserProfile {
  const stored = db.userProfile.find(PROFILE_ID);
  return stored ? { ...defaultProfile, ...stored } : defaultProfile;
}

export function saveProfile(profile: UserProfile): void {
  if (db.userProfile.find(PROFILE_ID)) db.userProfile.update(PROFILE_ID, profile);
  else db.userProfile.create({ ...profile, id: PROFILE_ID });
}

/**
 * Backup, restauração e reset NÃO ficam mais aqui.
 *
 * Como os dados vivem no backend, essas operações são `exportAllData`,
 * `importAllData` e `resetAllData` em `db.ts` — que derivam a lista de recursos das
 * próprias coleções (antes havia uma lista `DATA_KEYS` escrita à mão que omitia 11
 * coleções do backup).
 *
 * Este módulo cuida apenas do PERFIL do usuário. Quando o Supabase Auth entrar
 * (Fase F), `name`/`email` vêm da sessão e o perfil passa a ser o recurso
 * `userProfile` da API.
 */
