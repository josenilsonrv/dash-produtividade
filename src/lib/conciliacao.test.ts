// ⚙️ [INÍCIO: LIB - CONCILIACAO]
import { describe, expect, it } from 'vitest';
import { contaSugerida, estaConcluido, ORDEM_DA_CASCATA, TITULO_DA_ETAPA } from './conciliacao.ts';
import type { Account } from '../types/index.ts';

const conta = (parcial: Partial<Account>): Account => ({
  id: 'x',
  name: 'Conta',
  institution: '',
  type: 'checking',
  balance: 0,
  color: '#000',
  icon: 'wallet',
  currency: 'BRL',
  ...parcial,
});

describe('conciliacao — conta sugerida (§44)', () => {
  it('prefere a conta do próprio lançamento quando ela existe', () => {
    const contas = [conta({ id: 'a' }), conta({ id: 'b' })];
    expect(contaSugerida({ accountId: 'b' }, contas)).toBe('b');
  });

  it('sem conta válida, cai na primeira CONTA CORRENTE (§59)', () => {
    const contas = [conta({ id: 'poup', type: 'savings' }), conta({ id: 'corr', type: 'checking' })];
    expect(contaSugerida({ accountId: 'inexistente' }, contas)).toBe('corr');
  });

  it('sem corrente, usa a primeira conta do workspace', () => {
    const contas = [conta({ id: 'poup', type: 'savings' })];
    expect(contaSugerida({ accountId: '' }, contas)).toBe('poup');
  });

  it('sem contas, devolve vazio (o formulário não quebra)', () => {
    expect(contaSugerida({ accountId: '' }, [])).toBe('');
  });
});

describe('conciliacao — estado e rótulos (§44)', () => {
  it('a cascata tem triagem primeiro e concluído por último', () => {
    expect(ORDEM_DA_CASCATA[0]).toBe('triagem');
    expect(ORDEM_DA_CASCATA.at(-1)).toBe('concluido');
  });

  it('todos os rótulos existem para as etapas', () => {
    for (const etapa of ORDEM_DA_CASCATA) {
      expect(TITULO_DA_ETAPA[etapa]).toBeTruthy();
    }
  });

  it('está concluído pela etapa OU pelo espelho `reconciled`', () => {
    expect(estaConcluido({ etapa: 'concluido' })).toBe(true);
    expect(estaConcluido({ reconciled: true })).toBe(true);
    expect(estaConcluido({ etapa: 'categoria', reconciled: false })).toBe(false);
  });
});
// ⚙️ [FIM: LIB - CONCILIACAO]