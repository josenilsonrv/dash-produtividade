// 🧪 [INÍCIO: TESTE - CONCILIACAO SINAL]
import { describe, expect, it } from 'vitest';

/**
 * O sinal do extrato precisa chegar à tela.
 *
 * A Conciliação não pode usar `formatCurrency(item.amount)` cru: despesas/saídas aparecem como
 * `- R$ 2,00` (menos à ESQUERDA) e receitas/entradas como `+ R$ 2,00`. A conta conhecida do
 * lançamento é o que dá a direção; quando ela some, a linha diz “conta removida”.
 */
const ARQUIVOS = import.meta.glob('../{pages,lib}/*.ts*', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const pagina = ARQUIVOS['../pages/ReconciliationPage.tsx'] ?? '';
const lib = ARQUIVOS['../lib/conciliacao.ts'] ?? '';

describe('Conciliação — sinal espelhando o extrato', () => {
  it('todos os valores passam pelo helper assinado (nada de amount cru)', () => {
    expect(pagina).toContain('textoDoValor(item, formatCurrency)');
    expect(pagina).toContain('classeDoValor(item)');
    expect(pagina).not.toContain('formatCurrency(item.amount)');
  });

  it('o helper aplica o menos à ESQUERDA (formata o valor negativo)', () => {
    expect(lib).toContain('formatar(-valor)');
    expect(lib).toContain('direcaoDaTransferencia');
  });

  it('o chip da linha diz o que falta; a conta removida não vira nome vazio', () => {
    expect(pagina).toContain('rotuloDaEtapaDoItem');
    expect(pagina).toContain('conta removida');
    expect(lib).toContain('Falta a conta');
    expect(lib).toContain('Falta a outra ponta');
    expect(lib).toContain('Falta a categoria');
    expect(lib).toContain("if (!item.toAccountId) return 'saida'");
    expect(lib).toContain("if (!item.accountId) return 'entrada'");
  });

  it('a direção continua vindo do sinal: saída de uma conta, entrada em outra', () => {
    expect(lib).toContain("if (direcao === 'saida') return formatar(-valor)");
    expect(lib).toContain("if (direcao === 'entrada') return `+ ${formatar(valor)}`");
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO SINAL]