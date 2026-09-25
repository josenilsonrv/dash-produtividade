// ⚙️ [INÍCIO: LIB - IMPORTDESTINATION]
import type { ImportBatchItem } from '../types/index.ts';

/**
 * Destino do lote de importação (§I1): uma CONTA ou um CARTAO — nunca os dois.
 *
 * Compra de cartão não tem `accountId`: ela entra pela fatura e a conta só é debitada no
 * pagamento (`POST /api/statements/pay`). Este módulo é PURO para poder ser testado sem DOM e
 * concentra a regra num só lugar (o `ImportFileModal` só renderiza).
 */
// ⚙️ [INÍCIO: LIB - IMPORTDESTINATION - DESTINO DO LOTE]
export type DestinoDoLote = 'account' | 'card';

/** Linha já coletada (OFX/PDF) ou montada no mapeamento — o que a prévia mostra. */
// ⚙️ [FIM: LIB - IMPORTDESTINATION - DESTINO DO LOTE]
// ⚙️ [INÍCIO: LIB - IMPORTDESTINATION - LINHA DA PREVIA]
export interface LinhaDaPrevia {
  type: 'income' | 'expense';
  description: string;
  amount: number;
  date: string;
  /** Identidade do OFX. */
  fitid?: string;
  installmentGroup?: string;
  installmentNumber?: number;
  installmentTotal?: number;
}

/**
 * Campos de DESTINO do lote no nível do payload (`POST /api/imports`): conta OU cartão.
 *
 * Para cartão o `accountId` NÃO vai — o servidor zera o `accountId` do item e usa o cartão como
 * portador da deduplicação (§P2). Vazio devolve `undefined` para o campo não ser enviado.
 */
export const destinoDoLote = (
  destino: DestinoDoLote,
  accountId: string,
  cardId: string,
): { accountId?: string; cardId?: string } =>
  destino === 'card' ? { cardId: cardId || undefined } : { accountId: accountId || undefined };

/**
 * Monta os ITENS do lote com o destino certo em cada linha: `cardId` para cartão, `accountId`
 * para conta. O resto é o contrato que o servidor já espera (`status: paid`, tag `importado`,
 * override de categoria só quando o usuário escolheu à mão).
 */
export const montarItensDoLote = (
  linhas: LinhaDaPrevia[],
  destino: DestinoDoLote,
  accountId: string,
  cardId: string,
  categoryOverrides: Record<number, string> = {},
): ImportBatchItem[] =>
  linhas.map((linha, indice) => {
    const item: ImportBatchItem = {
      type: linha.type,
      description: linha.description,
      amount: linha.amount,
      date: linha.date,
      status: 'paid',
      tags: ['importado'],
      fitid: linha.fitid,
      installmentGroup: linha.installmentGroup,
      installmentNumber: linha.installmentNumber,
      installmentTotal: linha.installmentTotal,
      categoryId: categoryOverrides[indice] || undefined,
      categorySource: categoryOverrides[indice] ? 'manual' : undefined,
    };
    if (destino === 'card') item.cardId = cardId || undefined;
    else item.accountId = accountId || undefined;
    return item;
  });
// ⚙️ [FIM: LIB - IMPORTDESTINATION - LINHA DA PREVIA]
// ⚙️ [FIM: LIB - IMPORTDESTINATION]
