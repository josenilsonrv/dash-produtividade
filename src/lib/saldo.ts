// ⚙️ [INÍCIO: LIB - SALDO]
/**
 * SALDO — o dinheiro que está na CONTA CORRENTE.
 *
 * Definição do produto: "Saldo" é o que está nas contas marcadas como CONTA CORRENTE
 * (`account.type === 'checking'`), ACUMULADO de todos os meses e anos. Poupança, carteira
 * digital, dinheiro e investimento NÃO entram no Saldo — eles compõem o PATRIMÔNIO
 * (`src/lib/patrimony.ts`).
 *
 * Consequência direta: transferir de uma conta corrente para a poupança REDUZ o Saldo — a
 * ponta que saiu é de conta corrente; a que entrou, não.
 *
 * Fonte única: nenhuma tela soma saldo por conta própria; todas chamam daqui.
 */
import type { Account, Transaction } from '../types/index.ts';

/** Tipo de conta que representa a CONTA CORRENTE (a base do Saldo). */
export const TIPO_CONTA_CORRENTE: Account['type'] = 'checking';

/** Esta conta é uma CONTA CORRENTE (entra no Saldo)? */
// ⚙️ [INÍCIO: LIB - SALDO - EH CONTA CORRENTE]
export function ehContaCorrente(account: Pick<Account, 'type'>): boolean {
  return account.type === TIPO_CONTA_CORRENTE;
}
// ⚙️ [FIM: LIB - SALDO - EH CONTA CORRENTE]

/** As contas correntes do conjunto — a base do Saldo. */
// ⚙️ [INÍCIO: LIB - SALDO - CONTAS CORRENTES]
export function contasCorrentes(accounts: Account[]): Account[] {
  return accounts.filter(ehContaCorrente);
}
// ⚙️ [FIM: LIB - SALDO - CONTAS CORRENTES]

/**
 * §59 — PAGO/RECEBIDO SÓ EM CONTA CORRENTE.
 *
 * Consequência direta da definição acima: se o Saldo é a soma das contas correntes, um lançamento
 * **pago** fora delas (poupança, carteira digital, dinheiro, investimento) — ou sem conta nenhuma —
 * movimenta dinheiro que o Saldo nunca vê: a despesa entra no Resultado e o dinheiro parece ter
 * saído do nada. O produto recusa isso: o servidor responde **422**
 * (`domain/balances.py::assert_pagamento_em_conta_corrente`). Aqui está o MESMO critério, para a tela
 * avisar antes de enviar — quem decide continua sendo o servidor.
 *
 * Vale para **despesa** (a conta que pagou), **receita** (a conta que recebeu — mesmo critério: assim
 * as duas pontas do resultado passam pela conta corrente e o Saldo fecha com receitas − despesas,
 * independente das movimentações) e **transferência** (basta UMA das pontas ser corrente: é o caso do
 * pagamento da fatura, §D2). Fica de fora a **compra no cartão** (fato do extrato; não sai de conta).
 */
// ⚙️ [INÍCIO: LIB - SALDO - PAGO SO EM CONTA CORRENTE]
/** O mínimo de um lançamento para a regra valer — serve para `Transaction` e para o formulário. */
export interface LancamentoParaPagamento {
  type: Transaction['type'];
  status: Transaction['status'];
  accountId?: string;
  toAccountId?: string;
  cardId?: string;
}

/** A conta citada pelo id — `undefined` quando o id não está na lista (não há tipo a conferir). */
const contaCitada = (accounts: Account[], id?: string): Account | undefined =>
  id ? accounts.find((account) => account.id === id) : undefined;

/**
 * Por que este lançamento NÃO pode estar pago — `null` quando está tudo certo.
 *
 * Conta desconhecida não bloqueia: não há tipo para conferir e, sozinha, a linha não move saldo
 * nenhum — o servidor faz igual.
 */
