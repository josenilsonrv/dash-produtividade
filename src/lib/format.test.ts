// ⚙️ [INÍCIO: LIB - FORMAT]
import { describe, expect, it } from 'vitest';
import { formatPercent, formatTime, percentual } from './format.ts';

// 🧪 [INÍCIO: TESTE - HORA DO LAN AMENTO HIST RICO DE IMPORTA ES]
describe('Hora do lançamento (Histórico de Importações)', () => {
  it('mostra a hora no formato HH:MM', () => {
    // O instante chega com o fuso do provedor; a leitura é no fuso do navegador — por isso
    // validamos o FORMATO, não o número (que mudaria com o fuso da máquina de teste).
    const hora = formatTime('2026-07-20T14:32:07.000-03:00');
    expect(hora).toMatch(/^\d{2}:\d{2}$/);
  });

  it('sem hora não inventa nada (a tela mostra —)', () => {
    expect(formatTime()).toBe('');
    expect(formatTime('')).toBe('');
    expect(formatTime('sem-hora')).toBe('');
  });
});

/**
 * `percentual` é a barreira contra "NaN%" na tela: o caso real foi a carteira de investimentos
 * VAZIA (`totalReturn / totalInvested` com `totalInvested = 0`).
 */
// 🧪 [FIM: TESTE - HORA DO LAN AMENTO HIST RICO DE IMPORTA ES]
// 🧪 [INÍCIO: TESTE - PERCENTUAL SEGURO NADA DE NA N NA TELA]
describe('percentual seguro (nada de NaN na tela)', () => {
  it('divide normalmente quando há base', () => {
    expect(percentual(25, 100)).toBe(25);
    expect(percentual(-50, 100)).toBe(-50);
  });

  it('devolve 0 quando a base é zero ou inválida', () => {
    expect(percentual(0, 0)).toBe(0);
    expect(percentual(10, 0)).toBe(0);
    expect(percentual(Number.NaN, 100)).toBe(0);
    expect(percentual(10, Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('formatPercent nunca imprime NaN', () => {
    expect(formatPercent(Number.NaN)).toBe('0,0%');
    expect(formatPercent(6.25)).toBe('6,3%');
  });
});
// 🧪 [FIM: TESTE - PERCENTUAL SEGURO NADA DE NA N NA TELA]
// ⚙️ [FIM: LIB - FORMAT]
