import { useEffect, useMemo, useState } from 'react';
import { FormModal } from '../ui/FormModal.tsx';
import { TransactionFields } from './TransactionFields.tsx';
import { Icon } from '../../lib/icons.tsx';
import { useApp } from '../../context/AppContext.tsx';
import { fatorPreferencial, ROTULO_DO_FATOR } from '../../lib/categorizer.ts';
import {
  emptyTransactionForm, formToTransaction, transactionToForm, validateTransactionForm,
} from '../../lib/transactionForm.ts';
import type { TransactionFormState } from '../../lib/transactionForm.ts';
import type { Transaction } from '../../types/index.ts';

export interface TransactionFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editing?: Transaction | null;
}

/**
 * Nomes genéricos que NÃO valem como regra permanente: uma regra por "Pix" pegaria todos
 * os Pix (§45). Quando só existe isso, a opção é bloqueada com aviso, em vez de aprender
 * algo que o usuário não quis.
 */
const PADROES_GENERICOS = new Set([
  'pix', 'ted', 'doc', 'boleto', 'transferencia', 'pagamento', 'compra',
  'recebido', 'enviado', 'pix recebido', 'pix enviado', 'saldo mercado pago',
]);

function ehPadraoGenerico(texto: string): boolean {
  const normalizado = texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalizado) return true;
  if (PADROES_GENERICOS.has(normalizado)) return true;
  return normalizado.split(' ').filter(Boolean).length < 2;
}

export const TransactionFormModal: React.FC<TransactionFormModalProps> = ({ isOpen, onClose, editing }) => {
  const { costCenters, addTransaction, updateTransaction, addCategoryRule, pushToast } = useApp();
  const [form, setForm] = useState<TransactionFormState>(emptyTransactionForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [permanente, setPermanente] = useState(false);
  const [aplicarAnteriores, setAplicarAnteriores] = useState(true);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setErrors({});
    setPermanente(false);
    setAplicarAnteriores(true);
    setSalvando(false);
    setForm(editing ? transactionToForm(editing) : emptyTransactionForm());
  }, [isOpen, editing]);

  function set<K extends keyof TransactionFormState>(key: K, value: TransactionFormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  /** Fator que a sincronização detectou: estabelecimento, pessoa, instituição ou nada. */
  const fator = useMemo(
    () => (editing ? fatorPreferencial(editing.counterparties) : undefined),
    [editing],
  );
  const pattern = fator?.name ?? editing?.description ?? '';
  const generico = ehPadraoGenerico(pattern);
  const podeTornarPermanente =
    Boolean(editing) && form.type !== 'transfer' && Boolean(form.categoryId) && !generico;

  const handleSubmit = () => {
    const next = validateTransactionForm(form);
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    const transaction = formToTransaction(form, editing);

    if (!editing) {
      addTransaction(transaction);
      onClose();
      return;
    }

    // O servidor marca a categoria como "manual" (a escolha do usuário prevalece sobre
    // qualquer regra). Depois, se ele pedir, criamos a regra persistente.
    updateTransaction(transaction);
    if (!(permanente && podeTornarPermanente)) {
      onClose();
      return;
    }

    setSalvando(true);
    void addCategoryRule({
      kind: fator?.kind ?? '',
      pattern,
      categoryId: form.categoryId,
      type: form.type === 'transfer' ? 'both' : form.type,
      counterpartyId: fator?.id,
      applyNow: aplicarAnteriores,
    })
      .then((resultado) => {
        pushToast(
          resultado.applied > 0
            ? `Regra criada: ${resultado.applied} lançamento(s) reclassificado(s).`
            : 'Categorização permanente criada.',
          'success',
        );
      })
      .catch((falha) => {
        pushToast(falha instanceof Error ? falha.message : String(falha), 'error');
      })
      .finally(() => {
        setSalvando(false);
        onClose();
      });
  };

  return (
    <FormModal
      isOpen={isOpen}
      onClose={onClose}
      title={editing ? 'Editar Transação' : 'Nova Transação'}
      onSubmit={handleSubmit}
      submitLabel={editing ? 'Salvar alterações' : 'Salvar Transação'}
      submitting={salvando}
    >
      <TransactionFields
        form={form}
        errors={errors}
        onChange={set}
        showCostCenter={costCenters.length > 0}
      />

      {editing && form.type !== 'transfer' && (
        <div className="mt-4 p-3 rounded-xl border border-indigo-200/70 dark:border-indigo-900/40 bg-indigo-50/60 dark:bg-indigo-950/20 space-y-2">
          <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-200">
            <input
              type="checkbox"
              checked={permanente}
              disabled={!podeTornarPermanente}
              onChange={(e) => setPermanente(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50"
            />
            <span>
              <strong>Categorização permanente</strong>
              {fator ? (
                <> — sempre categorizar este <strong>{ROTULO_DO_FATOR[fator.kind]}</strong>{' '}
                  <strong>{`“${fator.name}”`}</strong> como esta categoria.</>
              ) : (
                <> — sempre categorizar lançamentos com a descrição{' '}
                  <strong>{`“${editing.description}”`}</strong> como esta categoria.</>
              )}
            </span>
          </label>

          {generico && (
            <p className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-300">
              <Icon name="info" size={14} className="mt-0.5 shrink-0" />
              <span>
                O nome é genérico ({`“${pattern || 'sem nome'}”`}): uma regra assim pegaria
                lançamentos diferentes. Edite a descrição para um nome mais específico para
                poder torná-la permanente.
              </span>
            </p>
          )}

          {permanente && podeTornarPermanente && (
            <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300 ps-6">
              <input
                type="checkbox"
                checked={aplicarAnteriores}
                onChange={(e) => setAplicarAnteriores(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
              />
              Aplicar também aos lançamentos anteriores deste{' '}
              {fator ? ROTULO_DO_FATOR[fator.kind] : 'lançamento'} (não sobrescreve categorias
              definidas à mão).
            </label>
          )}
        </div>
      )}
    </FormModal>
  );
};

