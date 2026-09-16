import { describe, expect, it } from 'vitest';
import { ajudaDoBotaoDaImportacao, rotuloDoBotaoDaImportacao } from './importWindow.ts';

/**
 * O fluxo pedido em uso: a escolha das colunas acontece na MESMA janela da importação — o botão
 * começa em "Aplicar" (relê o arquivo com as colunas) e, depois de aplicado, vira "Importar"
 * (grava o lote). Antes havia uma janela separada com o botão "Salvar", que confundia.
 */
describe('rotuloDoBotaoDaImportacao (§UX)', () => {
  it('começa em "Aplicar" quando a estrutura ainda não foi aplicada', () => {
    expect(
      rotuloDoBotaoDaImportacao({
        aguardandoAplicar: true,
        lendo: false,
        enviando: false,
        quantidade: 166,
      }),
    ).toBe(' Aplicar');
  });

  it('vira "Importar" (com a contagem) depois de aplicar', () => {
    expect(
      rotuloDoBotaoDaImportacao({
        aguardandoAplicar: false,
        lendo: false,
        enviando: false,
        quantidade: 166,
      }),
    ).toBe(' Importar 166 transações');
  });

  it('mostra o progresso certo em cada etapa', () => {
    expect(
      rotuloDoBotaoDaImportacao({
        aguardandoAplicar: true,
        lendo: true,
        enviando: false,
        quantidade: 0,
      }),
    ).toBe(' Aplicando…');
    expect(
      rotuloDoBotaoDaImportacao({
        aguardandoAplicar: false,
        lendo: false,
        enviando: true,
        quantidade: 166,
      }),
    ).toBe(' Importando…');
  });
});

describe('ajudaDoBotaoDaImportacao (§UX)', () => {
  it('explica o passo quando falta aplicar', () => {
    expect(ajudaDoBotaoDaImportacao({ aguardandoAplicar: true, pendencia: null })).toBe(
      'Confira as colunas e clique em Aplicar para reler o arquivo.',
    );
  });

  it('prioriza a pendência do modelo (o que impede o Aplicar)', () => {
    expect(
      ajudaDoBotaoDaImportacao({ aguardandoAplicar: true, pendencia: 'Marque a coluna da DATA.' }),
    ).toBe('Marque a coluna da DATA.');
  });

  it('não mostra nada depois de aplicar', () => {
    expect(ajudaDoBotaoDaImportacao({ aguardandoAplicar: false, pendencia: null })).toBeNull();
  });
});
