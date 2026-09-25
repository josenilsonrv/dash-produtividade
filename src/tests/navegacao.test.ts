// 🧪 [INÍCIO: TESTE - NAVEGACAO]
import { describe, expect, it } from 'vitest';
import { assinarNavegacao, navegarPara, NAVEGACAO_EVENTO } from '../lib/navigation.ts';

/**
 * A ponte de navegação (tela -> shell) tem de ser SEGURA no SSR: no smoke e nas auditorias não
 * existe `window`, e a tela do Dashboard renderiza o botão "Ver todas" — se `navegarPara`
 * explodisse no servidor, a tela inteira iria embora.
 */
describe('navegação por evento', () => {
  it('no-op no SSR (sem window) e sem lançar', () => {
    expect(typeof window).toBe('undefined');
    expect(() => navegarPara('transactions')).not.toThrow();
  });

  it('assinarNavigation devolve um cancelador mesmo sem window', () => {
    const cancelar = assinarNavegacao(() => {});
    expect(typeof cancelar).toBe('function');
    expect(() => cancelar()).not.toThrow();
  });

  it('o nome do evento é estável (o shell e as telas combinam por ele)', () => {
    expect(NAVEGACAO_EVENTO).toBe('fincontrol:navegar');
  });
});
// 🧪 [FIM: TESTE - NAVEGACAO]
