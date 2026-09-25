// ⚙️ [INÍCIO: LIB - MONEY]
import { describe, expect, it } from 'vitest';
import { formatarMoeda, mascararCentavos, soDigitos, valorDaMoeda } from './money.ts';

describe('Máscara de dinheiro (pt-BR)', () => {
  it('mascara os dígitos digitados como centavos', () => {
    expect(mascararCentavos('1')).toBe('0,01');
    expect(mascararCentavos('100')).toBe('1,00');
    expect(mascararCentavos('1000')).toBe('10,00');
    expect(mascararCentavos('123456')).toBe('1234,56');
  });

  it('vazio vira o padrão do app (0,00)', () => {
    expect(mascararCentavos('')).toBe('0,00');
    expect(mascararCentavos('0')).toBe('0,00');
    expect(formatarMoeda('')).toBe('0,00');
    expect(formatarMoeda(null as unknown as string)).toBe('0,00');
  });

  it('preserva o sinal negativo (só quando há valor)', () => {
    expect(mascararCentavos('-1000')).toBe('-10,00');
    expect(mascararCentavos('-0')).toBe('0,00');
  });

  it('normaliza números vindos de um lançamento existente', () => {
    expect(formatarMoeda(10)).toBe('10,00');
    expect(formatarMoeda(50.5)).toBe('50,50');
    expect(formatarMoeda(-50.5)).toBe('-50,50');
    expect(formatarMoeda('10')).toBe('10,00');
    expect(formatarMoeda('50.5')).toBe('50,50');
    expect(formatarMoeda('-50.5')).toBe('-50,50');
    expect(formatarMoeda(0)).toBe('0,00');
  });

  it('não re-mascara um valor que já está mascarado (ida e volta)', () => {
    expect(formatarMoeda('10,00')).toBe('10,00');
    expect(formatarMoeda('1234,56')).toBe('1234,56');
    expect(formatarMoeda('0,01')).toBe('0,01');
  });

  it('lê o valor de volta em reais', () => {
    expect(valorDaMoeda('10,00')).toBe(10);
    expect(valorDaMoeda('1234,56')).toBe(1234.56);
    expect(valorDaMoeda('1.234,56')).toBe(1234.56);
    expect(valorDaMoeda('1234.56')).toBe(1234.56);
    expect(valorDaMoeda('-50,00')).toBe(-50);
    expect(valorDaMoeda('0,00')).toBe(0);
    expect(valorDaMoeda('')).toBe(0);
    expect(valorDaMoeda('abc')).toBe(0);
  });

  it('soDigitos ignora o que não é número', () => {
    expect(soDigitos('R$ 1.234,56')).toBe('123456');
    expect(soDigitos('')).toBe('');
  });
});
// ⚙️ [FIM: LIB - MONEY]
