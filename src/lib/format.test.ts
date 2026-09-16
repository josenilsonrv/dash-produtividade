import { describe, expect, it } from 'vitest';
import { formatTime } from './format.ts';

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
