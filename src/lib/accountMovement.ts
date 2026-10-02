// ⚙️ [INÍCIO: LIB - ACCOUNTMOVEMENT]
/**
 * MOVIMENTAÇÃO DE UMA CONTA (caixa) — o que ENTRA e o que SAI de cada conta.
 *
 * Espelho de `backend/app/domain/balances.py::apply_effect` (e de `divergence.py::_efeito_no_saldo`):
 * só o que está **PAGO** e **SEM cartão** move a conta — uma compra no cartão não debita nada aqui
 * (§D2: o dinheiro sai UMA vez, no pagamento da fatura).
 *
 * As pontas do dinheiro:
 * - `income`   → credita a conta de origem (`accountId`);
 * - `expense`  → debita a conta (`accountId`);
 * - `transfer` → **debita a ORIGEM** (`accountId`) e **credita o DESTINO** (`toAccountId`) — é o que
 *   faz a tela de Contas enxergar a transferência nas movimentações das DUAS contas envolvidas;
 * - transferência com a MESMA conta nas duas pontas (§47 — crédito sem contrapartida): vale só a
 *   ponta de DESTINO, que recebe o valor (mesma regra do `apply_effect`).
 */
import type { Transaction } from '../types/index.ts';
import { isPaid } from './financeRules.ts';

/** Arredonda para centavos — evita o `0.30000000000000004` das somas de float. */
const centavos = (valor: number): number => Math.round(valor * 100) / 100;

// ⚙️ [INÍCIO: LIB - ACCOUNTMOVEMENT - MOVIMENTO DA CONTA]
export interface MovimentoDaConta {
  /** Receitas pagas que caíram nesta conta. */
  entradas: number;
  /** Despesas pagas (sem cartão) que saíram desta conta. */
  saidas: number;
  /** Transferências PAGAS recebidas por esta conta (ela foi o destino). */
  transferenciasEntrou: number;
  /** Transferências PAGAS enviadas por esta conta (ela foi a origem). */
  transferenciasSaiu: number;
  /** `(entradas + transferenciasEntrou) − (saidas + transferenciasSaiu)` — a variação do saldo. */
  movimento: number;
}

/**
 * Quanto cada lançamento move ESTA conta — o que a tela de Contas mostra por conta.
 *
 * `transactions` deve ser a lista do PERÍODO (o mês do filtro). A função olha as duas pontas: uma
 * transferência a favor entra pelos lançamentos cujo `toAccountId` é esta conta, mesmo que o
 * `accountId` seja de outra.
 */
export function movimentoDaConta(accountId: string, transactions: Transaction[]): MovimentoDaConta {
  let entradas = 0;
  let saidas = 0;
  let transferenciasEntrou = 0;
  let transferenciasSaiu = 0;

  if (accountId) {
    for (const t of transactions) {
      if (!isPaid(t) || t.cardId) continue; // §D2: o que não está pago (ou é do cartão) não move a conta.
      const valor = t.amount ?? 0;

      if (t.type === 'income') {
        if (t.accountId === accountId) entradas += valor;
      } else if (t.type === 'expense') {
        if (t.accountId === accountId) saidas += valor;
      } else if (t.type === 'transfer') {
        const origem = t.accountId;
        const destino = t.toAccountId;
        if (origem && origem === destino) {
          // §47: a outra ponta não é uma conta do app — o valor ENTRA e nada é debitado dela.
          if (destino === accountId) transferenciasEntrou += valor;
          continue;
        }
        if (origem === accountId) transferenciasSaiu += valor;
        if (destino === accountId) transferenciasEntrou += valor;
      }
    }
  }

  const movimento = entradas + transferenciasEntrou - saidas - transferenciasSaiu;
  return {
    entradas: centavos(entradas),
    saidas: centavos(saidas),
    transferenciasEntrou: centavos(transferenciasEntrou),
    transferenciasSaiu: centavos(transferenciasSaiu),
    movimento: centavos(movimento),
  };
}
// ⚙️ [FIM: LIB - ACCOUNTMOVEMENT - MOVIMENTO DA CONTA]
// ⚙️ [FIM: LIB - ACCOUNTMOVEMENT]
