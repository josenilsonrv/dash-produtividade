// 🧪 [INÍCIO: TESTE - CONCILIACAO SINAL]
import { describe, expect, it } from 'vitest';

/**
 * ETAPA 1: o sinal do extrato precisa chegar à tela.
 *
 * A Conciliação não pode usar `formatCurrency(t.amount)` cru: despesas/saídas aparecem como
 * `- R$ 2,00` (menos à ESQUERDA) e receitas/entradas como `+ R$ 2,00`.
 */
const PAGINAS = import.meta.glob('../pages/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const LIB = import.meta.glob('../lib/conciliacao.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const pagina = PAGINAS['../pages/ReconciliationPage.tsx'] ?? '';
const lib = Object.values(LIB)[0] ?? '';

describe('Conciliação — sinal espelhando o extrato', () => {
  it('todos os valores passam pelo helper assinado (nada de amount cru)', () => {
    expect(pagina).toContain('textoDoValor(t, formatCurrency)');
    expect(pagina).toContain('classeDoValor(t)');
    expect(pagina).not.toContain('formatCurrency(t.amount)');
  });

  it('o helper aplica o menos à ESQUERDA (formata o valor negativo)', () => {
    expect(lib).toContain('formatar(-valor)');
    expect(lib).toContain('direcaoDaTransferencia');
  });

  it('despesa marcada como transferência pede o DESTINO; receita pede a ORIGEM', () => {
    expect(pagina).toContain('SEM_ORIGEM');
    expect(pagina).toContain('Falta a conta de origem');
    expect(pagina).toContain('Falta a conta de destino');
    // O sinal é da conta CONHECIDA: a etiqueta diz de onde saiu / para onde entrou.
    expect(pagina).toContain('saída de');
    expect(pagina).toContain('entrada em');
    expect(pagina).toContain('conta removida');
    expect(pagina).toContain('O sinal é da conta conhecida');
    expect(lib).toContain("if (!item.toAccountId) return 'saida'");
    expect(lib).toContain("if (!item.accountId) return 'entrada'");
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO SINAL]