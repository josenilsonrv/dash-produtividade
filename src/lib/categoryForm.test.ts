// ⚙️ [INÍCIO: LIB - CATEGORYFORM]
import { describe, expect, it } from 'vitest';
import { tipoEscolhido } from './categoryForm.ts';

/**
 * Regressão do BUG de reclassificação: ao editar uma categoria (vinda de importação, por exemplo),
 * escolher **Transferência** (ou Receita/Despesa) precisa ser o que SALVA. Antes o tipo da tela
 * venceria a escolha e o usuário via o botão "não funcionar".
 */
describe('tipo da categoria salvo', () => {
  it('sem trava, a escolha do usuário vence (inclusive transferência)', () => {
    expect(tipoEscolhido('transfer')).toBe('transfer');
    expect(tipoEscolhido('income')).toBe('income');
    expect(tipoEscolhido('expense')).toBe('expense');
    expect(tipoEscolhido('both')).toBe('both');
  });

  it('com trava, o tipo da tela vence (é o caso do gerenciador por contexto)', () => {
    expect(tipoEscolhido('income', 'expense')).toBe('expense');
  });
});
// ⚙️ [FIM: LIB - CATEGORYFORM]
