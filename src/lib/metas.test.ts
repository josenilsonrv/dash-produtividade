// 🧪 [INÍCIO: TESTE - METAS]
import { describe, expect, it } from 'vitest';
import type { Goal, GoalMovement } from '../types/index.ts';
import {
  COBERTURA_DE_ATENCAO,
  JANELA_MINIMA_DIAS,
  MINIMO_DE_DEPOSITOS,
  TOLERANCIA_DE_ATRASO_DIAS,
  corDaSituacao,
  diasEntre,
  motivoDaPrevisao,
  previsaoDaMeta,
  somarDias,
} from './metas.ts';

/**
 * PREVISÃO DA META (depósitos × prazo): a situação, a data projetada e a antecedência são o que a
 * tela mostra na cor da barra e o que o push envia. As fixtures abaixo têm os números conferidos à
 * mão e são repetidas no espelho do backend (`backend/tests/test_goals_forecast.py`).
 */
const meta = (over: Partial<Goal> = {}): Goal => ({
  id: 'g1',
  name: 'Reserva',
  targetAmount: 1000,
  currentAmount: 0,
  deadline: '2026-12-31',
  priority: 'medium',
  icon: 'target',
  color: '#22c55e',
  ...over,
});

const mov = (
  id: string,
  type: GoalMovement['type'],
  amount: number,
  date: string,
): GoalMovement => ({ id, goalId: 'g1', type, amount, date });

describe('metas - datas', () => {
  it('conta os dias entre duas datas e soma dias', () => {
    expect(diasEntre('2026-01-01', '2026-12-31')).toBe(364);
    expect(diasEntre('2026-01-01', '2025-12-31')).toBe(-1);
    expect(somarDias('2026-01-01', 30)).toBe('2026-01-31');
  });
});

describe('metas - depósitos dentro do prazo', () => {
  it('no ritmo: a previsão cai antes do prazo (verde)', () => {
    const previsao = previsaoDaMeta(
      meta({ currentAmount: 600 }),
      [mov('m1', 'deposit', 300, '2026-01-01'), mov('m2', 'deposit', 300, '2026-02-01')],
      '2026-02-01',
    );

    expect(previsao.situacao).toBe('no_ritmo');
    expect(previsao.previsaoConclusao).toBe('2026-02-22');
    expect(previsao.diasDeAtraso).toBe(0);
    expect(previsao.depositos).toBe(2);
    expect(previsao.ultimoDeposito).toBe('2026-02-01');
    expect(corDaSituacao(previsao.situacao).barra).toBe('#16a34a');
    expect(motivoDaPrevisao(previsao)).toContain('dentro do prazo');
  });

  it('atenção: a previsão passa o prazo por até 30 dias (âmbar)', () => {
    const previsao = previsaoDaMeta(
      meta({ currentAmount: 700, deadline: '2026-03-01' }),
      [mov('m1', 'deposit', 60, '2025-12-02'), mov('m2', 'deposit', 60, '2025-12-22')],
      '2026-01-01',
    );

    expect(previsao.situacao).toBe('atencao');
    expect(previsao.previsaoConclusao).toBe('2026-03-17');
    expect(previsao.diasDeAtraso).toBe(16);
    expect(previsao.cobertura).toBeGreaterThanOrEqual(COBERTURA_DE_ATENCAO);
    expect(corDaSituacao(previsao.situacao).barra).toBe('#f59e0b');
  });

  it('atrasada: a previsão passa da tolerância (vermelho)', () => {
    const previsao = previsaoDaMeta(
      meta({ currentAmount: 700, deadline: '2026-02-01' }),
      [mov('m1', 'deposit', 60, '2025-12-02'), mov('m2', 'deposit', 60, '2025-12-22')],
      '2026-01-01',
    );

    expect(previsao.situacao).toBe('atrasada');
    expect(previsao.diasDeAtraso).toBeGreaterThan(TOLERANCIA_DE_ATRASO_DIAS);
    expect(corDaSituacao(previsao.situacao).barra).toBe('#dc2626');
  });

  it('histórico curto não pinta a meta de vermelho (vira atenção)', () => {
    const previsao = previsaoDaMeta(
      meta({ currentAmount: 10, deadline: '2026-02-01' }),
      [mov('m1', 'deposit', 10, '2025-12-02')],
      '2026-01-01',
    );

    expect(previsao.depositos).toBeLessThan(MINIMO_DE_DEPOSITOS);
    expect(previsao.situacao).toBe('atencao');
    expect(motivoDaPrevisao(previsao)).toContain('histórico curto');
  });
});
// 🧪 [FIM: TESTE - METAS]

