// 🧪 [INÍCIO: TESTE - TRANSACTIONFORMMODAL]
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '../../context/AuthContext.tsx';
import { AppProvider } from '../../context/AppContext.tsx';
import { TransactionFormModal } from './TransactionFormModal.tsx';
import type { Transaction } from '../../types/index.ts';

/**
 * §45/§47: a opção de persistência aparece TAMBÉM na transferência e, nela, o que se ensina é o
 * par: as próximas importações com o mesmo nome entram como transferência para a conta de destino.
 * (Antes o bloco era oculto quando o tipo era Transferência.)
 */
const base = {
  amount: 100,
  date: '2026-09-01',
  status: 'paid' as const,
  tags: [],
  isFixed: false,
  source: 'openfinance' as const,
};

const transferencia: Transaction = {
  ...base,
  id: 't-transfer',
  type: 'transfer',
  description: 'Pix recebido',
  categoryId: 'cat-transfer',
  accountId: 'a-origem',
  toAccountId: 'a-destino',
};

const despesa: Transaction = {
  ...base,
  id: 't-expense',
  type: 'expense',
  description: 'Supermercado',
  categoryId: 'cat-mercado',
  accountId: 'a-origem',
};

function render(editing: Transaction): string {
  return renderToString(
    <AuthProvider>
      <AppProvider>
        <TransactionFormModal isOpen onClose={() => undefined} editing={editing} />
      </AppProvider>
    </AuthProvider>,
  );
}

describe('TransactionFormModal — persistência na transferência (§47)', () => {
  it('mostra a REGRA permanente na transferência, citando o destino ensinado', () => {
    const html = render(transferencia);

    expect(html).toContain('Regra permanente');
    expect(html).toContain('entram como');
    expect(html).toContain('para esta conta de destino');
    // A categorização é do outro ramo: numa transferência não se categoriza.
    expect(html).not.toContain('Categorização permanente');
  });

  it('nos demais tipos continua a categorização permanente', () => {
    const html = render(despesa);

    expect(html).toContain('Categorização permanente');
    expect(html).not.toContain('Regra permanente');
  });
});
// 🧪 [FIM: TESTE - TRANSACTIONFORMMODAL]
