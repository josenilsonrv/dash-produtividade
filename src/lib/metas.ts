// ⚙️ [INÍCIO: LIB - METAS]
/**
 * PREVISÃO DA META a partir dos DEPÓSITOS e do PRAZO — a regra num só lugar.
 *
 * Entram o VALOR de cada depósito (não a quantidade deles), o histórico completo e o prazo
 * estipulado. A regra é PURA (sem React/DOM) para poder ser testada, e é ESPELHADA no backend
 * (`backend/app/domain/goals.py`), que precisa das mesmas respostas para o push. Os limiares e a
 * paleta abaixo são o CONTRATO entre os dois lados (`src/tests/contratoPrevisaoDeMeta.test.ts`).
 *
 * Por que derivar a conclusão do histórico: a meta não guarda `completedAt`. Somando os depósitos
 * (menos as retiradas) chega-se ao valor que ela tinha ANTES das movimentações registradas; daí em
 * diante basta percorrer as movimentações até o acumulado atingir o alvo — a data desse cruzamento é
 * a conclusão. Meta que já nasceu completa (valor digitado no formulário) não tem data: mostra
 * "concluída" em VERDE, nunca um roxo inventado.
 */
import type { Goal, GoalMovement, PrevisaoDaMeta, SituacaoDaMeta } from '../types/index.ts';
import { formatDate, todayISO } from './format.ts';

/** Piso do histórico: um depósito de hoje não pode virar "ritmo do mês". */
export const JANELA_MINIMA_DIAS = 30;
/** Até quantos dias DEPOIS do prazo a previsão ainda é "atenção" (acima disso é atraso). */
export const TOLERANCIA_DE_ATRASO_DIAS = 30;
/** Quanto do esforço necessário o ritmo precisa cobrir para não ser atraso. */
export const COBERTURA_DE_ATENCAO = 0.7;
/** Abaixo disso o histórico é curto para prever — não se pinta a meta de vermelho. */
export const MINIMO_DE_DEPOSITOS = 2;
/** Dias considerados em um mês (mesma conta do "guardar/mês"). */
export const DIAS_NO_MES = 30;

// ⚙️ [INÍCIO: LIB - METAS - CORES DA SITUACAO]
/**
 * Paleta do SEMÁFORO (situação → cor da barra + texto + chip).
 *
 * O roxo NÃO existe na paleta de identidade das metas (`GoalFormModal.COLORS`), então ele só pode
 * significar uma coisa: alvo batido COM ANTECEDÊNCIA. Verde = dentro do prazo; âmbar = atenção;
 * vermelho = atraso. As classes são literais de propósito (o Tailwind só gera o que encontra).
 */
export const CORES_DA_SITUACAO: Record<
  SituacaoDaMeta,
  { barra: string; texto: string; chip: string }
> = {
  concluida_antecipada: {
    barra: '#7c3aed',
    texto: 'text-violet-600 dark:text-violet-400',
    chip: 'bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300',
  },
  concluida: {
    barra: '#16a34a',
    texto: 'text-green-600 dark:text-green-400',
    chip: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300',
  },
  no_ritmo: {
    barra: '#16a34a',
    texto: 'text-green-600 dark:text-green-400',
    chip: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300',
  },
  atencao: {
    barra: '#f59e0b',
    texto: 'text-amber-600 dark:text-amber-400',
    chip: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300',
  },
  atrasada: {
    barra: '#dc2626',
    texto: 'text-red-600 dark:text-red-400',
    chip: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300',
  },
};

/** Rótulo curto do chip, igual em todos os lugares que mostram a situação. */
export const rotuloDaSituacao = (situacao: SituacaoDaMeta): string =>
  situacao === 'concluida_antecipada'
    ? 'Concluída antes do prazo'
    : situacao === 'concluida'
      ? 'Concluída'
      : situacao === 'no_ritmo'
        ? 'No ritmo'
        : situacao === 'atencao'
          ? 'Atenção'
          : 'Atrasada';
// ⚙️ [FIM: LIB - METAS - CORES DA SITUACAO]


// ⚙️ [INÍCIO: LIB - METAS - DATAS]
const MS_POR_DIA = 86_400_000;

/** Milissegundos UTC de uma data `YYYY-MM-DD` (ou `null` quando inválida). */
function emMilissegundos(chave: string): number | null {
  const [ano, mes, dia] = String(chave ?? '').split('-').map(Number);
  if (!ano || !mes || !dia) return null;
  return Date.UTC(ano, mes - 1, dia);
}