export function motivoPagamentoForaDaContaCorrente(
  lancamento: LancamentoParaPagamento,
  accounts: Account[],
): string | null {
  if (lancamento.status !== 'paid') return null;
  if (lancamento.cardId) return null; // §D2: compra no cartão não debita conta
  // A RECEITA entra na regra como a despesa: as duas pontas do resultado na conta corrente é o que
  // faz o Saldo fechar com receitas − despesas.
  const rotulo = lancamento.type === 'income' ? 'Recebido' : 'Pago';

  if (lancamento.type === 'transfer') {
    const ids = [lancamento.accountId, lancamento.toAccountId].filter(
      (id): id is string => Boolean(id),
    );
    const pontas = ids
      .map((id) => contaCitada(accounts, id))
      .filter((conta): conta is Account => Boolean(conta));
    if (pontas.some(ehContaCorrente)) return null;
    if (ids.length > 0 && pontas.length === 0) return null;
    return 'Transferência paga precisa de uma conta corrente em uma das pontas (origem ou destino) — §59.';
  }

  if (!lancamento.accountId) return `Lançamento ${rotulo.toLowerCase()} precisa de uma conta corrente (§59).`;
  const conta = contaCitada(accounts, lancamento.accountId);
  if (!conta || ehContaCorrente(conta)) return null;
  return `${rotulo} só em conta corrente (§59): "${conta.name}" não entra no Saldo — escolha a conta corrente ou marque como Pendente.`;
}
// ⚙️ [FIM: LIB - SALDO - PAGO SO EM CONTA CORRENTE]

/**
 * SALDO: soma dos saldos das contas correntes (acumulado de todos os meses/anos).
 *
 * O saldo de cada conta JÁ é acumulado — é o que `domain/balances.py::apply_effect` mantém a
 * cada lançamento pago. Aqui só se separa o que é CONTA CORRENTE do que é patrimônio.
 */
// ⚙️ [INÍCIO: LIB - SALDO - SALDO EM CONTAS CORRENTES]
export function saldoEmContasCorrentes(accounts: Account[]): number {
  const total = contasCorrentes(accounts).reduce((soma, account) => soma + account.balance, 0);
  return Math.round(total * 100) / 100;
}
// ⚙️ [FIM: LIB - SALDO - SALDO EM CONTAS CORRENTES]

/**
 * §61 — AVISO de saldo NEGATIVO sem ponto de partida.
 *
 * Conta cujo saldo o APP calcula (`balanceSource !== 'institution'`) que ficou negativa e SEM
 * "Ajuste"/"Saldo inicial": quase sempre e' dinheiro que JA existia antes da janela importada (o
 * extrato de um so' mes), que o app nao ve'. Quem DETECTA e' o servidor (dono do numero) e o manda
 * em `dashboard/summary.contasSemLastro`; aqui so' MONTAMOS o texto do insight — a tela NAO cria
 * lancamento nenhum (quem cria o "Ajuste" e' o `POST /api/lastro/ajustar`).
 */
// ⚙️ [INÍCIO: LIB - SALDO - AVISO SALDO SEM PONTO DE PARTIDA]
/** Uma conta cujo saldo o app calcula e ficou negativo — vem de `dashboard/summary.contasSemLastro`. */
export interface ContaSemLastro {
  id: string;
  name: string;
  balance: number;
}

/** O texto do insight de saldo negativo sem ponto de partida. */
export interface AvisoSaldoSemPontoDePartida {
  title: string;
  text: string;
}

/**
 * Monta o aviso a partir das contas negativas sem lastro. Devolve `null` quando nao ha nada a
 * avisar (lista vazia ou nenhuma negativa) — o Dashboard so' mostra a secao com dado real.
 */
export function avisoSaldoSemPontoDePartida(
  contas: ContaSemLastro[] | undefined | null,
  formatCurrency: (valor: number) => string,
): AvisoSaldoSemPontoDePartida | null {
  const negativas = (contas ?? []).filter((conta) => conta.balance < 0);
  if (negativas.length === 0) return null;

  const total = negativas.reduce((soma, conta) => soma + conta.balance, 0);
  const alvo = negativas.length === 1 ? `"${negativas[0].name}"` : `${negativas.length} contas`;
  return {
    title: 'Saldo negativo sem ponto de partida',
    text:
      `O saldo de ${alvo} está negativo (${formatCurrency(total)}): o dinheiro que já existia antes ` +
      'do período importado não aparece no app. Registre o "Saldo inicial" da conta ou importe o ' +
      'período anterior.',
  };
}
// ⚙️ [FIM: LIB - SALDO - AVISO SALDO SEM PONTO DE PARTIDA]
// ⚙️ [FIM: LIB - SALDO]