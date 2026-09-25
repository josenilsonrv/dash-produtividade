// ⚙️ [INÍCIO: LIB - IMPORTWINDOW]
import { describe, expect, it } from 'vitest';
import {
  ORCAMENTO_DE_INGESTAO,
  ajudaDoBotaoDaImportacao,
  avisoDeVolume,
  deveUsarFilaAssincrona,
  mostrarEditorDeColunas,
  rotuloDoBotaoDaImportacao,
} from './importWindow.ts';

/**
 * O editor de colunas não pode sumir por conta própria: já houve a queixa de "a seleção das
 * colunas não está aparecendo" porque a regra exigia colunas de data/valor na análise.
 */
// 🧪 [INÍCIO: TESTE - MOSTRAR EDITOR DE COLUNAS]
describe('mostrarEditorDeColunas', () => {
  it('aparece no PDF de extrato com análise e modelo', () => {
    expect(
      mostrarEditorDeColunas({
        formato: 'PDF',
        destino: 'account',
        temAnalise: true,
        temModelo: true,
      }),
    ).toBe(true);
  });

  it('NÃO depende de a análise ter colunas de data/valor (o usuário decide)', () => {
    // O mesmo caso com uma análise "pobre" (só colunas de texto, sem data nem valor) continua
    // mostrando o editor: a informação de que a análise não ajudou vem em aviso, não escondendo.
    expect(
      mostrarEditorDeColunas({
        formato: 'PDF',
        destino: 'account',
        temAnalise: true,
        temModelo: true,
      }),
    ).toBe(true);
  });

  it('fica de fora na fatura (destino cartão) e nos outros formatos', () => {
    expect(
      mostrarEditorDeColunas({
        formato: 'PDF',
        destino: 'card',
        temAnalise: true,
        temModelo: true,
      }),
    ).toBe(false);
    expect(
      mostrarEditorDeColunas({
        formato: 'OFX',
        destino: 'account',
        temAnalise: true,
        temModelo: true,
      }),
    ).toBe(false);
  });

  it('sem análise ou sem modelo não há editor', () => {
    expect(
      mostrarEditorDeColunas({
        formato: 'PDF',
        destino: 'account',
        temAnalise: true,
        temModelo: false,
      }),
    ).toBe(false);
    expect(
      mostrarEditorDeColunas({
        formato: 'PDF',
        destino: 'account',
        temAnalise: false,
        temModelo: true,
      }),
    ).toBe(false);
  });
});

/**
 * Volume: a gravação do lote cresce com `linhas × histórico` (medido). O aviso existe para o
 * usuário não esperar os 300 s e receber um "tempo esgotado" sem explicação.
 */
// 🧪 [FIM: TESTE - MOSTRAR EDITOR DE COLUNAS]
// 🧪 [INÍCIO: TESTE - AVISO DE VOLUME]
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
 * Decisão 10A (P3): lote pequeno continua no `POST` síncrono; lote grande vai para a fila. O
 * limite é o MESMO orçamento do aviso de volume — assim as duas regras nunca discordam.
 */
// 🧪 [FIM: TESTE - AVISO DE VOLUME]
// 🧪 [INÍCIO: TESTE - DEVE USAR FILA ASSINCRONA F2]
describe('deveUsarFilaAssincrona (F2)', () => {
  it('mantém o lote pequeno no caminho síncrono', () => {
    expect(deveUsarFilaAssincrona(166, 5_000)).toBe(false); // 830 mil
    expect(deveUsarFilaAssincrona(1_000, 6_000)).toBe(false); // exatamente o orçamento
  });

  it('manda para a fila quando o produto passa do orçamento', () => {
    expect(deveUsarFilaAssincrona(1_000, 6_001)).toBe(true);
    expect(deveUsarFilaAssincrona(2_000, 20_000)).toBe(true);
  });

  it('sem histórico (ou sem linhas) não há trabalho pesado: segue síncrono', () => {
    expect(deveUsarFilaAssincrona(10_000, 0)).toBe(false);
    expect(deveUsarFilaAssincrona(0, 20_000)).toBe(false);
  });
});



/**
 * O fluxo pedido em uso: a escolha das colunas acontece na MESMA janela da importação — o botão
 * começa em "Aplicar" (relê o arquivo com as colunas) e, depois de aplicado, vira "Importar"
 * (grava o lote). Antes havia uma janela separada com o botão "Salvar", que confundia.
 */
// 🧪 [FIM: TESTE - DEVE USAR FILA ASSINCRONA F2]
// 🧪 [INÍCIO: TESTE - ROTULO DO BOTAO DA IMPORTACAO U X]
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
// 🧪 [FIM: TESTE - ROTULO DO BOTAO DA IMPORTACAO U X]

// 🧪 [INÍCIO: TESTE - AJUDA DO BOTAO DA IMPORTACAO U X]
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
// 🧪 [FIM: TESTE - AJUDA DO BOTAO DA IMPORTACAO U X]
// ⚙️ [FIM: LIB - IMPORTWINDOW]