/** Dias de `de` até `ate` (positivo quando `ate` é depois). Datas inválidas devolvem 0. */
export function diasEntre(de: string, ate: string): number {
  const inicio = emMilissegundos(de);
  const fim = emMilissegundos(ate);
  if (inicio === null || fim === null) return 0;
  return Math.round((fim - inicio) / MS_POR_DIA);
}

/** Soma (ou subtrai) dias de uma chave `YYYY-MM-DD`. */
export function somarDias(chave: string, dias: number): string {
  const base = emMilissegundos(chave);
  if (base === null) return chave;
  return new Date(base + dias * MS_POR_DIA).toISOString().slice(0, 10);
}
// ⚙️ [FIM: LIB - METAS - DATAS]

// ⚙️ [INÍCIO: LIB - METAS - PREVISAO]
const somaDe = (movimentos: GoalMovement[]): number =>
  movimentos.reduce((total, movimento) => total + (Number(movimento.amount) || 0), 0);

/**
 * Previsão completa da meta: dias restantes, ritmo por depósitos, data projetada e situação.
 *
 * @param hoje data de referência (`YYYY-MM-DD`) — explícita nos testes.
 */
export function previsaoDaMeta(
  goal: Goal,
  movements: GoalMovement[],
  hoje: string = todayISO(),
): PrevisaoDaMeta {
  const alvo = Number(goal.targetAmount) || 0;
  const atual = Number(goal.currentAmount) || 0;
  const prazo = emMilissegundos(goal.deadline) === null ? '' : goal.deadline;
  const diasRestantes = prazo ? diasEntre(hoje, prazo) : 0;
  const progresso = alvo > 0 ? (atual / alvo) * 100 : 0;
  const falta = Math.max(alvo - atual, 0);

  const ordenadas = [...(movements ?? [])]
    .filter((movimento) => emMilissegundos(movimento.date) !== null)
    .sort((a, b) => a.date.localeCompare(b.date));
  const depositos = ordenadas.filter((movimento) => movimento.type === 'deposit');
  const retiradas = ordenadas.filter((movimento) => movimento.type === 'withdrawal');
  const liquido = somaDe(depositos) - somaDe(retiradas);
  /** Quanto a meta tinha ANTES das movimentações registradas (valor do formulário). */
  const inicial = atual - liquido;

  // DATA DE CONCLUSÃO: primeira movimentação em que o acumulado atinge o alvo.
  let concluidaEm: string | null = null;
  const concluida = alvo > 0 && atual >= alvo;
  if (concluida && inicial < alvo) {
    let acumulado = inicial;
    for (const movimento of ordenadas) {
      acumulado += movimento.type === 'deposit' ? movimento.amount : -movimento.amount;
      if (acumulado >= alvo) {
        concluidaEm = movimento.date;
        break;
      }
    }
  }
  const diasDeAntecedencia = concluidaEm && prazo ? diasEntre(concluidaEm, prazo) : null;

  // RITMO: valor líquido dos depósitos por dia desde o primeiro movimento registrado.
  const primeiro = ordenadas[0]?.date ?? null;
  const diasDeHistorico = primeiro
    ? Math.max(JANELA_MINIMA_DIAS, diasEntre(primeiro, hoje))
    : JANELA_MINIMA_DIAS;
  const ritmoDiario = liquido / Math.max(diasDeHistorico, 1);
  const ritmoMensal = ritmoDiario * DIAS_NO_MES;
  const mesesRestantes = Math.max(Math.ceil(Math.max(diasRestantes, 1) / DIAS_NO_MES), 1);
  const necessarioPorMes = falta > 0 ? falta / mesesRestantes : 0;
  const cobertura = necessarioPorMes > 0 ? ritmoMensal / necessarioPorMes : falta > 0 ? 0 : 1;
  const previsaoConclusao =
    falta <= 0 ? null : ritmoDiario > 0 ? somarDias(hoje, Math.ceil(falta / ritmoDiario)) : null;

  // SITUAÇÃO (a ordem importa).
  let situacao: SituacaoDaMeta;
  if (concluida) {
    situacao =
      diasDeAntecedencia !== null && diasDeAntecedencia > 0 ? 'concluida_antecipada' : 'concluida';
  } else if (!prazo) {
    situacao = 'atencao';
  } else if (depositos.length === 0) {
    situacao = diasRestantes < 0 ? 'atrasada' : 'atencao';
  } else if (diasRestantes < 0) {
    situacao = 'atrasada';
  } else if (
    previsaoConclusao !== null &&
    diasEntre(previsaoConclusao, prazo) >= 0 &&
    cobertura >= 1
  ) {
    situacao = 'no_ritmo';
  } else if (
    previsaoConclusao !== null &&
    diasEntre(previsaoConclusao, somarDias(prazo, TOLERANCIA_DE_ATRASO_DIAS)) >= 0 &&
    cobertura >= COBERTURA_DE_ATENCAO
  ) {
    situacao = 'atencao';
  } else {
    situacao = 'atrasada';
  }
  // HISTÓRICO CURTO: com menos de dois depósitos a projeção é frágil — não se pinta de vermelho.
  if (situacao === 'atrasada' && depositos.length < MINIMO_DE_DEPOSITOS && diasRestantes >= 0) {
    situacao = 'atencao';
  }

  const diasDeAtraso =
    previsaoConclusao && prazo
      ? Math.max(-diasEntre(previsaoConclusao, prazo), 0)
      : diasRestantes < 0
        ? Math.abs(diasRestantes)
        : 0;

  return {
    situacao,
    progresso,
    falta,
    diasRestantes,
    ritmoMensal,
    necessarioPorMes,
    cobertura,
    previsaoConclusao,
    concluidaEm,
    diasDeAntecedencia,
    diasDeAtraso,
    depositos: depositos.length,
    ultimoDeposito: depositos[depositos.length - 1]?.date ?? null,
  };
}
// ⚙️ [FIM: LIB - METAS - PREVISAO]

