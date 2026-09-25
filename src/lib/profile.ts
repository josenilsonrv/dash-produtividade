// ⚙️ [INÍCIO: LIB - PROFILE]
/**
 * Dados de perfil derivados da sessão de login.
 *
 * O perfil exibido não pode ser inventado: as Configurações mostravam um "Demo User" fixo
 * (resquício dos dados de demonstração) sempre que ainda não havia registro salvo. Aqui a
 * identidade vem do Supabase (Google/e-mail) até a pessoa salvar a própria.
 */

// ⚙️ [INÍCIO: LIB - PROFILE - NOME PARTIDO]
export interface NomePartido {
  name: string;
  surname: string;
  email: string;
}

/**
 * Separa o nome do provedor em nome/sobrenome.
 *
 * `AuthContext.toAuthUser` cai no e-mail quando o provedor não manda nome — por isso um
 * valor com `@` é tratado como "sem nome", e não vira nome de perfil.
 */
// ⚙️ [FIM: LIB - PROFILE - NOME PARTIDO]
// ⚙️ [INÍCIO: LIB - PROFILE - PARTES DO NOME]
export function partesDoNome(
  nomeCompleto: string | null | undefined,
  email = '',
): NomePartido {
  const bruto = (nomeCompleto ?? '').trim();
  const nome = bruto && !bruto.includes('@') ? bruto : '';
  const partes = nome.split(/\s+/).filter(Boolean);
  const primeiro = partes.shift() ?? '';
  return { name: primeiro, surname: partes.join(' '), email: (email ?? '').trim() };
}
// ⚙️ [FIM: LIB - PROFILE - PARTES DO NOME]
// ⚙️ [FIM: LIB - PROFILE]
