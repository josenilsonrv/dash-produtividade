// ⚙️ [INÍCIO: LIB - SYNCMESSAGES]
/**
 * Como traduzir o erro de sincronização para o usuário.
 *
 * Existe porque a faixa dizia "Sem conexão com o servidor" para QUALQUER falha — um `500` de
 * coluna inexistente, um `401` de sessão vencida, um `403` de acesso negado. Foi assim que um
 * erro de schema virou uma caçada a Render/Cloudflare/cron: a mensagem apontava para o lugar
 * errado. Aqui o motivo real vai para a tela, e "sem conexão" fica reservado ao que é de fato
 * falta de rede (o `fetch` rejeitou: sem resposta, CORS, tempo esgotado).
 */
// ⚙️ [INÍCIO: LIB - SYNCMESSAGES - SYNC ERROR INFO]
export interface SyncErrorInfo {
  /** `true` quando o `fetch` rejeitou (rede, CORS, tempo esgotado). */
  rede: boolean;
  titulo: string;
  detalhe: string;
}
// ⚙️ [FIM: LIB - SYNCMESSAGES - SYNC ERROR INFO]

// ⚙️ [INÍCIO: LIB - SYNCMESSAGES - DESCRIBE SYNC ERROR]
export function describeSyncError(
  status: number | null,
  operacao: string | null,
  mensagem: string,
): SyncErrorInfo {
  const onde = operacao ? ` (${operacao})` : '';

  if (status === null) {
    return {
      rede: true,
      titulo: 'Sem conexão com o servidor',
      detalhe: 'Não foi possível falar com o servidor.',
    };
  }

  if (status === 401) {
    return {
      rede: false,
      titulo: 'Sua sessão expirou',
      detalhe: `O servidor recusou a credencial${onde}. Entre novamente para continuar.`,
    };
  }

  if (status === 403) {
    return {
      rede: false,
      titulo: 'Acesso negado pelo servidor',
      detalhe: `O servidor respondeu 403${onde}: esta conta não tem permissão para estes dados.`,
    };
  }

  if (status === 404) {
    return {
      rede: false,
      titulo: 'Endereço não encontrado na API',
      detalhe:
        `O servidor não reconhece a rota${onde} (404). Costuma ser backend e app em ` +
        'versões diferentes.',
    };
  }

  if (status >= 500) {
    return {
      rede: false,
      titulo: `O servidor respondeu com erro (${status})`,
      detalhe:
        `Não é falta de conexão: o pedido chegou e falhou${onde}. ` +
        `Detalhe informado pelo servidor: ${mensagem}`,
    };
  }

  return {
    rede: false,
    titulo: `A API recusou o pedido (${status})`,
    detalhe: `${mensagem}${onde}`,
  };
}
// ⚙️ [FIM: LIB - SYNCMESSAGES - DESCRIBE SYNC ERROR]
// ⚙️ [FIM: LIB - SYNCMESSAGES]
