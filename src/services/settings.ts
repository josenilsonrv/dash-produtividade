// 🔄 [INÍCIO: SERVIÇO - SETTINGS]
import { db } from './db.ts';
import { partesDoNome } from '../lib/profile.ts';
import type { UserProfile } from '../types/index.ts';

/** Id fixo do registro único de perfil no recurso `userProfile` da API. */
const PROFILE_ID = 'profile';

/**
 * Forma do perfil **sem identidade inventada**.
 *
 * Antes havia `'Demo' / 'User' / demo@fincontrol.com` aqui: como o registro só passa a
 * existir quando a pessoa salva, o app abria mostrando "Demo User" para todo mundo. Os
 * campos de identidade começam vazios e são preenchidos pela sessão do login.
 */
export const defaultProfile: UserProfile = {
  id: PROFILE_ID,
  name: '',
  surname: '',
  email: '',
  twoFactor: false,
};

/** Perfil salvo no servidor (ou `undefined` quando ainda não existe). */
// 🔄 [INÍCIO: SERVIÇO - SETTINGS - PERFIL SALVO]
function perfilSalvo(): UserProfile | undefined {
  return db.userProfile.find(PROFILE_ID);
}

/** `true` quando existe perfil SALVO — a identidade da sessão só preenche a ausência. */
// 🔄 [FIM: SERVIÇO - SETTINGS - PERFIL SALVO]
// 🔄 [INÍCIO: SERVIÇO - SETTINGS - TEM PERFIL SALVO]
export function temPerfilSalvo(): boolean {
  return perfilSalvo() !== undefined;
}

/**
 * Perfil a exibir: o **salvo** manda; sem ele, o que veio da sessão (nome/e-mail do Google)
 * preenche o formulário. Nada é gravado sozinho — salvar continua sendo uma ação explícita.
 */
// 🔄 [FIM: SERVIÇO - SETTINGS - TEM PERFIL SALVO]
// 🔄 [INÍCIO: SERVIÇO - SETTINGS - LOAD PROFILE]
export function loadProfile(usuario?: { name?: string; email?: string } | null): UserProfile {
  const salvo = perfilSalvo();
  if (salvo) return { ...defaultProfile, ...salvo };
  return { ...defaultProfile, ...partesDoNome(usuario?.name, usuario?.email) };
}
// 🔄 [FIM: SERVIÇO - SETTINGS - LOAD PROFILE]

// 🔄 [INÍCIO: SERVIÇO - SETTINGS - SAVE PROFILE]
export function saveProfile(profile: UserProfile): void {
  if (db.userProfile.find(PROFILE_ID)) db.userProfile.update(PROFILE_ID, profile);
  else db.userProfile.create({ ...profile, id: PROFILE_ID });
}

/**
 * Conta padrão para preencher formulários (§48).
 *
 * É a escolhida pelo usuário na tela de Contas — **se ela ainda existir**; caso contrário
 * (nunca escolheu, ou a conta foi apagada) cai na primeira da lista, como era antes.
 */
// 🔄 [FIM: SERVIÇO - SETTINGS - SAVE PROFILE]
// 🔄 [INÍCIO: SERVIÇO - SETTINGS - CONTA PADRAO]
export function contaPadrao(accounts: { id: string }[]): string {
  const escolhida = loadProfile().defaultAccountId;
  if (escolhida && accounts.some((account) => account.id === escolhida)) return escolhida;
  return accounts[0]?.id ?? '';
}

/**
 * Backup, restauração e reset NÃO ficam mais aqui.
 *
 * Como os dados vivem no backend, essas operações são `exportAllData`,
 * `importAllData` e `resetAllData` em `db.ts` — que derivam a lista de recursos das
 * próprias coleções (antes havia uma lista `DATA_KEYS` escrita à mão que omitia 11
 * coleções do backup).
 *
 * Este módulo cuida apenas do PERFIL do usuário: um registro único (`id: 'profile'`) no
 * recurso `userProfile` da API, cuja identidade inicial vem da sessão do Supabase Auth.
 */
// 🔄 [FIM: SERVIÇO - SETTINGS - CONTA PADRAO]
// 🔄 [FIM: SERVIÇO - SETTINGS]
