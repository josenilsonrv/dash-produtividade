// ⚙️ [INÍCIO: LIB - LISTAPAGINADA]
/**
 * Estado da PAGINAÇÃO de uma lista que cresce por ROLAGEM (sem botão).
 *
 * Por que existe: a tela de Transações pede a fatia ao servidor (`?limit=`) e o "tem mais" era
 * decidido com `visiveis.length < total`, onde `total` vinha de `GET /transactions/count`. Quando a
 * contagem FALHA (rota fora do ar, rede, 404 de um backend desatualizado), o fallback era
 * `total = quantidade carregada` — e aí a condição virava FALSA: a rolagem parava de pedir o
 * próximo lote e o histórico inteiro ficava inalcançável **em silêncio** (o usuário via 20 e não
 * havia mais nada a fazer). Caso real: um uvicorn antigo respondia 404 em `/count` e a lista travou
 * nos 20 do primeiro lote.
 *
 * A regra aqui é a mesma do resto do app: nunca esconder sem avisar. Sem contagem, o fim da lista
 * é deduzido do ÚLTIMO LOTE (um lote INCOMPLETO — menos que o `limit` pedido — é o fim) e, enquanto
 * isso não acontece, a rolagem continua carregando e a tela avisa que o total não pôde ser contado.
 */
// ⚙️ [INÍCIO: LIB - LISTAPAGINADA - TIPOS]
export interface EntradaDaPaginacao {
  /** Total oficial, do servidor. `null` = contagem indisponível (falhou ou ainda não chegou). */
  total: number | null;
  /** Quantos itens estão carregados/exibidos agora. */
  quantidade: number;
  /** `limit` pedido ao servidor na última fatia (`LIMITE_VISIVEL` da tela). */
  limite: number;
  /** A contagem ainda está carregando? Enquanto isso, não se pode concluir que acabou. */
  contando?: boolean;
  /** Mensagem de erro da contagem (quando ela falhou). */
  erro?: string | null;
  /** Plural do item, para os textos (padrão `transações`). */
  nome?: string;
}

export interface EstadoDaPaginacao {
  /** A rolagem deve pedir o próximo lote? (gatilho do scroll infinito) */
  podeCarregarMais: boolean;
  /** Legenda de contagem ("Mostrando 20 de 137 transações."). */
  texto: string;
  /** Aviso quando o total não pôde ser contado (a lista AINDA carrega pela rolagem). */
  aviso: string | null;
  /** Resumo do cabeçalho ("137 transações encontradas"). */
  resumo: string;
}
// ⚙️ [FIM: LIB - LISTAPAGINADA - TIPOS]

// ⚙️ [INÍCIO: LIB - LISTAPAGINADA - ESTADO DA PAGINACAO]
export function estadoDaPaginacao({
  total,
  quantidade,
  limite,
  contando = false,
  erro = null,
  nome = 'transações',
}: EntradaDaPaginacao): EstadoDaPaginacao {
  const temContagem = typeof total === 'number' && Number.isFinite(total);
  /*
   * Um lote INCOMPLETO (veio menos que o `limit` pedido) é a única prova de fim quando não há
   * contagem. Com contagem, a régua é o próprio total do servidor.
   */
  const loteIncompleto = quantidade < limite;
  const podeCarregarMais =
    quantidade > 0 && (temContagem ? quantidade < (total as number) : contando || !loteIncompleto);

  const texto = temContagem
    ? `Mostrando ${quantidade} de ${total} ${nome}.`
    : `Mostrando ${quantidade} ${nome}${podeCarregarMais ? ' — a rolagem carrega o restante.' : '.'}`;

  const aviso =
    !temContagem && erro
      ? 'Não foi possível contar o total. A rolagem continua carregando os lançamentos.'
      : null;

  const resumo = temContagem
    ? `${total} ${nome} encontradas`
    : `${quantidade}${podeCarregarMais ? '+' : ''} ${nome} exibidas`;

  return { podeCarregarMais, texto, aviso, resumo };
}
// ⚙️ [FIM: LIB - LISTAPAGINADA - ESTADO DA PAGINACAO]
// ⚙️ [FIM: LIB - LISTAPAGINADA]
