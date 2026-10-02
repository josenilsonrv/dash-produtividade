// 🎨 [INÍCIO: COMPONENTE - PATRIMONYMOVEMENTMODAL]
import { useEffect, useMemo, useState } from 'react';
import { FormModal } from '../ui/FormModal.tsx';
import { Field, Input, MoneyInput, Select } from '../ui/Field.tsx';
import { Icon } from '../../lib/icons.tsx';
import { useApp } from '../../context/AppContext.tsx';
import { todayISO } from '../../lib/format.ts';
import { tipoDaMovimentacao } from '../../lib/patrimonyMovements.ts';
import type { VinculoDePatrimonio } from '../../lib/patrimonyMovements.ts';
import { useConsultaFatiada } from '../../services/queries.ts';
import type { AlvoDePatrimonio, TipoDeMovimentacaoDePatrimonio, Transaction } from '../../types/index.ts';

/**
 * MOVIMENTAÇÃO DE PATRIMÔNIO (§Saldo / §22) — aporte, resgate e rendimento de UMA subcategoria.
 *
 * Tudo acontece na modal da PRÓPRIA subcategoria: o valor sai/entra da conta e nasce o
 * LANCAMENTO VINCULADO, que aparece em Transações e no histórico mostrado aqui embaixo.
 *
 * - aporte/resgate: `transfer` (NEUTRO em receitas/despesas);
 * - rendimento: `income` com a categoria escolhida (é ganho real).
 */
// 🎨 [INÍCIO: COMPONENTE - PATRIMONYMOVEMENTMODAL - PROPS]
export interface PatrimonyMovementModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** `goal`, `investment` ou `patrimonyItem`. */
  alvo: AlvoDePatrimonio;
  alvoId: string;
  /** Nome da subcategoria (vai no título do lançamento). */
  nome: string;
  /** Valor atual da subcategoria (contexto para o usuário). */
  valorAtual: number;
  /** Tipos aceitos por esta subcategoria (item de patrimônio não tem rendimento). */
  tipos: TipoDeMovimentacaoDePatrimonio[];
}
// 🎨 [FIM: COMPONENTE - PATRIMONYMOVEMENTMODAL - PROPS]

// 🎨 [INÍCIO: COMPONENTE - PATRIMONYMOVEMENTMODAL - ROTULOS]
const ROTULO_DO_TIPO: Record<TipoDeMovimentacaoDePatrimonio, string> = {
  aporte: 'Aporte',
  resgate: 'Resgate',
  rendimento: 'Rendimento',
};

const VINCULO_POR_ALVO: Record<AlvoDePatrimonio, VinculoDePatrimonio> = {
  goal: 'goalId',
  investment: 'investmentId',
  patrimonyItem: 'patrimonyItemId',
};
// 🎨 [FIM: COMPONENTE - PATRIMONYMOVEMENTMODAL - ROTULOS]

