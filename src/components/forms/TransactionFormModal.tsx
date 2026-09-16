import { useEffect, useMemo, useState } from 'react';
import { FormModal } from '../ui/FormModal.tsx';
import { TransactionFields } from './TransactionFields.tsx';
import { Icon } from '../../lib/icons.tsx';
import { useApp } from '../../context/AppContext.tsx';
import { fatorPreferencial, ROTULO_DO_FATOR } from '../../lib/categorizer.ts';
import { categorySourceLabel, FACT_LOCK_MESSAGE, isImported, keepFacts, sourceLabel } from '../../lib/transactionSource.ts';
import { restoredTransaction } from '../../lib/restore.ts';
import type { RestoreScope } from '../../lib/restore.ts';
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

/**
 * Mensagem do resultado da regra (§50): informa os RECLASSIFICADOS e os IGNORADOS por o usuário
 * já ter editado o lançamento — assim o efeito da regra fica auditável na hora.
 */
function mensagemDaRegra(
  resultado: { applied: number; ignored?: number },
  { prefixo, nada }: { prefixo: string; nada: string },
): string {
  const detalhes: string[] = [];
  if (resultado.applied > 0) detalhes.push(`${resultado.applied} reclassificado(s)`);
  if ((resultado.ignored ?? 0) > 0) {
    detalhes.push(`${resultado.ignored} ignorado(s) porque você já editou`);
  }
  return detalhes.length > 0 ? `${prefixo}${detalhes.join(' · ')}.` : nada;
}

