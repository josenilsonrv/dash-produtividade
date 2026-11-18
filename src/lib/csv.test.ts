// 🧪 [INÍCIO: TESTE - CSV]
import { describe, expect, it } from 'vitest';
import { parseAmount } from './csv.ts';

/**
 * O SINAL do extrato precisa chegar inteiro ao lote: `-2,00` é SAÍDA (despesa), não `+2,00`.
 * O app guarda `amount` positivo + `type`, mas a leitura tem de devolver o sinal para o
 * `ImportFileModal` decidir o tipo — e a tela exibe o menos à ESQUERDA, como no extrato.
 */
describe('parseAmount — sinal do extrato', () => {
  it('mantém o menos antes do número', () => {
    expect(parseAmount('-2,00')).toBe(-2);
    expect(parseAmount('-R$ 2,00')).toBe(-2);
    expect(parseAmount('R$ -2,00')).toBe(-2);
    expect(parseAmount('-1.234,56')).toBe(-1234.56);
  });

  it('aceita o formato contábil e o menos no fim (tolerância de bancos)', () => {
    expect(parseAmount('(2,00)')).toBe(-2);
    expect(parseAmount('2,00-')).toBe(-2);
  });

  it('interpreta o marcador D/C (D = saída; C = entrada)', () => {
    expect(parseAmount('2,00 D')).toBe(-2);
    expect(parseAmount('2,00 C')).toBe(2);
  });

  it('continua lendo os formatos brasileiro e decimal', () => {
    expect(parseAmount('R$ 1.234,56')).toBe(1234.56);
    expect(parseAmount('1,234.56')).toBe(1234.56);
    expect(parseAmount('1234.56')).toBe(1234.56);
    expect(parseAmount('0')).toBe(0);
    expect(parseAmount('')).toBe(0);
  });
});
// 🧪 [FIM: TESTE - CSV]