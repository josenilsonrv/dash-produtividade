// ⚙️ [INÍCIO: LIB - IMPORTWINDOW]
import { describe, expect, it } from 'vitest';
import {
  ajudaDoBotaoDaImportacao,
  avisoDeVolume,
  deveUsarFilaAssincrona,
  estimarSegundosDaImportacao,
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
// 🧪 [INÍCIO: TESTE - ESTIMAR SEGUNDOS]
describe('estimarSegundosDaImportacao (Fase 4)', () => {
  it('sem linhas não há trabalho', () => {
    expect(estimarSegundosDaImportacao(0, 0)).toBe(0);
  });

  it('sem histórico, é ~linear nas linhas', () => {
    expect(estimarSegundosDaImportacao(1_000, 0)).toBeCloseTo(2.5, 1);
  });

  it('o histórico pesa por PÁGINA (a base é relida a cada fatia)', () => {
    // 1 página: 20 × 0,001 + 1.000 × 0,0025 = 2,52
    expect(estimarSegundosDaImportacao(1_000, 20)).toBeCloseTo(2.52, 2);
    // 2 páginas: a base é relida DUAS vezes → 0,04 + 5,0 = 5,04
    expect(estimarSegundosDaImportacao(2_000, 20)).toBeCloseTo(5.04, 2);
  });
});
// 🧪 [FIM: TESTE - ESTIMAR SEGUNDOS]
describe('avisoDeVolume', () => {
  it('não avisa quando a estimativa é curta', () => {
    expect(avisoDeVolume(166, 5_000)).toBeNull();
    expect(avisoDeVolume(0, 5_000)).toBeNull();
  });

  it('avisa quando a estimativa passa do limite de aviso (sem bloquear)', () => {
    const aviso = avisoDeVolume(2_000, 20_000); // ~45 s

    expect(aviso).toContain('2.000 linha(s)');
    expect(aviso).toContain('20.000 lançamento(s)');
    expect(aviso).toContain('45 s');
    expect(aviso).toContain('importe em partes');
  });
});
/**
 * Decisão 10A (P3) + Fase 4: lote pequeno continua no `POST` síncrono; lote grande vai para a
 * fila. A fila começa no TETO síncrono (60 s) — acima do aviso (15 s), então os dois nunca
 * discordam.
 */
// 🧪 [FIM: TESTE - AVISO DE VOLUME]
// 🧪 [INÍCIO: TESTE - DEVE USAR FILA ASSINCRONA F2]
describe('deveUsarFilaAssincrona (F2)', () => {
  it('mantém no caminho síncrono o que cabe no teto', () => {
    expect(deveUsarFilaAssincrona(166, 5_000)).toBe(false); // ~5 s
    expect(deveUsarFilaAssincrona(2_000, 20_000)).toBe(false); // ~45 s (avisa, mas segue síncrono)
    expect(deveUsarFilaAssincrona(10_000, 0)).toBe(false); // sem histórico: ~25 s
  });

  it('manda para a fila quando passa do teto síncrono', () => {
    expect(deveUsarFilaAssincrona(10_000, 20_000)).toBe(true); // ~225 s
  });

  it('sem linhas não há trabalho: segue síncrono', () => {
    expect(deveUsarFilaAssincrona(0, 20_000)).toBe(false);
  });
});
// 🧪 [FIM: TESTE - DEVE USAR FILA ASSINCRONA F2]
// 🧪 [FIM: TESTE - IMPORTWINDOW]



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
