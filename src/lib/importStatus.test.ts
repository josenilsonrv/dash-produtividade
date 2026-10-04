// ⚙️ [INÍCIO: LIB - IMPORTSTATUS]
/**
 * Estado de um lote ASSÍNCRONO (F2). Módulo puro: nada de DOM.
 *
 * O selo só aparece no Histórico quando o estado NÃO é o normal (`completed`): a maioria dos lotes
 * é síncrona e já nasce concluída — marcar todos seria ruído.
 */
import { describe, expect, it } from 'vitest';
import {
  etapaDoStatus,
  loteEmAndamento,
  loteFalhou,
  precisaMostrarStatus,
  progressoDoLote,
  rotuloDoStatus,
} from './importStatus.ts';

// 🧪 [INÍCIO: TESTE - ROTULO DO STATUS]
describe('rotuloDoStatus', () => {
  it('traduz cada estado do lote', () => {
    expect(rotuloDoStatus('pending')).toBe('Na fila');
    expect(rotuloDoStatus('processing')).toBe('Processando');
    expect(rotuloDoStatus('completed')).toBe('Concluída');
    expect(rotuloDoStatus('partial')).toBe('Concluída com erros');
    expect(rotuloDoStatus('failed')).toBe('Falhou');
  });

  it('sem estado (lote síncrono ou histórico antigo) não há rótulo', () => {
    expect(rotuloDoStatus(undefined)).toBeNull();
    expect(rotuloDoStatus(null)).toBeNull();
    expect(rotuloDoStatus('')).toBeNull();
  });
});
// 🧪 [FIM: TESTE - ROTULO DO STATUS]

// 🧪 [INÍCIO: TESTE - LOTE EM ANDAMENTO]
describe('loteEmAndamento', () => {
  it('só `pending`/`processing` continuam em andamento (a tela segue acompanhando)', () => {
    expect(loteEmAndamento('pending')).toBe(true);
    expect(loteEmAndamento('processing')).toBe(true);
  });

  it('os estados terminais encerram o acompanhamento', () => {
    expect(loteEmAndamento('completed')).toBe(false);
    expect(loteEmAndamento('partial')).toBe(false);
    expect(loteEmAndamento('failed')).toBe(false);
    expect(loteEmAndamento(undefined)).toBe(false);
  });
});
// 🧪 [FIM: TESTE - LOTE EM ANDAMENTO]

// 🧪 [INÍCIO: TESTE - LOTE FALHOU]
describe('loteFalhou', () => {
  it('só `failed` é falha (concluir com erros NÃO é o mesmo que falhar)', () => {
    expect(loteFalhou('failed')).toBe(true);
    expect(loteFalhou('partial')).toBe(false);
    expect(loteFalhou('completed')).toBe(false);
    expect(loteFalhou(undefined)).toBe(false);
  });
});
// 🧪 [FIM: TESTE - LOTE FALHOU]

// 🧪 [INÍCIO: TESTE - PRECISA MOSTRAR STATUS]
describe('precisaMostrarStatus', () => {
  it('não marca o estado normal nem o lote sem estado (síncrono)', () => {
    expect(precisaMostrarStatus('completed')).toBe(false);
    expect(precisaMostrarStatus(undefined)).toBe(false);
    expect(precisaMostrarStatus(null)).toBe(false);
    expect(precisaMostrarStatus('')).toBe(false);
  });

  it('marca fila, processando, falha e conclusão com erros', () => {
    expect(precisaMostrarStatus('pending')).toBe(true);
    expect(precisaMostrarStatus('processing')).toBe(true);
    expect(precisaMostrarStatus('failed')).toBe(true);
    expect(precisaMostrarStatus('partial')).toBe(true);
  });
});
// 🧪 [FIM: TESTE - PRECISA MOSTRAR STATUS]

// 🧪 [INÍCIO: TESTE - ETAPA DO STATUS]
describe('etapaDoStatus (speed/T2)', () => {
  it('traduz cada etapa do processamento', () => {
    expect(etapaDoStatus('queued')).toBe('Na fila');
    expect(etapaDoStatus('writing')).toBe('Gravando os lançamentos');
    expect(etapaDoStatus('matching')).toBe('Conciliando as transferências');
    expect(etapaDoStatus('done')).toBe('Concluída');
  });

  it('sem etapa cai em "Na fila"', () => {
    expect(etapaDoStatus(undefined)).toBe('Na fila');
    expect(etapaDoStatus(null)).toBe('Na fila');
  });
});
// 🧪 [FIM: TESTE - ETAPA DO STATUS]

// 🧪 [INÍCIO: TESTE - PROGRESSO DO LOTE]
describe('progressoDoLote (speed/T2)', () => {
  it('calcula a porcentagem processada', () => {
    expect(progressoDoLote({ total: 10, processed: 7 })).toBe(70);
    expect(progressoDoLote({ total: 4, processed: 4 })).toBe(100);
  });

  it('sem total (na fila) fica em 0', () => {
    expect(progressoDoLote({ total: 0, processed: 0 })).toBe(0);
    expect(progressoDoLote({})).toBe(0);
  });

  it('nunca passa de 100', () => {
    expect(progressoDoLote({ total: 3, processed: 10 })).toBe(100);
  });
});
// 🧪 [FIM: TESTE - PROGRESSO DO LOTE]
// ⚙️ [FIM: LIB - IMPORTSTATUS]
