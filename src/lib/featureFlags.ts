// ⚙️ [INÍCIO: LIB - FEATUREFLAGS]
/**
 * Funcionalidades mantidas no código porém DESATIVADAS para o usuário.
 *
 * Vivem aqui (e não em `App.tsx`) porque são lidas por telas e pelo layout: deixá-las no
 * `App.tsx` obrigaria a tela a importar do shell, criando ciclo. Ver "Funcionalidades
 * desativadas por decisão" em docs/frontend.md.
 */

/**
 * ASSISTENTE FINANCEIRO — implementado, porém DESATIVADO para o usuário.
 *
 * A tela e a lógica existem no código, mas a entrada fica oculta enquanto os cálculos
 * não forem feitos pelo backend (§48: a IA interpreta, o backend calcula).
 * Para reativar, basta trocar para `true` — nenhum outro ajuste é necessário.
 */
export const AI_ASSISTANT_ENABLED = false;

/**
 * Seção "Segurança" das Configurações (alterar senha, 2FA, sessões ativas).
 *
 * Continua OCULTA mesmo com o login integrado, porque o que ela oferece ainda não seria
 * real: "Sessões ativas" não tem API no Supabase Auth (o card precisa ser REMOVIDO), o
 * 2FA (MFA/TOTP) aumenta o risco de ficar sem acesso e só entra junto com códigos de
 * recuperação guardados, e a troca de senha pela UI precisa decidir se substitui o fluxo
 * por e-mail — que hoje já funciona em "Esqueci minha senha". A recuperação de acesso
 * manual está documentada (painel do Supabase).
 */
export const ACCOUNT_SECURITY_ENABLED = false;
// ⚙️ [FIM: LIB - FEATUREFLAGS]
