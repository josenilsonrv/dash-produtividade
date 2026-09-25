// ⚙️ [INÍCIO: LIB - PAYROLLFLOW]
import type { Transaction, TransactionSource } from '../types/index.ts';

/**
 * FOLHA no modo local (§55/R3) — porte de `backend/app/domain/payroll.py`.
 *
 * Salário é um ato deliberado: o usuário gera a folha do mês quando fecha a competência.
 *
 * - **Custo**, pela regra de rastreio: o dinheiro saiu da conta para alguém fora do sistema.
 * - O encargo sai do **próprio perfil tributário** (`payrollBurden`), não de alíquota inventada;
 *   e é ZERO em vínculo sem encargo patronal (MEI, autônomo, PJ e pró-labore).
 * - **Idempotência por competência + colaborador** (`folha:<AAAA-MM>:<id>`): gerar duas vezes não
 *   paga ninguém em dobro.
 *
 * A conta de cada lançamento fica ABERTA nas observações ("salário + encargos = total").
 */

export const SOURCE_FOLHA: TransactionSource = 'payroll';

/** Vínculos SEM encargo patronal: o valor pago é o valor do serviço (ou da bolsa de estágio). */
export const VINCULOS_SEM_ENCARGO = [
  'mei',
  'autonomo',
  'autônomo',
  'pj',
  'prolabore',
  'pró-labore',
  'intern',
  'estagio',
  'estágio',
] as const;

/** Dados mínimos de um colaborador — leitura "duck typed" como no backend. */
// ⚙️ [INÍCIO: LIB - PAYROLLFLOW - COLABORADOR DA FOLHA]
export interface ColaboradorDaFolha {
  id?: string;
  name?: string;
  salary?: number;
  type?: string;
  active?: boolean;
  costCenterId?: string | null;
}

/** Perfil tributário: só o que interessa à folha (o encargo). */
// ⚙️ [FIM: LIB - PAYROLLFLOW - COLABORADOR DA FOLHA]
// ⚙️ [INÍCIO: LIB - PAYROLLFLOW - PERFIL DA FOLHA]
export interface PerfilDaFolha {
  payrollBurden?: number;
}
// ⚙️ [FIM: LIB - PAYROLLFLOW - PERFIL DA FOLHA]

// ⚙️ [INÍCIO: LIB - PAYROLLFLOW - CONTEXTO DA FOLHA]
export interface ContextoDaFolha {
  competencia: string;
  vencimento: string;
  workspaceId: string;
  accountId: string;
  categoryId: string;
  subcategoryId?: string | null;
  costCenterId?: string | null;
}
// ⚙️ [FIM: LIB - PAYROLLFLOW - CONTEXTO DA FOLHA]

// ⚙️ [INÍCIO: LIB - PAYROLLFLOW - DETALHE DO CUSTO]
export interface DetalheDoCusto {
  salario: number;
  encargo: number;
  total: number;
}

const arredondar = (valor: number): number => Math.round(valor * 100) / 100;

/** Encargo sobre a folha: a fração do perfil — ou ZERO em vínculo sem encargo. */
// ⚙️ [FIM: LIB - PAYROLLFLOW - DETALHE DO CUSTO]
// ⚙️ [INÍCIO: LIB - PAYROLLFLOW - ENCARGO DO PERFIL]
export function encargoDoPerfil(
  perfil: PerfilDaFolha | null | undefined,
  colaborador?: ColaboradorDaFolha | null,
): number {
  const vinculo = String(colaborador?.type ?? '').trim().toLowerCase();
  if ((VINCULOS_SEM_ENCARGO as readonly string[]).includes(vinculo)) return 0;
  return Math.max(Number(perfil?.payrollBurden ?? 0) || 0, 0);
}

/** `salário`, `encargo` em dinheiro e `total` — o detalhamento que vai nas observações. */
// ⚙️ [FIM: LIB - PAYROLLFLOW - ENCARGO DO PERFIL]
// ⚙️ [INÍCIO: LIB - PAYROLLFLOW - DETALHE DO CUSTO]
export function detalheDoCusto(
  colaborador: ColaboradorDaFolha,
  perfil: PerfilDaFolha | null | undefined,
): DetalheDoCusto {
  const salario = arredondar(Number(colaborador.salary ?? 0) || 0);
  const encargo = arredondar(salario * encargoDoPerfil(perfil, colaborador));
  return { salario, encargo, total: arredondar(salario + encargo) };
}

/** Chave de idempotência: mesma competência + mesmo colaborador = mesmo lançamento. */
export const chaveDaFolha = (competencia: string, colaboradorId: string): string =>
  `folha:${competencia}:${colaboradorId}`;

/**
 * O lançamento de UM colaborador na competência — ou `null` quando não há o que lançar
 * (inativo, sem salário, sem competência/vencimento/conta/categoria).
 */
// ⚙️ [FIM: LIB - PAYROLLFLOW - DETALHE DO CUSTO]
// ⚙️ [INÍCIO: LIB - PAYROLLFLOW - LANCAMENTO DA FOLHA]
export function lancamentoDaFolha(
  colaborador: ColaboradorDaFolha,
  perfil: PerfilDaFolha | null | undefined,
  contexto: ContextoDaFolha,
): Transaction | null {
  // `active` ausente vale como ATIVO (mesmo default do backend).
  if (colaborador.active === false) return null;
  if (!contexto.competencia || !contexto.vencimento || !contexto.accountId || !contexto.categoryId) {
    return null;
  }

  const { salario, encargo, total } = detalheDoCusto(colaborador, perfil);
  if (salario <= 0 || total <= 0) return null;

  const nome = String(colaborador.name ?? '').trim() || 'Colaborador';
  const chave = chaveDaFolha(contexto.competencia, String(colaborador.id ?? ''));
  const titulo = `Folha ${contexto.competencia} — ${nome}`;

  return {
    id: chave,
    workspaceId: contexto.workspaceId,
    type: 'expense',
    description: titulo,
    // §53: nasce com o nome original — a folha é gerada pelo app.
    originalDescription: titulo,
    amount: total,
    date: contexto.vencimento,
    categoryId: contexto.categoryId,
    // §M9/D1: a categoria da Folha é decisão de SISTEMA — nunca reclassificada.
    categorySource: 'system',
    subcategoryId: contexto.subcategoryId ?? undefined,
    // O colaborador já sabe onde o custo dele é rateado; só troca se o chamador pedir.
    costCenterId: contexto.costCenterId ?? colaborador.costCenterId ?? undefined,
    accountId: contexto.accountId,
    status: 'paid',
    tags: ['folha'],
    isFixed: false,
    notes: `Salário ${salario.toFixed(2)} + encargos ${encargo.toFixed(2)} = ${total.toFixed(2)} (competência ${contexto.competencia})`,
    source: SOURCE_FOLHA,
    externalId: chave,
    reconciled: true,
  };
}
// ⚙️ [FIM: LIB - PAYROLLFLOW - LANCAMENTO DA FOLHA]
// ⚙️ [FIM: LIB - PAYROLLFLOW]
