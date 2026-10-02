// 🧪 [INÍCIO: TESTE - TRANSACTIONFIELDS]
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '../../context/AuthContext.tsx';
import { AppProvider } from '../../context/AppContext.tsx';
import { emptyTransactionForm } from '../../lib/transactionForm.ts';
import { TransactionFields } from './TransactionFields.tsx';

/**
 * REGRESSÃO (§50/§47): numa transferência IMPORTADA as CONTAS (origem e destino) são organização do
 * usuário — continuam EDITÁVEIS para completar o par (origem → destino) e manter a transferência
 * rastreada. Só os FATOS (valor, data e cartão) ficam travados; o valor ORIGEM da conta vive em
 * `originalAccountId` (mostrado na modal). Antes a origem era travada junto com os fatos, o que
 * impedia justamente mover a origem para uma conta de investimento.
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
  it('com lockFacts as CONTAS (origem e destino) continuam editáveis — só os fatos travam', () => {
    const html = render(true);

    expect(html).toContain('Conta de origem');
    expect(html).toContain('Conta de destino');
    expect(atributosDoSelect(html, 'Conta de origem')).not.toContain('disabled');
    expect(atributosDoSelect(html, 'Conta de destino')).not.toContain('disabled');
  });

  it('sem importação (sem lockFacts) as duas contas ficam editáveis', () => {
    const html = render(false);

    expect(atributosDoSelect(html, 'Conta de origem')).not.toContain('disabled');
    expect(atributosDoSelect(html, 'Conta de destino')).not.toContain('disabled');
  });
});
// 🧪 [INÍCIO: TESTE - TRANSACTIONFIELDS PREVIA DAS PARCELAS]
describe('TransactionFields — prévia das parcelas (§M3)', () => {
  /** `renderToString` separa textos interpolados com `<!-- -->`: normaliza antes de conferir. */
  const semComentarios = (html: string) => html.replace(/<!-- -->/g, '');

  function renderForm(
    type: 'expense' | 'income',
    amount: string,
    installments: string,
    cardId = 'card1',
  ): string {
    return semComentarios(
      renderToString(
        <AuthProvider>
          <AppProvider>
            <TransactionFields
              form={emptyTransactionForm({ type, amount, installments, cardId })}
              errors={{}}
              onChange={() => undefined}
            />
          </AppProvider>
        </AuthProvider>,
      ),
    );
  }

  it('mostra o valor de CADA parcela de acordo com a quantidade digitada', () => {
    const html = renderForm('expense', '1000,00', '4');
    expect(html).toContain('4x de');
    expect(html).toContain('250,00');
  });

  it('avisa a ÚLTIMA parcela quando ela absorve o arredondamento', () => {
    const html = renderForm('expense', '100,00', '3');
    expect(html).toContain('3x de');
    expect(html).toContain('33,33');
    expect(html).toContain('última de');
    expect(html).toContain('33,34');
  });

  it('à vista (1 parcela) NÃO mostra prévia', () => {
    expect(renderForm('expense', '1000,00', '1')).not.toContain('x de');
  });

  it('o campo Parcelas só aparece em DESPESA **com cartão** selecionado', () => {
    // Receita: não aparece nem com cartão.
    expect(renderForm('income', '1000,00', '1')).not.toContain('Parcelas');
    // Despesa SEM cartão: também não — o parcelamento é da compra no cartão.
    expect(renderForm('expense', '1000,00', '1', '')).not.toContain('Parcelas');
  });
});
// 🧪 [FIM: TESTE - TRANSACTIONFIELDS PREVIA DAS PARCELAS]
// 🧪 [FIM: TESTE - TRANSACTIONFIELDS]