export const TransactionFormModal: React.FC<TransactionFormModalProps> = ({ isOpen, onClose, editing }) => {
  const { costCenters, importJobs, addTransaction, updateTransaction, addCategoryRule, pushToast, categories, categoryKeywords, transactions, categoryRules } = useApp();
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

  /**
   * Fator de contraparte da regra:
   * - edição: o fator que a sincronização detectou (estabelecimento/pessoa/instituição);
   * - criação: o CONSTRUTOR CANÔNICO do digitado — `{kind:'unknown', name: descrição}`, o mesmo
   *   fator que o backend cria quando a origem não manda campo estruturado (M2b).
   */
  const fator = useMemo(() => {
    if (editing) return fatorPreferencial(editing.counterparties);
    const descricao = form.description.trim();
    return descricao ? fatorPreferencial([{ kind: 'unknown', name: descricao }]) : undefined;
  }, [editing, form.description]);
  const pattern = fator?.name ?? editing?.description ?? form.description.trim();
  const generico = ehPadraoGenerico(pattern);
  /** §M9/D6: "permanente" vale na CRIAÇÃO e na edição (regra por contraparte/descrição). */
  const podeTornarPermanente =
    form.type !== 'transfer' && Boolean(form.categoryId) && Boolean(pattern) && !generico;

  /** Lote que trouxe o lançamento (§46) — o rastro fica visível na tela. */
  const lote = editing?.importJobId
    ? importJobs.find((job) => job.id === editing.importJobId)
    : undefined;

  /**
   * RESTAURAR (§53): devolve o que é DO USUÁRIO ao estado original — nunca os fatos (§50).
   * `categories` desfaz a escolha manual e volta à categorização automática; `data` devolve o
   * título original e reclassifica pelo nome de origem (a regra é casada com o nome).
   */
  function handleRestore(scope: RestoreScope) {
    if (!editing) return;
    const restaurado = restoredTransaction(scope, {
      transaction: editing,
      categories,
      transactions,
      rules: categoryRules,
      keywords: categoryKeywords,
    });
    if (!restaurado) {
      pushToast('Nada a restaurar: este lançamento já está no estado original.', 'info');
      return;
    }
    updateTransaction({ ...editing, ...restaurado });
    // A tela reflete na hora o que foi restaurado, sem fechar a janela.
    setForm((prev) => ({
      ...prev,
      ...(restaurado.description !== undefined ? { description: restaurado.description } : {}),
      ...(restaurado.categoryId !== undefined ? { categoryId: restaurado.categoryId } : {}),
    }));
    pushToast(
      scope === 'categories' ? 'Categorias restauradas.' : 'Dados restaurados ao original.',
      'success',
    );
  }

  const handleSubmit = () => {
    const next = validateTransactionForm(form);
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    const base = formToTransaction(form, editing);
    /*
     * §50: lançamento importado é FATO. A tela devolve os fatos originais (valor, data, tipo,
     * conta, situação) e deixa passar apenas o que é do usuário: título, categoria e anotações.
     * É a mesma regra do backend (que responde 409) — aqui para não gravar e ter de voltar.
     */
    const transaction = editing ? keepFacts(editing, base) : base;

    if (!editing) {
      addTransaction(transaction);
      // §M9/D6: "permanente" TAMBÉM na criação — a regra nasce DEPOIS do lançamento. O lançamento
      // recém-criado já é `manual` (`formToTransaction`) e a reaplicação retroativa o respeita.
      if (permanente && podeTornarPermanente) {
        setSalvando(true);
        void addCategoryRule({
          kind: fator?.kind ?? 'unknown',
          pattern,
          categoryId: form.categoryId,
          type: form.type === 'transfer' ? 'both' : form.type,
          counterpartyId: fator?.id,
          applyNow: aplicarAnteriores,
        })
          .then((resultado) => {
            pushToast(
              mensagemDaRegra(resultado, {
                prefixo: 'Lançamento salvo e regra criada: ',
                nada: 'Lançamento salvo e categorização permanente criada.',
              }),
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
        return;
      }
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
          mensagemDaRegra(resultado, {
            prefixo: 'Regra criada: ',
            nada: 'Categorização permanente criada.',
          }),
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
        /* §50: lançamento importado é fato — a tela trava o que não se altera. */
        lockFacts={Boolean(editing && isImported(editing))}
      />

      {form.type !== 'transfer' && (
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
                  <strong>{`“${pattern || 'sem nome'}”`}</strong> como esta categoria.</>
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

      {/*
        Trilha de ponta a ponta (§46), somente leitura: mostra o que o sistema já sabe sobre
        a procedência do lançamento — origem, id externo, lote (com o "Desfazer" no
        Histórico), recorrência, contrapartes detectadas e como a categoria foi decidida.
      */}
      {editing && (
        <div className="mt-4 p-3 rounded-xl border border-gray-200/80 dark:border-gray-700/70 bg-gray-50/70 dark:bg-gray-800/30 space-y-1 text-xs text-gray-600 dark:text-gray-300">
          <p className="font-medium text-gray-700 dark:text-gray-200">Origem</p>
          <p>
            <strong>De onde veio:</strong> {sourceLabel(editing.source)}
            {!editing.source && isImported(editing) && ' (registro anterior à coluna de origem)'}
          </p>
          {editing.originalDescription && editing.originalDescription !== editing.description && (
            <p>
              <strong>Nome original:</strong>{' '}
              <span className="font-mono break-all">{editing.originalDescription}</span>
            </p>
          )}
          {editing.externalId && (
            <p>
              <strong>Id no provedor:</strong>{' '}
              <span className="font-mono break-all">{editing.externalId}</span>
            </p>
          )}
          {lote && (
            <p>
              <strong>Lote:</strong> {lote.file} ({lote.format}, {lote.date}) — o Desfazer fica
              em <em>Importar</em>.
            </p>
          )}
          {editing.recurrenceId && (
            <p>
              <strong>Recorrência:</strong> gerado pela regra de recorrência
              {editing.occurrenceDate ? ` (competência ${editing.occurrenceDate})` : ''}.
            </p>
          )}
          {(editing.counterparties ?? []).length > 0 && (
            <p>
              <strong>Contrapartes detectadas:</strong>{' '}
              {(editing.counterparties ?? [])
                .map((fator) => `${ROTULO_DO_FATOR[fator.kind]} “${fator.name}”`)
                .join(' · ')}
            </p>
          )}
          <p>
            <strong>Categoria decidida por:</strong> {categorySourceLabel(editing.categorySource)}
          </p>
          <p>
            <strong>Conciliação:</strong> {editing.reconciled ? 'conferido' : 'a conferir'}
          </p>
          {isImported(editing) && (
            <p className="text-amber-700 dark:text-amber-300">
              <strong>Dados importados:</strong> {FACT_LOCK_MESSAGE}
            </p>
          )}

          {/*
            RESTAURAR (§53): botão com as duas opções. Devolve o que é DO USUÁRIO ao original —
            a categorização automática e/ou o título que veio do banco. Os fatos (§50) não são
            tocados: valor, data, tipo e conta continuam como o extrato registrou.
          */}
          {form.type !== 'transfer' && (
            <details className="pt-1">
              <summary className="cursor-pointer select-none font-medium text-gray-700 dark:text-gray-200">
                Restaurar
              </summary>
              <div className="mt-1.5 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleRestore('categories')}
                  className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-600 hover:bg-white dark:hover:bg-gray-700"
                >
                  Restaurar categorias
                </button>
                <button
                  type="button"
                  onClick={() => handleRestore('data')}
                  className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-600 hover:bg-white dark:hover:bg-gray-700"
                >
                  Resetar dados (título e categoria)
                </button>
              </div>
              <p className="mt-1 text-gray-500 dark:text-gray-400">
                <strong>Categorias</strong> volta à categorização automática;{' '}
                <strong>Resetar</strong> devolve o título original. Valor, data, tipo e conta não
                mudam: são fatos do extrato.
              </p>
            </details>
          )}
        </div>
      )}
    </FormModal>
  );
};

