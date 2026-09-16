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
export function rotuloDoBotaoDaImportacao(estado: EstadoDoBotaoDaImportacao): string {
  if (estado.aguardandoAplicar) {
    return estado.lendo ? ' Aplicando…' : ' Aplicar';
  }
  if (estado.enviando) return ' Importando…';
  return ` Importar ${estado.quantidade} transações`;
}

/**
 * Texto de apoio do botão: diz o próximo passo em vez de deixar o usuário adivinhar por que o
 * botão está desabilitado.
 */
export function ajudaDoBotaoDaImportacao(estado: {
  aguardandoAplicar: boolean;
  pendencia: string | null;
}): string | null {
  if (!estado.aguardandoAplicar) return null;
  return estado.pendencia ?? 'Confira as colunas e clique em Aplicar para reler o arquivo.';
}
