// ⚙️ [INÍCIO: LIB - SYNCMESSAGES]
import { describe, expect, it } from 'vitest';
import { describeSyncError } from './syncMessages.ts';

describe('describeSyncError', () => {
  it('sem resposta do servidor, "sem conexão" é a verdade', () => {
    const info = describeSyncError(null, '/transactions', 'Failed to fetch');

    expect(info.rede).toBe(true);
    expect(info.titulo).toContain('Sem conexão');
  });

  it('erro do servidor NÃO é apresentado como falta de conexão', () => {
    const info = describeSyncError(500, '/accounts', 'Erro interno no servidor.');

    expect(info.rede).toBe(false);
    expect(info.titulo).toContain('500');
    expect(info.detalhe).toContain('Não é falta de conexão');
    expect(info.detalhe).toContain('Erro interno no servidor.');
    expect(info.detalhe).toContain('/accounts');
  });

  it('cada status conhecido aponta o caminho certo', () => {
    expect(describeSyncError(401, null, '').titulo).toContain('sessão');
    expect(describeSyncError(403, null, '').titulo).toContain('negado');
    expect(describeSyncError(404, '/x', '').detalhe).toContain('404');
  });

  it('status inesperado (422) também não vira "sem conexão"', () => {
    const info = describeSyncError(422, '/x', 'Valor inválido.');

    expect(info.rede).toBe(false);
    expect(info.titulo).toContain('422');
    expect(info.detalhe).toContain('Valor inválido.');
  });
});
// ⚙️ [FIM: LIB - SYNCMESSAGES]
