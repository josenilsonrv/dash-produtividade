// 🧪 [INÍCIO: TESTE - TRANSACTIONACCOUNT]
import { describe, expect, it } from 'vitest';
import { pertenceAConta } from './transactionAccount.ts';

/** Lançamento mínimo: só as pontas que o filtro usa. */
const t = (accountId: string, toAccountId?: string) => ({ accountId, toAccountId });

describe('pertenceAConta', () => {
  it('sem conta escolhida, tudo pertence (o filtro não corta nada)', () => {
    expect(pertenceAConta(t('a1'), '')).toBe(true);
    expect(pertenceAConta(t('a1', 'a2'), '')).toBe(true);
  });

  it('a conta de ORIGEM pertence', () => {
    expect(pertenceAConta(t('a1'), 'a1')).toBe(true);
  });

  it('a conta de DESTINO de uma transferência também pertence (§47)', () => {
    // É o caso do cofrinho/Patrimônio: a conta SÓ recebe — sem isto a lista viria vazia.
    expect(pertenceAConta(t('a1', 'a2'), 'a2')).toBe(true);
    expect(pertenceAConta(t('', 'a2'), 'a2')).toBe(true);
  });

  it('conta que não é nenhuma das pontas NÃO pertence', () => {
    expect(pertenceAConta(t('a1', 'a2'), 'a3')).toBe(false);
  });
});
// 🧪 [FIM: TESTE - TRANSACTIONACCOUNT]
