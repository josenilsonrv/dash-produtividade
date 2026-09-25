// ⚙️ [INÍCIO: LIB - FATURAPERIODO]
import { describe, expect, it } from 'vitest';
import { anoDaReferencia } from './faturaPeriodo.ts';

describe('Ano de referência da fatura', () => {
  it('usa o ano do mês/ano escolhido (`YYYY-MM`)', () => {
    expect(anoDaReferencia('2025-12')).toBe(2025);
    expect(anoDaReferencia('2024-01')).toBe(2024);
    expect(anoDaReferencia('1999-07')).toBe(1999);
  });

  it('cai no ano de hoje quando o mês/ano está vazio ou inválido', () => {
    expect(anoDaReferencia('', '2030-05-10')).toBe(2030);
    expect(anoDaReferencia('abc', '2030-05-10')).toBe(2030);
    expect(anoDaReferencia('2025', '2030-05-10')).toBe(2030);
    // Mês fora de 1..12 é inválido mesmo com o formato correto.
    expect(anoDaReferencia('2025-13', '2030-05-10')).toBe(2030);
    expect(anoDaReferencia('2025-00', '2030-05-10')).toBe(2030);
  });

  it('sem `hoje` injetado, usa o relógio do sistema', () => {
    // Um ano do passado NUNCA cai no relógio — prova que o parâmetro do mês manda.
    expect(anoDaReferencia('2023-07')).toBe(2023);
  });
});
// ⚙️ [FIM: LIB - FATURAPERIODO]