// 🧪 [INÍCIO: TESTE - METAS - CONCLUSAO E ANTECEDENCIA]
describe('metas - conclusão e antecedência', () => {
  it('concluída ANTES do prazo: identifica os dias de antecedência e fica ROXA', () => {
    const previsao = previsaoDaMeta(
      meta({ currentAmount: 1000 }),
      [mov('m1', 'deposit', 500, '2026-01-10'), mov('m2', 'deposit', 500, '2026-03-01')],
      '2026-06-01',
    );

    expect(previsao.situacao).toBe('concluida_antecipada');
    expect(previsao.concluidaEm).toBe('2026-03-01');
    expect(previsao.diasDeAntecedencia).toBe(305);
    expect(corDaSituacao(previsao.situacao).barra).toBe('#7c3aed');
    expect(motivoDaPrevisao(previsao)).toContain('305 dias antes do prazo');
  });

  it('concluída NO prazo continua verde', () => {
    const previsao = previsaoDaMeta(
      meta({ currentAmount: 1000 }),
      [mov('m1', 'deposit', 1000, '2026-12-31')],
      '2027-01-05',
    );

    expect(previsao.situacao).toBe('concluida');
    expect(previsao.diasDeAntecedencia).toBe(0);
    expect(corDaSituacao(previsao.situacao).barra).toBe('#16a34a');
    expect(motivoDaPrevisao(previsao)).toBe('Concluída no prazo.');
  });

  it('concluída DEPOIS do prazo continua verde e informa os dias', () => {
    const previsao = previsaoDaMeta(
      meta({ currentAmount: 1000 }),
      [mov('m1', 'deposit', 1000, '2027-01-10')],
      '2027-01-20',
    );

    expect(previsao.situacao).toBe('concluida');
    expect(previsao.diasDeAntecedencia).toBe(-10);
    expect(motivoDaPrevisao(previsao)).toContain('10 dias após o prazo');
  });

  it('meta criada já completa não inventa antecedência (verde, data desconhecida)', () => {
    const previsao = previsaoDaMeta(meta({ currentAmount: 1000 }), [], '2026-06-01');

    expect(previsao.situacao).toBe('concluida');
    expect(previsao.concluidaEm).toBeNull();
    expect(previsao.diasDeAntecedencia).toBeNull();
    expect(corDaSituacao(previsao.situacao).barra).toBe('#16a34a');
  });
});
// 🧪 [FIM: TESTE - METAS - CONCLUSAO E ANTECEDENCIA]

// 🧪 [INÍCIO: TESTE - METAS - RETIRADAS E AUSENCIA]
describe('metas - retiradas e ausência de depósitos', () => {
  it('retirada reduz o ritmo (o que conta é o valor líquido)', () => {
    const previsao = previsaoDaMeta(
      meta({ currentAmount: 200 }),
      [mov('m1', 'deposit', 300, '2025-12-01'), mov('m2', 'withdrawal', 100, '2025-12-15')],
      '2026-01-01',
    );

    expect(previsao.depositos).toBe(1);
    // O histórico tem 31 dias (01/12 → 01/01), acima do piso de 30: o ritmo é 200 ÷ 31 × 30.
    expect(previsao.ritmoMensal).toBeCloseTo(
      (200 / diasEntre('2025-12-01', '2026-01-01')) * JANELA_MINIMA_DIAS,
      6,
    );
  });

  it('sem depósitos: atenção antes do prazo, atrasada depois dele', () => {
    const antes = previsaoDaMeta(meta({ deadline: '2026-12-31' }), [], '2026-01-01');
    const depois = previsaoDaMeta(meta({ deadline: '2025-12-01' }), [], '2026-01-01');

    expect(antes.situacao).toBe('atencao');
    expect(depois.situacao).toBe('atrasada');
    expect(depois.diasRestantes).toBe(-31);
  });
});
// 🧪 [FIM: TESTE - METAS - RETIRADAS E AUSENCIA]

