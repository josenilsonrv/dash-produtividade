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
 * Modelo do TEMPO da ingestão (Fase 4 / speed-T2) — estimativa em segundos, a partir do
 * `scripts/benchmark-fatiamento.py` (SQLite local; ver `docs/plano-escala-importacao.md` §10).
 *
 * Depois do speed-T2 a base do histórico é lida **UMA VEZ por lote** (não a cada página): o driver
 * monta base + índice de dedup + contexto e reusa nas páginas, e o pareamento roda uma vez no fim
 * (`backend/app/domain/ingest.py::ingerir_lote_fatiado`). Daí a conta
 * `histórico × base + linhas × comparação` — o termo do histórico **não** multiplica pelo número
 * de páginas. Medido: lote 2.000 × histórico 2.000 → 7,15 s; × 5.000 → 10,81 s (o modelo bate).
 *
 * `FATIA_DE_INGESTAO` espelha `backend/app/domain/ingest.py::FATIA_DE_INGESTAO` (se um mudar, o
 * outro muda junto).
 */
export const FATIA_DE_INGESTAO = 1000;
/** Comparação/criação por linha (medido ~2,4-2,6 ms; arredondado para 2,5 ms). */
const SEGUNDOS_POR_LINHA = 0.0025;
/** Base lida UMA vez por lote, por linha do histórico (medido ~1,0-1,1 ms). */
const SEGUNDOS_POR_LINHA_HISTORICA = 0.001;
/** Abaixo disto, o caminho síncrono é tranquilo (nada a avisar). */
export const AVISO_DE_VOLUME_SEGUNDOS = 15;
/**
 * Teto do caminho SÍNCRONO. Acima disto o lote vai para a FILA (F2). O valor tem margem para o
 * Postgres REMOTO (mais lento que o SQLite das medições) ficar bem abaixo dos 300 s do `postLote`.
 */
export const LIMITE_SINCRONO_SEGUNDOS = 60;

/** Estimativa (s) da gravação do lote: `histórico × base + linhas × comparação`. */
export function estimarSegundosDaImportacao(linhas: number, historico: number): number {
  if (linhas <= 0) return 0;
  return Math.max(0, historico) * SEGUNDOS_POR_LINHA_HISTORICA + linhas * SEGUNDOS_POR_LINHA;
}

/**
 * O lote deve ir pela FILA (assíncrono) em vez do `POST` síncrono? (decisão 10A do P3)
 *
 * Acima do teto do caminho síncrono (`LIMITE_SINCRONO_SEGUNDOS`) a tela usa
 * `POST /api/imports/upload` e passa a mostrar o estado (`src/lib/importStatus.ts`).
 */
// ⚙️ [FIM: LIB - IMPORTWINDOW - ROTULO DO BOTAO DA IMPORTACAO]
// ⚙️ [INÍCIO: LIB - IMPORTWINDOW - DEVE USAR FILA ASSINCRONA]
export function deveUsarFilaAssincrona(linhas: number, historico: number): boolean {
  return estimarSegundosDaImportacao(linhas, historico) > LIMITE_SINCRONO_SEGUNDOS;
}

/**
 * Aviso de VOLUME: quando a estimativa passa do `AVISO_DE_VOLUME_SEGUNDOS` (mas ainda cabe no
 * caminho síncrono), avisar quanto pode demorar. Não bloqueia — é para o usuário decidir importar
 * em partes.
 */
// ⚙️ [FIM: LIB - IMPORTWINDOW - DEVE USAR FILA ASSINCRONA]
// ⚙️ [INÍCIO: LIB - IMPORTWINDOW - AVISO DE VOLUME]
export function avisoDeVolume(linhas: number, historico: number): string | null {
  const segundos = estimarSegundosDaImportacao(linhas, historico);
  if (segundos <= AVISO_DE_VOLUME_SEGUNDOS) return null;
  const quantos = (valor: number): string => valor.toLocaleString('pt-BR');
  return (
    `Este lote tem ${quantos(linhas)} linha(s) e o histórico tem ${quantos(historico)} ` +
    `lançamento(s): a importação pode levar cerca de ${Math.round(segundos)} s. ` +
    'Se ficar lento, importe em partes (por período).'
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
