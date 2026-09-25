// ⚙️ [INÍCIO: LIB - AUTHMESSAGES]
/**
 * Tradução dos erros de autenticação para pt-BR.
 *
 * O Supabase responde em inglês e com mensagens que não dizem nada ao usuário
 * ("Invalid login credentials"). Aqui a mensagem é reconhecida e traduzida; o que não
 * for conhecido passa como veio, sem inventar texto.
 */
export function describeAuthError(error: unknown): string {
  const message =
    typeof error === 'string'
      ? error
      : ((error as { message?: string } | null)?.message ?? '');

  if (!message) return 'Não foi possível entrar. Tente novamente.';

  const texto = message.toLowerCase();

  if (texto.includes('invalid login credentials')) return 'E-mail ou senha incorretos.';
  if (texto.includes('email not confirmed')) return 'Confirme seu e-mail antes de entrar.';
  if (texto.includes('user already registered')) return 'Este e-mail já tem uma conta.';
  if (texto.includes('password should be at least')) {
    return 'A senha precisa de pelo menos 6 caracteres.';
  }
  if (texto.includes('rate limit') || texto.includes('too many requests')) {
    return 'Muitas tentativas. Aguarde alguns minutos e tente de novo.';
  }
  if (texto.includes('failed to fetch') || texto.includes('networkerror')) {
    return 'Sem conexão com o servidor de login. Verifique sua internet.';
  }
  if (texto.includes('provider is not enabled') || texto.includes('unsupported provider')) {
    return 'Este método de login ainda não está habilitado no Supabase (falta configurar o provedor).';
  }
  if (texto.includes('signups not allowed')) {
    return 'O cadastro de novas contas está desligado neste projeto do Supabase.';
  }
  if (texto.includes('auth session missing')) return 'Sua sessão expirou. Entre novamente.';

  return message;
}
// ⚙️ [FIM: LIB - AUTHMESSAGES]
