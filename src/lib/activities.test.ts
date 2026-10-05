// 🧪 [INÍCIO: TESTE - ACTIVITIES]
import { describe, expect, it } from 'vitest';
import { progressoDaAtividade, textoDaAtividade } from './activities.ts';

/**
 * A régua do progresso e o texto que a FAIXA global usa para dizer o que está acontecendo
 * (`SyncBanner`). Antes só existia "Sincronizando…" — sem nome nem barra.
 */
// 🧪 [INÍCIO: TESTE - PROGRESSO DA ATIVIDADE]
describe('progressoDaAtividade', () => {
  it('calcula a porcentagem processada', () => {
    expect(progressoDaAtividade({ total: 10, processed: 7 })).toBe(70);
    expect(progressoDaAtividade({ total: 4, processed: 4 })).toBe(100);
  });

  it('sem total (indeterminada) fica em 0', () => {
    expect(progressoDaAtividade({ total: 0, processed: 3 })).toBe(0);
    expect(progressoDaAtividade({})).toBe(0);
  });

  it('nunca passa de 100', () => {
    expect(progressoDaAtividade({ total: 3, processed: 10 })).toBe(100);
  });
});
// 🧪 [FIM: TESTE - PROGRESSO DA ATIVIDADE]

// 🧪 [INÍCIO: TESTE - TEXTO DA ATIVIDADE]
describe('textoDaAtividade', () => {
  it('usa só o rótulo quando não há etapa', () => {
    expect(textoDaAtividade({ id: 'x', label: 'Excluindo 3 lançamentos' })).toBe(
      'Excluindo 3 lançamentos',
    );
  });

  it('anexa a etapa quando existe', () => {
    expect(
      textoDaAtividade({ id: 'x', label: 'Desfazendo importação', stage: 'removendo' }),
    ).toBe('Desfazendo importação — removendo');
  });
});
// 🧪 [FIM: TESTE - TEXTO DA ATIVIDADE]
// 🧪 [FIM: TESTE - ACTIVITIES]
