// ⚙️ [INÍCIO: LIB - IMPORTMESSAGES]
import { describe, expect, it } from 'vitest';
import { ApiError } from '../services/api.ts';
import {
  MENSAGEM_DE_REDE_DA_IMPORTACAO,
  MENSAGEM_PADRAO_DA_IMPORTACAO,
  detalheDaFalhaDeImportacao,
  mensagemDaFalhaDeImportacao,
  pareceFalhaDeRede,
} from './importMessages.ts';

/**
 * O que este teste protege (foi queixa de uso): ao importar o lote, a tela mostrava SEMPRE
 * "Não foi possível importar o lote. Nada foi gravado." e a mensagem real do servidor ficava só
 * no console. Sem o motivo, não havia como corrigir a importação.
 */
// 🧪 [INÍCIO: TESTE - MENSAGEM DA FALHA DE IMPORTACAO T1]
describe('mensagemDaFalhaDeImportacao (§T1)', () => {
  it('usa a mensagem do SERVIDOR quando ela existe (422 de destino)', () => {
    const erro = new ApiError(422, 'Informe a conta (`accountId` do item) ou o cartao (`cardId`).');

    expect(mensagemDaFalhaDeImportacao(erro)).toBe(
      'Informe a conta (`accountId` do item) ou o cartao (`cardId`).',
    );
  });

  it('mantém o texto padrão quando o erro não traz mensagem', () => {
    expect(mensagemDaFalhaDeImportacao(new Error(''))).toBe(MENSAGEM_PADRAO_DA_IMPORTACAO);
    expect(mensagemDaFalhaDeImportacao(undefined)).toBe(MENSAGEM_PADRAO_DA_IMPORTACAO);
    expect(mensagemDaFalhaDeImportacao({})).toBe(MENSAGEM_PADRAO_DA_IMPORTACAO);
  });

  it('aceita um texto de reserva específico da operação', () => {
    expect(mensagemDaFalhaDeImportacao(null, 'Não foi possível descartar a linha.')).toBe(
      'Não foi possível descartar a linha.',
    );
  });

  it('usa o texto quando o erro é uma string (timeout do fetch)', () => {
    expect(mensagemDaFalhaDeImportacao('Tempo esgotado: o servidor não respondeu em 60 s.')).toBe(
      'Tempo esgotado: o servidor não respondeu em 60 s.',
    );
  });
});
// 🧪 [FIM: TESTE - MENSAGEM DA FALHA DE IMPORTACAO T1]

// 🧪 [INÍCIO: TESTE - DETALHE DA FALHA DE IMPORTACAO T1]
describe('detalheDaFalhaDeImportacao (§T1)', () => {
  it('acrescenta o status HTTP — o primeiro dado que se procura no console', () => {
    expect(detalheDaFalhaDeImportacao(new ApiError(422, 'Estrutura invalida.'))).toBe(
      'HTTP 422: Estrutura invalida.',
    );
  });

  it('sem status, devolve só a mensagem', () => {
    expect(detalheDaFalhaDeImportacao(new Error('Falha de rede'))).toBe('Falha de rede');
  });
});
// 🧪 [FIM: TESTE - DETALHE DA FALHA DE IMPORTACAO T1]

// 🧪 [INÍCIO: TESTE - FALHA DE REDE NA IMPORTACAO T1]
describe('mensagemDaFalhaDeImportacao — falha de rede (§T1)', () => {
  it('"Failed to fetch" vira mensagem em português (nunca o texto cru do navegador)', () => {
    const erro = new TypeError('Failed to fetch');

    expect(pareceFalhaDeRede(erro)).toBe(true);
    expect(mensagemDaFalhaDeImportacao(erro)).toBe(MENSAGEM_DE_REDE_DA_IMPORTACAO);
  });

  it('erro COM status HTTP NÃO é tratado como falha de rede', () => {
    const erro = new ApiError(500, 'Erro interno no servidor.');

    expect(pareceFalhaDeRede(erro)).toBe(false);
    expect(mensagemDaFalhaDeImportacao(erro)).toBe('Erro interno no servidor.');
  });
});
// 🧪 [FIM: TESTE - FALHA DE REDE NA IMPORTACAO T1]
// ⚙️ [FIM: LIB - IMPORTMESSAGES]
