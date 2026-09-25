// ⚙️ [INÍCIO: LIB - IMPORTWINDOW]
/**
 * Fluxo da JANELA de importação.
 *
 * A escolha das colunas vive DENTRO da janela de importação (§UX) — não existe mais a janela
 * separada de configurador com o botão "Salvar". O botão principal nasce como **Aplicar** (relê o
 * arquivo com as colunas que o usuário indicou) e, depois de aplicado, vira **Importar**, que é
 * quem grava o lote.
 *
 * Módulo PURO (sem React) de propósito: é assim que a regra pode ser testada sem DOM.
 */
// ⚙️ [INÍCIO: LIB - IMPORTWINDOW - ESTADO DO BOTAO DA IMPORTACAO]
export interface EstadoDoBotaoDaImportacao {
  /** Há uma estrutura de colunas ainda não aplicada (o botão é "Aplicar"). */
  aguardandoAplicar: boolean;
  /** Re-leitura do arquivo em andamento (aplicar ou prévia inicial). */
  lendo: boolean;
  /** Envio do lote ao servidor em andamento. */
  enviando: boolean;
  /** Quantas transações serão importadas (lidas menos duplicadas). */
  quantidade: number;
}

/** Rótulo do botão principal da janela de importação. */
// ⚙️ [FIM: LIB - IMPORTWINDOW - ESTADO DO BOTAO DA IMPORTACAO]
// ⚙️ [INÍCIO: LIB - IMPORTWINDOW - ROTULO DO BOTAO DA IMPORTACAO]
export function rotuloDoBotaoDaImportacao(estado: EstadoDoBotaoDaImportacao): string {
  if (estado.aguardandoAplicar) {
    return estado.lendo ? ' Aplicando…' : ' Aplicar';
  }
  if (estado.enviando) return ' Importando…';
  return ` Importar ${estado.quantidade} transações`;
}

/**
 * Orçamento de trabalho da gravação do lote: `linhas × lançamentos do histórico`.
 *
 * A ingestão compara cada linha do arquivo com o histórico do workspace (deduplicação + pareamento),
 * então o tempo cresce com esse PRODUTO. Medido em SQLite local, com um extrato de 166 linhas:
 * base 5.000 → 27 s; 10.000 → 69 s; 20.000 → 150 s. Os 300 s de `api.postLote` ficam entre 6 e 9
 * milhões desse produto — usamos o **menor** valor medido (conservador) como orçamento.
 * Num Postgres remoto cada consulta custa mais, então na prática é menor ainda.
 *
 * Detalhes e o plano de escala: `docs/plano-escala-importacao.md`.
 */
export const ORCAMENTO_DE_INGESTAO = 6_000_000;

/**
 * O lote deve ir pela FILA (assíncrono) em vez do `POST` síncrono? (decisão 10A do P3)
 *
 * Mesma conta do aviso de volume — `linhas do arquivo × lançamentos do histórico` —, porque é ela
 * que manda no tempo da gravação. ABAIXO do orçamento o caminho síncrono continua sendo o melhor
 * (o resultado aparece na hora, sem tela de acompanhamento); ACIMA, o lote vai para
 * `POST /api/imports/upload` e a tela passa a mostrar o estado (`src/lib/importStatus.ts`).
 */
// ⚙️ [FIM: LIB - IMPORTWINDOW - ROTULO DO BOTAO DA IMPORTACAO]
// ⚙️ [INÍCIO: LIB - IMPORTWINDOW - DEVE USAR FILA ASSINCRONA]
export function deveUsarFilaAssincrona(linhas: number, historico: number): boolean {
  if (linhas <= 0 || historico <= 0) return false;
  return linhas * historico > ORCAMENTO_DE_INGESTAO;
}

/**
 * Aviso de volume: quando o lote é grande demais para o histórico, avisar ANTES de tentar.
 *
 * Melhor do que deixar o usuário esperar os 300 s e receber um "tempo esgotado" no fim: o aviso
 * explica o motivo e o que fazer (importar em partes). Não bloqueia — é um aviso, porque a conta
 * é uma ESTIMATIVA a partir de medição local.
 */
// ⚙️ [FIM: LIB - IMPORTWINDOW - DEVE USAR FILA ASSINCRONA]
// ⚙️ [INÍCIO: LIB - IMPORTWINDOW - AVISO DE VOLUME]
export function avisoDeVolume(linhas: number, historico: number): string | null {
  if (linhas <= 0 || historico <= 0) return null;
  if (linhas * historico <= ORCAMENTO_DE_INGESTAO) return null;
  const quantos = (valor: number): string => valor.toLocaleString('pt-BR');
  return (
    `Este lote tem ${quantos(linhas)} linha(s) e o histórico tem ${quantos(historico)} ` +
    'lançamento(s): a importação pode passar do tempo máximo e não concluir. Se acontecer, ' +
    'importe em partes (por período).'
  );
}

/**
 * O editor de colunas ("Colunas do documento") aparece nesta janela?
 *
 * Regra DELIBERADAMENTE simples: PDF de EXTRATO com análise + modelo. **Não** exigimos que a
 * análise tenha achado colunas de data/valor: quem decide o que serve é o usuário, e esconder o
 * editor quando a leitura veio por outro caminho (data agrupada, por exemplo) já causou a queixa
 * de "a seleção das colunas não está aparecendo". Se a análise não ajudar, o editor aparece com um
 * aviso — sumir sem explicação é pior.
 *
 * O destino CARTÃO fica de fora: a fatura tem fluxo próprio (sem análise de estrutura).
 */
// ⚙️ [FIM: LIB - IMPORTWINDOW - AVISO DE VOLUME]
// ⚙️ [INÍCIO: LIB - IMPORTWINDOW - MOSTRAR EDITOR DE COLUNAS]
export function mostrarEditorDeColunas(opcoes: {
  formato: string;
  destino: string;
  temAnalise: boolean;
  temModelo: boolean;
}): boolean {
  return (
    opcoes.formato === 'PDF' &&
    opcoes.destino === 'account' &&
    opcoes.temAnalise &&
    opcoes.temModelo
  );
}

/**
 * Texto de apoio do botão: diz o próximo passo em vez de deixar o usuário adivinhar por que o
 * botão está desabilitado.
 */
// ⚙️ [FIM: LIB - IMPORTWINDOW - MOSTRAR EDITOR DE COLUNAS]
// ⚙️ [INÍCIO: LIB - IMPORTWINDOW - AJUDA DO BOTAO DA IMPORTACAO]
export function ajudaDoBotaoDaImportacao(estado: {
  aguardandoAplicar: boolean;
  pendencia: string | null;
}): string | null {
  if (!estado.aguardandoAplicar) return null;
  return estado.pendencia ?? 'Confira as colunas e clique em Aplicar para reler o arquivo.';
}
// ⚙️ [FIM: LIB - IMPORTWINDOW - AJUDA DO BOTAO DA IMPORTACAO]
// ⚙️ [FIM: LIB - IMPORTWINDOW]
