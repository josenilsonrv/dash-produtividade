// ⚙️ [INÍCIO: LIB - DIVERGENCE]
import { describe, expect, it } from 'vitest';
import { divergenceInfo } from './divergence.ts';
import type { Account } from '../types/index.ts';

const conta = (campos: Partial<Account>): Account =>
  ({
    id: 'a1',
    name: 'Conta',
    institution: 'Nubank',
    type: 'checking',
    balance: 0,
    color: '#000',
    icon: 'wallet',
    currency: 'BRL',
    ...campos,
  }) as Account;

describe('divergência de saldo (§51)', () => {
  it('não mostra nada em conta cujo saldo é do próprio app', () => {
    // `app` fecha por construção: conferir seria comparar o app com ele mesmo.
    expect(divergenceInfo(conta({ balanceSource: 'app' }))).toBeNull();
    expect(divergenceInfo(conta({}))).toBeNull();
  });

  it('conta do banco sem conferência aparece como não conferida', () => {
    const info = divergenceInfo(conta({ balanceSource: 'institution' }));
    expect(info?.tone).toBe('unknown');
    expect(info?.text).toBe('não conferido');
  });

  it('diferença dentro da tolerância é "confere"', () => {
    const info = divergenceInfo(
      conta({ balanceSource: 'institution', balanceDivergence: 0, balanceCheckedAt: '2026-09-05' }),
    );
    expect(info?.tone).toBe('ok');
    expect(info?.text).toBe('confere');
    expect(info?.title).toContain('2026-09-05');
  });

  it('centavo de arredondamento não vira alarme', () => {
    expect(divergenceInfo(conta({ balanceSource: 'institution', balanceDivergence: 0.01 }))?.tone).toBe('ok');
    expect(divergenceInfo(conta({ balanceSource: 'institution', balanceDivergence: -0.01 }))?.tone).toBe('ok');
  });

  it('diferença real mostra o valor e explica o que pode ser', () => {
    const info = divergenceInfo(
      conta({ balanceSource: 'institution', balanceDivergence: -50 }),
    );
    expect(info?.tone).toBe('warn');
    expect(info?.text).toContain('diferença de');
    expect(info?.text).toContain('50');
    expect(info?.title).toContain('a menos');
    expect(info?.title).toContain('importado duas vezes');
  });

  it('diferença positiva diz que o banco tem a mais', () => {
    const info = divergenceInfo(conta({ balanceSource: 'institution', balanceDivergence: 250 }));
    expect(info?.title).toContain('a mais');
  });
});
// ⚙️ [FIM: LIB - DIVERGENCE]
