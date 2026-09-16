import { describe, expect, it } from 'vitest';
import {
  ORCAMENTO_DE_INGESTAO,
  ajudaDoBotaoDaImportacao,
  avisoDeVolume,
  rotuloDoBotaoDaImportacao,
} from './importWindow.ts';

/**
 * Volume: a gravação do lote cresce com `linhas × histórico` (medido). O aviso existe para o
 * usuário não esperar os 300 s e receber um "tempo esgotado" sem explicação.
 */
describe('avisoDeVolume', () => {
  it('não avisa dentro do orçamento', () => {
    expect(avisoDeVolume(166, 5_000)).toBeNull();
    expect(avisoDeVolume(0, 5_000)).toBeNull();
  });

  it('avisa quando o produto passa do orçamento medido', () => {
    const aviso = avisoDeVolume(2_000, 20_000);

    expect(aviso).toContain('2.000 linha(s)');
    expect(aviso).toContain('20.000 lançamento(s)');
    expect(aviso).toContain('importe em partes');
  });

  it('o orçamento é o MENOR valor medido para os 300 s de gravação (conservador)', () => {
    expect(ORCAMENTO_DE_INGESTAO).toBe(6_000_000);
    expect(avisoDeVolume(1_000, 6_000)).toBeNull();
    expect(avisoDeVolume(1_000, 6_001)).not.toBeNull();
  });
});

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