// ⚙️ [INÍCIO: LIB - METAS - MOTIVO]
/** Frase pronta que explica a situação (usada no card, no painel e no texto do push). */
export function motivoDaPrevisao(previsao: PrevisaoDaMeta): string {
  const { situacao, diasDeAntecedencia, previsaoConclusao, depositos, diasRestantes, diasDeAtraso } =
    previsao;

  if (situacao === 'concluida_antecipada') {
    return `Concluída ${diasDeAntecedencia} dia${diasDeAntecedencia === 1 ? '' : 's'} antes do prazo 🎉`;
  }
  if (situacao === 'concluida') {
    if (diasDeAntecedencia === 0) return 'Concluída no prazo.';
    if (diasDeAntecedencia !== null && diasDeAntecedencia < 0) {
      return `Concluída ${Math.abs(diasDeAntecedencia)} dia${diasDeAntecedencia === -1 ? '' : 's'} após o prazo.`;
    }
    return 'Concluída.';
  }
  if (situacao === 'no_ritmo') {
    return previsaoConclusao
      ? `No ritmo: previsão de conclusão em ${formatDate(previsaoConclusao)}, dentro do prazo.`
      : 'No ritmo.';
  }
  if (situacao === 'atencao') {
    if (depositos === 0) return 'Atenção: nenhum depósito registrado ainda.';
    if (depositos < MINIMO_DE_DEPOSITOS) {
      return `Atenção: histórico curto (${depositos} depósito) — registre mais depósitos para prever o prazo.`;
    }
    return previsaoConclusao
      ? `Atenção: no ritmo atual, conclui em ${formatDate(previsaoConclusao)} — ${diasDeAtraso} dia${diasDeAtraso === 1 ? '' : 's'} depois do prazo.`
      : 'Atenção: o ritmo dos depósitos não cobre o valor que falta.';
  }
  if (diasRestantes < 0) {
    return `Atrasada: o prazo venceu há ${Math.abs(diasRestantes)} dia${Math.abs(diasRestantes) === 1 ? '' : 's'}.`;
  }
  return previsaoConclusao
    ? `Atrasada: no ritmo atual, conclui em ${formatDate(previsaoConclusao)} — ${diasDeAtraso} dia${diasDeAtraso === 1 ? '' : 's'} depois do prazo.`
    : 'Atrasada: sem depósitos suficientes para cumprir o prazo.';
}
// ⚙️ [FIM: LIB - METAS - MOTIVO]

// ⚙️ [INÍCIO: LIB - METAS - COR DA SITUACAO]
/** Cor do semáforo para a situação (barra, texto e chip). */
export const corDaSituacao = (situacao: SituacaoDaMeta) => CORES_DA_SITUACAO[situacao];
// ⚙️ [FIM: LIB - METAS - COR DA SITUACAO]
// ⚙️ [FIM: LIB - METAS]