// 🎨 [INÍCIO: COMPONENTE - PATRIMONYMOVEMENTMODAL - ESTADO E ENVIO]
export const PatrimonyMovementModal: React.FC<PatrimonyMovementModalProps> = ({
  isOpen,
  onClose,
  alvo,
  alvoId,
  nome,
  valorAtual,
  tipos,
}) => {
  const {
    accounts, categories, formatCurrency, formatDate,
    registrarMovimentacaoDePatrimonio, excluirMovimentacaoDePatrimonio,
  } = useApp();

  const [tipo, setTipo] = useState<TipoDeMovimentacaoDePatrimonio>(tipos[0] ?? 'aporte');
  const [valor, setValor] = useState('0,00');
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [date, setDate] = useState(todayISO());
  const [erros, setErros] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState(false);

  /** Só contas cujo saldo o APP calcula: o saldo do banco não é mexido por lançamento. */
  const contasDoApp = useMemo(
    () => accounts.filter((account) => account.balanceSource !== 'institution'),
    [accounts],
  );
  /** Categorias de RECEITA (o rendimento é ganho real). */
  const categoriasDeReceita = useMemo(
    () => categories.filter((categoria) => categoria.type === 'income' || categoria.type === 'both'),
    [categories],
  );
  /*
   * Histórico desta subcategoria — os lançamentos VINCULADOS, do SERVIDOR (§22/§4 da fase 3):
   * a fatia filtra por `goalId`/`investmentId`/`patrimonyItemId`, do mais recente ao mais antigo.
   */
  // 🎨 [INÍCIO: COMPONENTE - PATRIMONYMOVEMENTMODAL - HISTORICO DO SERVIDOR]
  const { dados: historicoServidor, recarregar } = useConsultaFatiada<Transaction[]>(
    'transactions',
    { [VINCULO_POR_ALVO[alvo]]: alvoId },
  );
  const historico = useMemo(
    () => [...(historicoServidor ?? [])].sort((a, b) => b.date.localeCompare(a.date)),
    [historicoServidor],
  );
  // 🎨 [FIM: COMPONENTE - PATRIMONYMOVEMENTMODAL - HISTORICO DO SERVIDOR]

  // Reabrir a modal recomeça o formulário (nunca herda o tipo/valor da vez anterior).
  useEffect(() => {
    if (!isOpen) return;
    setTipo(tipos[0] ?? 'aporte');
    setValor('0,00');
    setDate(todayISO());
    setErros({});
    setAccountId(contasDoApp[0]?.id ?? '');
  }, [isOpen, tipos, contasDoApp]);

  const handleSubmit = () => {
    const next: Record<string, string> = {};
    const numero = Number(valor.replace(',', '.'));
    if (!Number.isFinite(numero) || numero <= 0) next.valor = 'Informe um valor maior que zero.';
    if (tipo !== 'rendimento' && !accountId) next.accountId = 'Escolha a conta que movimenta.';
    if (tipo === 'rendimento' && !categoryId) next.categoryId = 'Escolha a categoria do rendimento.';
    setErros(next);
    if (Object.keys(next).length > 0) return;

    setSalvando(true);
    registrarMovimentacaoDePatrimonio({
      alvo,
      alvoId,
      tipo,
      valor: numero,
      date,
      accountId: tipo === 'rendimento' ? undefined : accountId,
      categoryId: tipo === 'rendimento' ? categoryId : undefined,
    })
      .then(() => { setValor('0,00'); recarregar(); })
      .catch(() => undefined) // o erro já foi avisado pelo contexto (toast)
      .finally(() => setSalvando(false));
  };
// 🎨 [FIM: COMPONENTE - PATRIMONYMOVEMENTMODAL - ESTADO E ENVIO]

// 🎨 [INÍCIO: COMPONENTE - PATRIMONYMOVEMENTMODAL - FORMULARIO]
  return (
    <FormModal
      isOpen={isOpen}
      onClose={onClose}
      title={`Movimentar — ${nome}`}
      onSubmit={handleSubmit}
      submitLabel={`Registrar ${ROTULO_DO_TIPO[tipo].toLowerCase()}`}
      submitting={salvando}
    >
      <p className="text-xs text-gray-500 dark:text-gray-400">
        Valor atual: <strong>{formatCurrency(valorAtual)}</strong>. Aporte e resgate não são
        receita nem despesa — o dinheiro só muda de lugar. O rendimento é receita.
      </p>

      <Field label="Tipo">
        <Select
          value={tipo}
          onChange={(e) => setTipo(e.target.value as TipoDeMovimentacaoDePatrimonio)}
        >
          {tipos.map((opcao) => (
            <option key={opcao} value={opcao}>
              {ROTULO_DO_TIPO[opcao]}
            </option>
          ))}
        </Select>
      </Field>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Valor (R$)" error={erros.valor}>
          <MoneyInput value={valor} onChange={setValor} invalid={!!erros.valor} />
        </Field>
        <Field label="Data">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>

      {tipo === 'rendimento' ? (
        <Field
          label="Categoria"
          error={erros.categoryId}
          hint="O rendimento entra em Receitas do mês."
        >
          <Select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            invalid={!!erros.categoryId}
          >
            <option value="">Selecione...</option>
            {categoriasDeReceita.map((categoria) => (
              <option key={categoria.id} value={categoria.id}>
                {categoria.name}
              </option>
            ))}
          </Select>
        </Field>
      ) : (
        <Field
          label={tipo === 'aporte' ? 'Conta de origem' : 'Conta de destino'}
          error={erros.accountId}
          hint={
            tipo === 'aporte'
              ? 'O valor sai desta conta e passa a compor o patrimônio.'
              : 'O valor volta desta subcategoria para esta conta.'
          }
        >
          <Select
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            invalid={!!erros.accountId}
          >
            <option value="">Selecione...</option>
            {contasDoApp.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name} - {account.institution}
              </option>
            ))}
          </Select>
        </Field>
      )}
// 🎨 [FIM: COMPONENTE - PATRIMONYMOVEMENTMODAL - FORMULARIO]

      {/* HISTÓRICO DA SUBCATEGORIA (§22): os lançamentos vinculados, com o desfazer. */}
      {/* 🎨 [INÍCIO: COMPONENTE - PATRIMONYMOVEMENTMODAL - HISTORICO] */}
      <div className="pt-2 border-t border-gray-200 dark:border-gray-700">
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-2">
          Histórico desta subcategoria
        </p>
        {historico.length === 0 ? (
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Nenhuma movimentação registrada ainda.
          </p>
        ) : (
          <div className="space-y-1.5 max-h-56 overflow-y-auto">
            {historico.map((lancamento) => {
              const derivado = tipoDaMovimentacao(lancamento);
              const entrada = derivado === 'resgate' || derivado === 'rendimento';
              const rotulo = derivado ? ROTULO_DO_TIPO[derivado] : 'Movimentação';
              return (
                <div key={lancamento.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-gray-600 dark:text-gray-300 min-w-0 truncate">
                    {formatDate(lancamento.date)} • {rotulo}
                  </span>
                  <span className="flex items-center gap-2 flex-shrink-0">
                    <span
                      className={`font-medium whitespace-nowrap ${
                        entrada ? 'text-green-600 dark:text-green-400' : 'text-gray-700 dark:text-gray-200'
                      }`}
                    >
                      {entrada ? '+' : '-'}
                      {formatCurrency(lancamento.amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void excluirMovimentacaoDePatrimonio(lancamento.id).then(() => recarregar()).catch(() => {});
                      }}
                      title="Desfazer esta movimentação"
                      aria-label="Desfazer esta movimentação"
                      className="p-1 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                    >
                      <Icon name="trash" size={13} />
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
      {/* 🎨 [FIM: COMPONENTE - PATRIMONYMOVEMENTMODAL - HISTORICO] */}
    </FormModal>
  );
};
// 🎨 [FIM: COMPONENTE - PATRIMONYMOVEMENTMODAL]
