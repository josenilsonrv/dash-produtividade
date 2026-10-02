// 🎨 [INÍCIO: COMPONENTE - TRANSACTIONFORMMODAL]
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { FormModal } from '../ui/FormModal.tsx';
import { TransactionFields } from './TransactionFields.tsx';
import { Icon } from '../../lib/icons.tsx';
import { useApp } from '../../context/AppContext.tsx';
import {
  ehRotuloEstrutural,
  fatorPreferencial,
  LIMITE_DA_CHAVE,
  ROTULO_DO_FATOR,
  textoDaChave,
  validarChaveDaRegra,
} from '../../lib/categorizer.ts';
import type { AlcanceDaRegra } from '../../lib/categorizer.ts';
import {
  categorySourceLabel,
  FACT_LOCK_MESSAGE,
  isImported,
  keepFacts,
  sourceLabel,
} from '../../lib/transactionSource.ts';
import { restoredTransaction } from '../../lib/restore.ts';
import type { RestoreScope } from '../../lib/restore.ts';
import { fetchRulePreview } from '../../services/categoryRules.ts';
import { garantirRecursos } from '../../services/db.ts';
import {
  emptyTransactionForm, formToTransaction, transactionToForm, validateTransactionForm,
} from '../../lib/transactionForm.ts';
import type { TransactionFormState } from '../../lib/transactionForm.ts';
import type { CategoryRule, Transaction } from '../../types/index.ts';

// 🎨 [INÍCIO: COMPONENTE - TRANSACTIONFORMMODAL - TRANSACTION FORM MODAL PROPS]
export interface TransactionFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editing?: Transaction | null;
  /**
   * Chamado quando o lancamento e SALVO (nunca no cancelar). Usado pelo botao "+" do menu
   * inferior: ele abre esta janela de qualquer tela e, ao salvar, mostra a secao de Transacoes.
   */
  onSaved?: () => void;
  /** `'panel'` renderiza o cadastro AO LADO (aside) em vez da janela. */
  variant?: 'modal' | 'panel';
  footer?: ReactNode;
}

/**
 * Mensagem do resultado da regra (§50): informa os RECLASSIFICADOS e os IGNORADOS por o usuário
 * já ter editado o lançamento — assim o efeito da regra fica auditável na hora. O `warning` que o
 * SERVIDOR devolve (§47 — origem = destino) é anexado: o aviso vale também para quem não passou
 * pela tela.
 */
// 🎨 [FIM: COMPONENTE - TRANSACTIONFORMMODAL - TRANSACTION FORM MODAL PROPS]
// 🎨 [INÍCIO: COMPONENTE - TRANSACTIONFORMMODAL - MENSAGEM DA REGRA]
function mensagemDaRegra(
  resultado: { applied: number; ignored?: number; warning?: string | null },
  { prefixo, nada }: { prefixo: string; nada: string },
): string {
  const detalhes: string[] = [];
  if (resultado.applied > 0) detalhes.push(`${resultado.applied} reclassificado(s)`);
  if ((resultado.ignored ?? 0) > 0) {
    detalhes.push(`${resultado.ignored} ignorado(s) porque você já editou`);
  }
  const resumo = detalhes.length > 0 ? `${prefixo}${detalhes.join(' · ')}.` : nada;
  return resultado.warning ? `${resumo} ${resultado.warning}` : resumo;
}
// 🎨 [FIM: COMPONENTE - TRANSACTIONFORMMODAL - MENSAGEM DA REGRA]

