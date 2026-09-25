// ⚙️ [INÍCIO: LIB - FATURAPERIODO]
/**
 * Ano de referência da FATURA (§6 do plano `historico-importacoes`).
 *
 * As datas `dd/mm` sem ano do PDF precisam de um ano para virar data. No modo fatura esse ano é o
 * do CICLO escolhido pelo usuário (`YYYY-MM`) — e **não** o ano corrente: importar a fatura de
 * dezembro do ano passado usando o ano de hoje deslocaria TODAS as compras em um ano.
 *
 * Função PURA: o `hoje` é injetável para o teste não depender do relógio.
 */

const MES_ANO = /^(\d{4})-(\d{2})$/;

/** Ano do dia de hoje (`hoje` no formato `YYYY-MM-DD`, opcional para teste). */
const anoDeHoje = (hoje?: string): number =>
  (hoje ? new Date(`${hoje}T00:00:00`) : new Date()).getFullYear();

/**
 * Ano a usar nas datas `dd/mm` sem ano (o "ano do ciclo"): sai do mês/ano escolhido (`YYYY-MM`);
 * inválido/vazio cai no ano de hoje.
 */
export function anoDaReferencia(mesReferencia: string, hoje?: string): number {
  const casou = MES_ANO.exec((mesReferencia ?? '').trim());
  const mes = casou ? Number(casou[2]) : 0;
  if (casou && mes >= 1 && mes <= 12) return Number(casou[1]);
  return anoDeHoje(hoje);
}
// ⚙️ [FIM: LIB - FATURAPERIODO]
