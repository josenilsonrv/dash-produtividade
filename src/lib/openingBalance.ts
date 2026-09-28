// ⚙️ [INÍCIO: LIB - OPENINGBALANCE]
import type { Category, SaldoInicialInput, Transaction } from '../types/index.ts';
import { CHAVE_SALDO_INICIAL, categoriaDeSistema } from './systemCategories.ts';

/**
 * SALDO INICIAL como LANÇAMENTO (§Saldo).
 *
 * O "saldo inicial" NÃO é campo da conta — é uma **receita datada**. Assim ele entra no histórico,
 * nos relatórios e no cálculo do saldo pelo MESMO caminho de qualquer outro lançamento, em vez de
 * ser um número digitado que ninguém consegue auditar depois (e que divergia da soma dos
 * lançamentos no dia seguinte).
 *
 * A categoria é a de SISTEMA (`categoryKey = 'saldo-inicial'`): decisão do app, nunca sobrescrita
 * por regra/reprocessamento (§M9/D4).
 */

/** Título canônico do lançamento — é por ele que o saldo inicial se reconhece na lista. */
export const DESCRICAO_SALDO_INICIAL = 'Saldo inicial';

// ⚙️ [INÍCIO: LIB - OPENINGBALANCE - ENTRADA]
/** O lançamento pronto: `SaldoInicialInput` (o que o usuário informa) + ids do ponto único. */
export interface LancamentoDeSaldoInicial extends SaldoInicialInput {
  /** Id novo do lançamento — gerado pelo ponto único (`generateId`). */
  id: string;
  /** Id da categoria de sistema "Saldo inicial" (já garantida pelo chamador). */
  categoryId: string;
}
// ⚙️ [FIM: LIB - OPENINGBALANCE - ENTRADA]

// ⚙️ [INÍCIO: LIB - OPENINGBALANCE - LANCAMENTO]
export function lancamentoDeSaldoInicial(input: LancamentoDeSaldoInicial): Transaction {
  return {
    id: input.id,
    type: 'income',
    description: DESCRICAO_SALDO_INICIAL,
    amount: input.amount,
    date: input.date,
    accountId: input.accountId,
    categoryId: input.categoryId,
    // Decisão de SISTEMA: nenhuma regra/palavra-chave/reprocessamento reclassifica.
    categorySource: 'system',
    // PAGO: é dinheiro que JÁ está na conta — o efeito no saldo entra na hora.
    status: 'paid',
    tags: [],
    isFixed: false,
  };
}
// ⚙️ [FIM: LIB - OPENINGBALANCE - LANCAMENTO]

/** A categoria de sistema "Saldo inicial" do conjunto — `undefined` quando ainda não existe. */
// ⚙️ [INÍCIO: LIB - OPENINGBALANCE - CATEGORIA]
export const categoriaSaldoInicial = (categories: Category[]): Category | undefined =>
  categoriaDeSistema(categories, CHAVE_SALDO_INICIAL);
// ⚙️ [FIM: LIB - OPENINGBALANCE - CATEGORIA]
// ⚙️ [FIM: LIB - OPENINGBALANCE]