// 🎨 [INÍCIO: COMPONENTE - TRANSACTIONFORMMODAL - TRANSACTION FORM MODAL]
export const TransactionFormModal: React.FC<TransactionFormModalProps> = ({ isOpen, onClose, editing, onSaved, variant, footer }) => {
  const { accounts, costCenters, importJobs, addTransaction, updateTransaction, addCategoryRule, criarParcelamento, pushToast, categories, categoryKeywords, transactions, categoryRules, currentWorkspace, formatCurrency } = useApp();
  // Inicializa JÁ com os dados de edição (o `useEffect` abaixo reafirma ao abrir): sem isto, o
  // primeiro render mostraria o formulário vazio por um instante.
  const [form, setForm] = useState<TransactionFormState>(() =>
    editing ? transactionToForm(editing) : emptyTransactionForm(),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [permanente, setPermanente] = useState(false);
  const [aplicarAnteriores, setAplicarAnteriores] = useState(true);
  const [salvando, setSalvando] = useState(false);
  /**
   * PALAVRA da regra (§45): `null` = acompanha o nome detectado (o fator de contraparte ou a
   * descrição). A partir do primeiro caractere digitado, a escolha é do usuário — simples ou
   * frase, sem julgamento de "genérico".
   */
  const [chaveManual, setChaveManual] = useState<string | null>(null);
  /** Abrangência por tipo. `null` = acompanha o tipo do lançamento (Despesa/Receita). */
  const [tipoManual, setTipoManual] = useState<CategoryRule['type'] | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrors({});
    setPermanente(false);
    setAplicarAnteriores(true);
    setSalvando(false);
    setChaveManual(null);
    setTipoManual(null);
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
  const chaveSugerida = fator?.name ?? editing?.description ?? form.description.trim();
  const chaveDaRegra = chaveManual ?? chaveSugerida;
  const erroDaChave = validarChaveDaRegra(chaveDaRegra);
  /**
   * TRANSFERÊNCIA entre contas próprias (§47): o tipo da REGRA é `transfer` (não "both") — ela
   * converte a próxima importação do mesmo nome e guarda a conta de destino.
   */
  const ehTransferencia = form.type === 'transfer';
  const tipoDaRegra: CategoryRule['type'] = tipoManual ?? (ehTransferencia ? 'transfer' : form.type);
  /** A palavra escolhida é um rótulo de instrumento ("Pix", "Saldo Mercado Pago")? Aviso, não trava. */
  const rotuloEstrutural = ehRotuloEstrutural(chaveDaRegra);
  /**
   * ORIGEM = DESTINO (§47): a transferência com a MESMA conta nas duas pontas é um CRÉDITO SEM
   * CONTRAPARTIDA — conta como RECEITA e soma no Saldo, NÃO é neutra. Aviso, nunca bloqueio: é o
   * formato legítimo do dinheiro que ENTROU de fora do app (resgate do cofrinho, carga da
   * carteira). Para o dinheiro só mudar de lugar, o destino tem de ser OUTRA conta.
   */
  const mesmaContaDaTransferencia =
    ehTransferencia && Boolean(form.accountId) && form.accountId === form.toAccountId;
  /**
   * ALCANCE: quantos lançamentos já existentes a regra pegaria (mesmo motor do casamento).
   * É a informação que substitui o antigo bloqueio de "nome genérico" — o usuário decide com o
   * número na mão e, se a escolha for ampla demais, a decisão (e a consequência) é dele.
   */
  // 🎨 [INÍCIO: COMPONENTE - TRANSACTIONFORMMODAL - ALCANCE DO SERVIDOR]
  const [alcance, setAlcance] = useState<AlcanceDaRegra | null>(null);
  useEffect(() => {
    if (!permanente) {
      setAlcance(null);
      return;
    }
    let ativo = true;
    fetchRulePreview(currentWorkspace.id, chaveDaRegra, tipoDaRegra)
      .then((a) => { if (ativo) setAlcance(a); })
      .catch(() => {});
    return () => { ativo = false; };
  }, [permanente, chaveDaRegra, tipoDaRegra, currentWorkspace.id]);
  /*
   * RESTAURAR (§53) reaproveita a categoria APRENDIDA do histórico (`learnCategoryId`) — a coleção
   * completa é hidratada SOB DEMANDA só ao EDITAR (nunca ao abrir a janela para criar), §4/§5 da
   * fase 3. O ALCANCE acima já é do SERVIDOR, sem precisar da coleção.
   */
  useEffect(() => { if (editing) void garantirRecursos(['transactions']); }, [editing]);
  // 🎨 [FIM: COMPONENTE - TRANSACTIONFORMMODAL - ALCANCE DO SERVIDOR]
  /*
   * §M9/D6: "permanente" vale na CRIAÇÃO e na edição (regra por contraparte/descrição).
   * §47: na transferência não se exige categoria — o servidor usa a neutra "Transferências"; o que
   * precisa estar válido é a palavra da regra (o destino é opcional).
   */
  const podeTornarPermanente = !erroDaChave && (ehTransferencia || Boolean(form.categoryId));

  /*
   * PARCELAMENTO em criação (`installments` > 1): a "regra permanente" fica de fora — ela descreve
   * UM lançamento, não N parcelas (§C/§M3).
   */
  const parcelasDoForm = Number(form.installments || '1');
  const parcelado = !editing && parcelasDoForm > 1;

  /** Lote que trouxe o lançamento (§46) — o rastro fica visível na tela. */
  const lote = editing?.importJobId
    ? importJobs.find((job) => job.id === editing.importJobId)
    : undefined;

  /** Nome da conta pelo id — o bloco "Dados originais" nunca mostra um id cru. */
  const nomeDaConta = (id?: string): string => {
    if (!id) return '';
    return accounts.find((a) => a.id === id)?.name ?? id;
  };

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

  /** Fecha a janela e avisa quem a abriu que o lancamento foi SALVO (e nao cancelado). */
  const concluir = () => {
    onSaved?.();
    onClose();
  };

  const handleSubmit = () => {
    const next = validateTransactionForm(form, accounts);
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    /*
     * PARCELAMENTO (§C/§M3): com mais de 1 parcela, quem grava é o SERVIDOR — ele divide o valor,
     * monta o grupo determinístico e cria UMA parcela por mês
     * (`POST /api/transactions/installments/create`), com o MESMO tratamento da fatura importada. O
     * cliente NÃO faz conta nenhuma.
     *
     * Só na CRIAÇÃO: editar nunca re-parcela (o grupo e os fatos não se reescrevem, §50). A "regra
     * permanente" fica de fora daqui: ela descreve UM lançamento, não N parcelas.
     */
    const parcelas = Number(form.installments || '1');
    if (parcelado) {
      setSalvando(true);
      void criarParcelamento({
        installments: parcelas,
        // `amount` é o valor TOTAL: a divisão é do servidor.
        amount: Number(form.amount.replace(',', '.')),
        description: form.description.trim(),
        date: form.date,
        type: form.type,
        categoryId: form.categoryId || undefined,
        subcategoryId: form.subcategoryId || undefined,
        costCenterId: form.costCenterId || undefined,
        accountId: form.accountId || undefined,
        cardId: form.type === 'expense' ? form.cardId || undefined : undefined,
        tags: form.tags.split(',').map((tag) => tag.trim()).filter(Boolean),
        notes: form.notes.trim() || undefined,
        isFixed: form.isFixed,
        isRecurring: form.isRecurring,
      })
        .then((resultado) => {
          if (resultado) concluir(); // sem resultado o erro já foi avisado por toast
        })
        .finally(() => setSalvando(false));
      return;
    }

    const base = formToTransaction(form, editing);
    /*
     * §50: o VALOR, a DATA e a CONTA são o fato do extrato — a tela devolve esses campos ao
     * original e deixa passar o que é do usuário: tipo, destino, título, categoria, situação e
     * anotações. É a mesma regra do backend (que responde 409) — aqui para não gravar e ter de
     * voltar. O VÍNCULO com a importação (lote, id do provedor, nome original) é preservado junto.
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
          pattern: textoDaChave(chaveDaRegra),
          categoryId: form.categoryId,
          type: tipoDaRegra,
          accountId: ehTransferencia ? form.accountId || undefined : undefined,
          toAccountId: ehTransferencia ? form.toAccountId || undefined : undefined,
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
            concluir();
          });
        return;
      }
      concluir();
      return;
    }

    // O servidor marca a categoria como "manual" (a escolha do usuário prevalece sobre
    // qualquer regra). Depois, se ele pedir, criamos a regra persistente.
    updateTransaction(transaction);
    if (!(permanente && podeTornarPermanente)) {
      concluir();
      return;
    }

    setSalvando(true);
    void addCategoryRule({
      kind: fator?.kind ?? '',
      pattern: textoDaChave(chaveDaRegra),
      categoryId: form.categoryId,
      type: tipoDaRegra,
      accountId: ehTransferencia ? form.accountId || undefined : undefined,
      toAccountId: ehTransferencia ? form.toAccountId || undefined : undefined,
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
        concluir();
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
      variant={variant}
      footer={footer}
    >
      <TransactionFields
        form={form}
        errors={errors}
        onChange={set}
        showCostCenter={costCenters.length > 0}
        /* §50: o extrato é o fato — a tela trava valor, data e cartão. Tipo, conta de origem,
           destino, título, categoria e anotações são a organização do usuário. */
        lockFacts={Boolean(editing && isImported(editing))}
      />

      {/* §45/§47: regra permanente. Numa transferência ela converte as importações futuras do
          mesmo nome (tipo + o PAR de contas ensinado: o sentido de cada lançamento é reconhecido
          pela direção do próprio import) e, com "aplicar aos anteriores", também os lançamentos já
          gravados — reacertando o efeito no saldo; nos demais tipos, categoriza. */}
      <div className="mt-4 p-3 rounded-xl border border-indigo-200/70 dark:border-indigo-900/40 bg-indigo-50/60 dark:bg-indigo-950/20 space-y-2">
        <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-200">
          <input
            type="checkbox"
            checked={permanente}
            disabled={!podeTornarPermanente || parcelado}
            onChange={(e) => setPermanente(e.target.checked)}
            className="mt-0.5 w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50"
          />
          <span>
            {ehTransferencia ? (
              <>
                <strong>Regra permanente</strong> — os lançamentos que casarem com a palavra
                abaixo entram como <strong>transferência</strong>
                {form.accountId && form.toAccountId ? (
                  <>
                    {' '}entre estas duas contas: <strong>{nomeDaConta(form.accountId)}</strong> e{' '}
                    <strong>{nomeDaConta(form.toAccountId)}</strong> — o sentido de cada lançamento
                    sincronizado é reconhecido sozinho (o valor entra na conta em que ele realmente
                    entrou)
                  </>
                ) : (
                  <>
                    {form.accountId ? ' saindo desta conta de origem' : ''}
                    {form.toAccountId ? ' para esta conta de destino' : ''}
                  </>
                )}
                {aplicarAnteriores
                  ? ' — os que já existem também são convertidos, e o saldo, atualizado.'
                  : '.'}
              </>
            ) : (
              <>
                <strong>Categorização permanente</strong> — sempre categorizar como esta categoria
                os lançamentos que casarem com a palavra abaixo.
              </>
            )}
            {fator && (
              <span className="block text-xs text-gray-500 dark:text-gray-400">
                Nome detectado na importação: {ROTULO_DO_FATOR[fator.kind]}{' '}
                <strong>{`“${fator.name}”`}</strong>
              </span>
            )}
          </span>
        </label>

        {permanente && (
          <div className="space-y-2 ps-6">
            {/*
              PALAVRA da regra (§45): escolha do USUÁRIO — palavra simples ou frase, sem
              julgamento de "genérico". O teto de caracteres é o da legenda do provedor:
              acima dele a chave nunca casaria (o servidor recusa com o mesmo número).
            */}
            <div>
              <label
                htmlFor="chave-da-regra"
                className="block text-xs font-medium text-gray-700 dark:text-gray-200 mb-1"
              >
                Palavra da regra
              </label>
              <input
                id="chave-da-regra"
                value={chaveDaRegra}
                maxLength={LIMITE_DA_CHAVE}
                onChange={(e) => setChaveManual(e.target.value)}
                placeholder="Ex.: Netflix, Uber, saldo mercado pago"
                className={`w-full px-3 py-2 rounded-xl border text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500 ${
                  erroDaChave ? 'border-red-400' : 'border-gray-200 dark:border-gray-600'
                }`}
              />
              <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs">
                <span className={erroDaChave ? 'text-red-500' : 'text-gray-400'}>
                  {erroDaChave ??
                    'Casa quando a legenda for igual, contiver a palavra ou for muito parecida.'}
                </span>
                <span className="text-gray-400">
                  {textoDaChave(chaveDaRegra).length}/{LIMITE_DA_CHAVE}
                </span>
                {chaveManual !== null && chaveSugerida && (
                  <button
                    type="button"
                    onClick={() => setChaveManual(null)}
                    className="text-indigo-600 dark:text-indigo-400 underline"
                  >
                    usar o nome detectado (“{chaveSugerida}”)
                  </button>
                )}
              </p>
            </div>

            {!ehTransferencia && (
              <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
                Vale para
                <select
                  value={tipoDaRegra}
                  onChange={(e) => setTipoManual(e.target.value as CategoryRule['type'])}
                  className="px-2 py-1 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-xs"
                >
                  <option value="expense">Despesas</option>
                  <option value="income">Receitas</option>
                  <option value="both">Ambas</option>
                </select>
              </label>
            )}

            {/* Aviso (NÃO bloqueio): a palavra é um rótulo de instrumento do próprio app. */}
            {rotuloEstrutural && (
              <p className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-300">
                <Icon name="info" size={14} className="mt-0.5 shrink-0" />
                <span>
                  “{chaveDaRegra || 'sem nome'}” é o nome de um <strong>meio de pagamento</strong>{' '}
                  (não de uma contraparte): a regra tende a alcançar lançamentos de origens
                  diferentes. Confira o alcance abaixo — se for o que você quer, siga.
                </span>
              </p>
            )}

            {/* Aviso (§47): origem = destino NÃO neutraliza — o lançamento vira RECEITA. */}
            {mesmaContaDaTransferencia && (
              <p className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-300">
                <Icon name="info" size={14} className="mt-0.5 shrink-0" />
                <span>
                  A conta de <strong>destino é a MESMA de origem</strong>: cada lançamento vira um{' '}
                  <strong>crédito sem contrapartida</strong> — conta como <strong>receita</strong> e soma
                  no Saldo (não é neutro). Para o dinheiro apenas mudar de lugar, escolha uma conta de
                  destino <strong>diferente</strong>.
                </span>
              </p>
            )}

            {alcance && (
              <p className="text-xs text-gray-600 dark:text-gray-300">
                <strong>Alcance:</strong> pega {alcance.total} lançamento(s) já existente(s)
                {alcance.total > 0 &&
                  ` (${[
                    alcance.despesas > 0 ? `${alcance.despesas} despesa(s)` : '',
                    alcance.receitas > 0 ? `${alcance.receitas} receita(s)` : '',
                    alcance.transferencias > 0
                      ? `${alcance.transferencias} transferência(s)`
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')})`}
                .
                {alcance.nomes.length > 0 && (
                  <span className="block text-gray-400">Ex.: {alcance.nomes.join(' · ')}</span>
                )}
              </p>
            )}

            <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
              <input
                type="checkbox"
                checked={aplicarAnteriores}
                onChange={(e) => setAplicarAnteriores(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
              />
              {ehTransferencia
                ? 'Aplicar também aos lançamentos anteriores que casarem — o tipo, a conta de origem e a de destino são convertidos e o saldo é atualizado (não mexe no que você ajustou à mão).'
                : 'Aplicar também aos lançamentos anteriores que casarem (não sobrescreve categorias definidas à mão).'}
            </label>
          </div>
        )}

        {!ehTransferencia && !form.categoryId && (
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Escolha a categoria do lançamento para poder torná-la permanente.
          </p>
        )}
      </div>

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
          {isImported(editing) && (
            <>
              <p>
                <strong>Valor e data importados:</strong> {formatCurrency(editing.amount)} em{' '}
                {editing.date}
                {editing.userEdited && (
                  <>
                    {' '}— <em>você assumiu este lançamento; o vínculo com a importação continua</em>
                  </>
                )}
              </p>
              {editing.originalAccountId && (
                <p>
                  <strong>Conta de origem original (import):</strong>{' '}
                  {nomeDaConta(editing.originalAccountId)}
                  {editing.accountId !== editing.originalAccountId && (
                    <>
                      {' '}— <em>você moveu para {nomeDaConta(editing.accountId)}</em>
                    </>
                  )}
                </p>
              )}
            </>
          )}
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
            tocados: valor, data e cartão continuam como o extrato registrou.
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
                <strong>Resetar</strong> devolve o título original. Valor, data e cartão não mudam
                (são fatos do extrato); o tipo e a conta de origem são a sua organização.
              </p>
            </details>
          )}
        </div>
      )}
    </FormModal>
  );
};
// 🎨 [FIM: COMPONENTE - TRANSACTIONFORMMODAL - TRANSACTION FORM MODAL]

// 🎨 [FIM: COMPONENTE - TRANSACTIONFORMMODAL]
