// 🧪 [INÍCIO: TESTE - TRANSACTIONFIELDS]
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '../../context/AuthContext.tsx';
import { AppProvider } from '../../context/AppContext.tsx';
import { emptyTransactionForm } from '../../lib/transactionForm.ts';
import { TransactionFields } from './TransactionFields.tsx';

/**
 * REGRESSÃO (§50/§47): numa transferência IMPORTADA a conta de ORIGEM é fato do extrato (travada),
 * mas a conta de DESTINO é organização do usuário — precisa continuar EDITÁVEL para completar o par
 * (origem → destino) e manter a transferência rastreada. Antes a modal desabilitava o destino junto
 * com os fatos, o que impedia justamente isso.
 */
function render(lockFacts: boolean): string {
  return renderToString(
    <AuthProvider>
      <AppProvider>
        <TransactionFields
          form={emptyTransactionForm({ type: 'transfer' })}
          errors={{}}
          onChange={() => undefined}
          lockFacts={lockFacts}
        />
      </AppProvider>
    </AuthProvider>,
  );
}

/** Atributos do `<select>` que vem logo depois do rótulo informado. */
function atributosDoSelect(html: string, rotulo: string): string {
  const casamento = new RegExp(`${rotulo}</label><select([^>]*)>`).exec(html);
  expect(casamento, `select de "${rotulo}" nao encontrado`).not.toBeNull();
  return casamento?.[1] ?? '';
}

describe('TransactionFields — contas da transferência importada (§50/§47)', () => {
  it('destino continua editável mesmo com lockFacts; origem (fato) fica travada', () => {
    const html = render(true);

    expect(html).toContain('Conta de origem');
    expect(html).toContain('Conta de destino');
    expect(atributosDoSelect(html, 'Conta de origem')).toContain('disabled');
    expect(atributosDoSelect(html, 'Conta de destino')).not.toContain('disabled');
  });

  it('sem importação (sem lockFacts) as duas contas ficam editáveis', () => {
    const html = render(false);

    expect(atributosDoSelect(html, 'Conta de origem')).not.toContain('disabled');
    expect(atributosDoSelect(html, 'Conta de destino')).not.toContain('disabled');
  });
});
// 🧪 [FIM: TESTE - TRANSACTIONFIELDS]
