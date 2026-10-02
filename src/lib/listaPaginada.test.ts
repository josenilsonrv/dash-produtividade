// 🧪 [INÍCIO: TESTE - LISTAPAGINADA]
import { describe, expect, it } from 'vitest';
import { estadoDaPaginacao } from './listaPaginada.ts';

/**
 * A tela de Transações travou em 20 porque o `total` caía para "o que já está na tela" quando a
 * contagem falhava — e a condição de "tem mais" ficava falsa, escondendo o resto do histórico.
 * Aqui a regra é provada nos dois lados: com contagem e SEM contagem.
 */
// 🧪 [INÍCIO: TESTE - LISTAPAGINADA - COM CONTAGEM]
describe('lista paginada — com contagem do servidor', () => {
  it('há mais quando a quantidade é menor que o total', () => {
    const estado = estadoDaPaginacao({ total: 137, quantidade: 20, limite: 20 });

    expect(estado.podeCarregarMais).toBe(true);
    expect(estado.texto).toBe('Mostrando 20 de 137 transações.');
    expect(estado.resumo).toBe('137 transações encontradas');
    expect(estado.aviso).toBeNull();
  });

  it('acabou quando a quantidade alcança o total', () => {
    const estado = estadoDaPaginacao({ total: 137, quantidade: 137, limite: 160 });

    expect(estado.podeCarregarMais).toBe(false);
    expect(estado.texto).toBe('Mostrando 137 de 137 transações.');
    expect(estado.aviso).toBeNull();
  });

  it('lista vazia nao pede mais lote', () => {
    expect(estadoDaPaginacao({ total: 0, quantidade: 0, limite: 20 }).podeCarregarMais).toBe(false);
  });
});
// 🧪 [FIM: TESTE - LISTAPAGINADA - COM CONTAGEM]

// 🧪 [INÍCIO: TESTE - LISTAPAGINADA - SEM CONTAGEM]
describe('lista paginada — contagem indisponível', () => {
  it('lote CHEIO mantem o carregamento (havia mais 20 no servidor)', () => {
    const estado = estadoDaPaginacao({
      total: null,
      quantidade: 20,
      limite: 20,
      erro: '404 em /transactions/count',
    });

    // O caso real: sem isto a rolagem parava e o histórico ficava inalcançável.
    expect(estado.podeCarregarMais).toBe(true);
    expect(estado.texto).toContain('Mostrando 20 transações');
    expect(estado.aviso).not.toBeNull();
    expect(estado.resumo).toContain('exibidas');
  });

  it('lote INCOMPLETO e a prova de fim (veio menos que o limite)', () => {
    const estado = estadoDaPaginacao({ total: null, quantidade: 7, limite: 20 });

    expect(estado.podeCarregarMais).toBe(false);
    expect(estado.texto).toBe('Mostrando 7 transações.');
  });

  it('enquanto a contagem carrega, nao se conclui que acabou', () => {
    const carregando = estadoDaPaginacao({ total: null, quantidade: 20, limite: 100, contando: true });
    expect(carregando.podeCarregarMais).toBe(true);
    expect(carregando.aviso).toBeNull(); // ainda não falhou — só não chegou
  });

  it('lista vazia sem contagem nao pede lote (o estado vazio tem voz propria)', () => {
    expect(
      estadoDaPaginacao({ total: null, quantidade: 0, limite: 20, erro: 'sem rede' }).podeCarregarMais,
    ).toBe(false);
  });
});
// 🧪 [FIM: TESTE - LISTAPAGINADA - SEM CONTAGEM]
// 🧪 [FIM: TESTE - LISTAPAGINADA]
