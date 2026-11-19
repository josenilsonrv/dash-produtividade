// 🎨 [INÍCIO: COMPONENTE - CONCILIATION FORMMODAL]
import { useEffect, useMemo, useState } from 'react';
import { FormModal } from '../ui/FormModal.tsx';
import { Icon } from '../../lib/icons.tsx';
import {
  ROTULO_DO_FATOR,
  fatorPreferencial,
  fatoresDaSelecao,
  validarChaveDaRegra,
} from '../../lib/categorizer.ts';
import type { AlcanceDaRegra } from '../../lib/categorizer.ts';
import { fetchRulePreview } from '../../services/categoryRules.ts';
import {
  TIPOS_DA_TRIAGEM,
  classeDoValor,
  ehMovimentacaoPropria,
  problemaDaResolucao,
  resolucaoInicialDoItem,
  semanticaDoTipo,
  textoDoValor,
  tipoDoServidor,
} from '../../lib/conciliacao.ts';
import type { ResolucaoDoItem, TipoDaResolucao } from '../../lib/conciliacao.ts';
import type { ItemDaConciliacao } from '../../services/conciliation.ts';
import type { Account, Category, Counterparty } from '../../types/index.ts';

/**
 * MODAL ÚNICO da Conciliação (§44): resolve TUDO na Triagem — o que o lançamento é, as pontas (ou a
 * conta), a categoria e a permanência (§45) — em UMA decisão, sem outras seções.
 *
 * Resgate/Aplicação com as DUAS pontas na MESMA conta são permitidos: a movimentação fica NEUTRA
 * (não soma no saldo nem entra em Receitas/Despesas) — decisão registrada no §47/§45.
 */
// 🎨 [INÍCIO: COMPONENTE - CONCILIATION FORMMODAL - PROPS]
export interface PermanenciaDaConciliacao {
  /** Criar a regra que as próximas importações de mesmo nome já herdam. */
  ativa: boolean;
  /** Aplicar a regra TAMBÉM aos lançamentos já existentes de mesmo nome (`applyNow`). */
  aplicarAgora: boolean;
  /**
   * REPLICAR a decisão nos lançamentos JÁ existentes de mesmo nome, sem criar regra para o futuro.
   *
   * Cobre TUDO o que a modal edita — inclusive a CONTA de receita/despesa e o "sem categoria", que
   * a regra normal não replica. É independente de `ativa`: "permanente" é só para as próximas
   * importações; esta opção é o histórico deste workspace.
   */
  aplicarSemelhantes: boolean;
}

export interface ConciliationFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** O item (linha) ou a seleção do LOTE — a decisão vale para todos. */
  itens: ItemDaConciliacao[];
  accounts: Account[];
  categories: Category[];
  workspaceId: string;
  ocupado?: boolean;
  formatCurrency?: (valor: number) => string;
  formatDate?: (data: string) => string;
  onConfirm: (resolucao: ResolucaoDoItem, permanencia: PermanenciaDaConciliacao) => void;
  /** "Descartar" — só no item único (não deveria existir no extrato). */
  onDiscard?: () => void;
}
// 🎨 [FIM: COMPONENTE - CONCILIATION FORMMODAL - PROPS]

/** Fator da regra: a contraparte quando existe; senão a DESCRIÇÃO (`unknown`). */
function fatorDaRegra(item: ItemDaConciliacao): Counterparty | undefined {
  const fator = fatorPreferencial(item.counterparties);
  if (fator) return fator;
  const descricao = String(item.originalDescription || item.description || '').trim();
  return descricao ? { kind: 'unknown', name: descricao, source: '', confidence: 'low' } : undefined;
}

/** Rótulo das duas pontas muda com a SEMÂNTICA escolhida. */
// 🎨 [INÍCIO: COMPONENTE - CONCILIATION FORMMODAL - ROTULOS DAS PONTAS]
const ROTULOS_DAS_PONTAS: Record<
  TipoDaResolucao,
  { origem: string; destino: string; dica?: string }
> = {
  income: { origem: '', destino: '' },
  expense: { origem: '', destino: '' },
  transfer: { origem: 'Origem (sai)', destino: 'Destino (entra)' },
  resgate: {
    origem: 'Resgatar de (investimento/pote)',
    destino: 'Para (conta que recebe)',
    dica: 'Resgate: o dinheiro SAIA do investimento/pote e ENTRA na conta.',
  },
  aplicacao: {
    origem: 'Aplicar de (conta)',
    destino: 'Em (investimento/pote)',
    dica: 'Aplicação: o dinheiro SAIA da conta e ENTRA no investimento/pote.',
  },
};
// 🎨 [FIM: COMPONENTE - CONCILIATION FORMMODAL - ROTULOS DAS PONTAS]

/** Campo padrão da modal (mesma aparência dos seletores das outras telas). */
const CLASSE_CAMPO =
  'w-full px-3 py-2 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent';

// 🎨 [INÍCIO: COMPONENTE - CONCILIATION FORMMODAL - MODAL]
export const ConciliationFormModal: React.FC<ConciliationFormModalProps> = ({
  isOpen,
  onClose,
  itens,
  accounts,
  categories,
  workspaceId,
  ocupado = false,
  formatCurrency = (valor) => String(valor),
  formatDate = (data) => data,
  onConfirm,
  onDiscard,
}) => {
  /*
   * O estado nasce do primeiro item (etapa/sinal/categoria já conhecidos). O PAI troca a `key` do
   * componente ao abrir outra linha/seleção — por isso não há efeito de reset aqui (evita apagar o
   * que o usuário digitou a cada render do pai). A modal pode estar MONTADA e fechada (sem itens):
   * nesse caso o estado inicial é vazio, nunca um `undefined` lido como lançamento.
   */
  const [resolucao, setResolucao] = useState<ResolucaoDoItem>(() =>
    itens[0]
      ? resolucaoInicialDoItem(itens[0], accounts)
      : { tipo: '', accountId: '', toAccountId: '', categoryId: '' },
  );
  const [permanente, setPermanente] = useState(false);
  const [aplicarAgora, setAplicarAgora] = useState(true);
  const [alcance, setAlcance] = useState<AlcanceDaRegra | null>(null);
  /** Replicação para os JÁ existentes (independe da regra permanente). */
  const [aplicarSemelhantes, setAplicarSemelhantes] = useState(false);
  const [alcanceSemelhantes, setAlcanceSemelhantes] = useState<AlcanceDaRegra | null>(null);

  const item = itens[0];
  const unico = itens.length === 1;
  const movimentacao = ehMovimentacaoPropria(resolucao.tipo);
  const neutra = Boolean(semanticaDoTipo(resolucao.tipo));
  const mesmaConta =
    movimentacao && Boolean(resolucao.accountId) && resolucao.accountId === resolucao.toAccountId;
  const problema = problemaDaResolucao(resolucao);

  /** Categorias válidas para o tipo escolhido (mesma régua do formulário de lançamento). */
  const categoriasDoTipo = useMemo(() => {
    if (movimentacao || !resolucao.tipo) return [];
    const alvo = tipoDoServidor(resolucao.tipo);
    return categories.filter((categoria) => categoria.type === alvo || categoria.type === 'both');
  }, [categories, movimentacao, resolucao.tipo]);

  /** Fatores distintos da seleção: a permanência cria UMA regra por estabelecimento/descrição. */
  const fatores = useMemo(() => fatoresDaSelecao(itens, fatorDaRegra), [itens]);
  const fatoresValidos = useMemo(
    () => fatores.filter(({ fator }) => !validarChaveDaRegra(fator.name)),
    [fatores],
  );
  const fatorUnico = fatoresValidos.length === 1 ? fatoresValidos[0].fator : undefined;
  const rotuloDosFatores =
    fatoresValidos.length === 1
      ? ` (${ROTULO_DO_FATOR[fatoresValidos[0].fator.kind]}: ${fatoresValidos[0].fator.name})`
      : fatoresValidos.length > 1
        ? ` (${fatoresValidos.length} estabelecimentos/descrições)`
        : '';
  /** Receita/despesa só viram regra com CATEGORIA (o servidor exige `categoryId`, §45). */
  const exigeCategoria = !movimentacao && Boolean(resolucao.tipo);
  const faltaCategoriaParaPermanecer = exigeCategoria && !resolucao.categoryId;
  /*
   * A MARCAÇÃO não depende de tipo/categoria: a decisão pode ser montada em qualquer ordem. O que
   * depende é a GRAVAÇÃO — `permanenteAtiva` exige a categoria em receita/despesa (o servidor não
   * aceita regra de categoria sem `categoryId`, §45). Sem a nomenclatura (`podePermanente`), não há
   * regra possível e aí sim o checkbox fica desabilitado.
   */
  const podePermanente = fatoresValidos.length > 0;
  const permanenteMarcada = permanente && podePermanente;
  const permanenteAtiva = permanenteMarcada && !faltaCategoriaParaPermanecer;
  /**
   * REPLICAÇÃO para os JÁ existentes: NÃO exige categoria (o servidor conclui com "sem
   * categoria") e vale para o histórico do workspace — independente de "Tornar permanente".
   */
  const podeSemelhantes = fatoresValidos.length > 0;
  const semelhantesAtivo = aplicarSemelhantes && podeSemelhantes;
  const erroDaChave = fatores
    .map(({ fator }) => validarChaveDaRegra(fator.name))
    .find((erro) => Boolean(erro));

  /** ALCANCE da regra (prévia do servidor): quantos lançamentos já existentes ela pegaria. */
  // 🎨 [INÍCIO: COMPONENTE - CONCILIATION FORMMODAL - ALCANCE]
  useEffect(() => {
    if (!permanenteAtiva || !fatorUnico || !resolucao.tipo) {
      setAlcance(null);
      return;
    }
    let ativo = true;
    fetchRulePreview(
      workspaceId,
      fatorUnico.name,
      tipoDoServidor(resolucao.tipo) === 'transfer' ? 'transfer' : tipoDoServidor(resolucao.tipo),
    )
      .then((resultado) => {
        if (ativo) setAlcance(resultado);
      })
      .catch(() => {});
    return () => {
      ativo = false;
    };
  }, [permanenteAtiva, fatorUnico, resolucao.tipo, workspaceId]);
  // 🎨 [FIM: COMPONENTE - CONCILIATION FORMMODAL - ALCANCE]

  /** PRÉVIA da replicação: quantos lançamentos de mesmo nome existem (TODOS os tipos). */
  // 🎨 [INÍCIO: COMPONENTE - CONCILIATION FORMMODAL - ALCANCE SEMELHANTES]
  useEffect(() => {
    if (!semelhantesAtivo || !fatorUnico || !resolucao.tipo) {
      setAlcanceSemelhantes(null);
      return;
    }
    let ativo = true;
    // `both`: a nomenclatura é o NOME — o histórico pode ter linhas de tipos diferentes antes
    // da decisão (é justamente a conversão que o usuário está pedindo).
    fetchRulePreview(workspaceId, fatorUnico.name, 'both')
      .then((resultado) => {
        if (ativo) setAlcanceSemelhantes(resultado);
      })
      .catch(() => {});
    return () => {
      ativo = false;
    };
  }, [semelhantesAtivo, fatorUnico, resolucao.tipo, workspaceId]);
  // 🎨 [FIM: COMPONENTE - CONCILIATION FORMMODAL - ALCANCE SEMELHANTES]

  const titulo = unico
    ? 'Conciliar lançamento'
    : `Conciliar ${itens.length} lançamentos`;

  if (!item) return null;

  const confirmar = () => {
    if (problema || ocupado) return;
    onConfirm(
      { ...resolucao, semCategoria: exigeCategoria && !resolucao.categoryId },
      {
        ativa: permanenteAtiva,
        // A replicação acima já cobre os existentes; a regra fica só com o futuro (`applyNow:false`).
        aplicarAgora: permanenteAtiva && aplicarAgora && !semelhantesAtivo,
        aplicarSemelhantes: semelhantesAtivo,
      },
    );
  };

  const inverterPontas = () =>
    setResolucao((atual) => ({
      ...atual,
      accountId: atual.toAccountId,
      toAccountId: atual.accountId,
    }));

  const contaConhecida = accounts.find((conta) => conta.id === (item.accountId || item.toAccountId));
  const rotulos = movimentacao ? ROTULOS_DAS_PONTAS[resolucao.tipo as TipoDaResolucao] : null;

  return (
    <FormModal
      isOpen={isOpen}
      onClose={onClose}
      title={titulo}
      size="lg"
      onSubmit={confirmar}
      submitLabel="Conciliar"
      submitting={ocupado}
      canSubmit={!problema}
      onDelete={unico ? onDiscard : undefined}
      deleteLabel="Descartar"
    >
      {/* 🎨 [INÍCIO: COMPONENTE - CONCILIATION FORMMODAL - RESUMO] */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 px-3 py-2.5">
        <div className="min-w-0">
          <p
            className="text-sm font-medium text-gray-900 dark:text-white truncate"
            title={item.description}
          >
            {unico ? item.description : `${itens.length} lançamentos selecionados`}
          </p>
          <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
            {unico
              ? `${formatDate(item.date)} • ${contaConhecida?.name ?? 'conta removida'}`
              : 'A mesma definição vale para todos — a regra permanente é criada por estabelecimento/descrição.'}
          </p>
        </div>
        {unico && (
          <span className={`text-sm font-semibold tabular-nums ${classeDoValor(item)}`}>
            {textoDoValor(item, formatCurrency)}
          </span>
        )}
      </div>
      {/* 🎨 [FIM: COMPONENTE - CONCILIATION FORMMODAL - RESUMO] */}

      {/* 🎨 [INÍCIO: COMPONENTE - CONCILIATION FORMMODAL - TIPO] */}
      <div className="space-y-2">
        <p className="text-sm font-medium text-gray-900 dark:text-white">
          O que este lançamento é?
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {TIPOS_DA_TRIAGEM.map((opcao) => {
            const ativa = resolucao.tipo === opcao.valor;
            return (
              <button
                key={opcao.valor}
                type="button"
                aria-pressed={ativa}
                onClick={() =>
                  setResolucao((atual) => ({ ...atual, tipo: opcao.valor }))
                }
                className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                  ativa
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-200'
                    : 'border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:border-gray-300 dark:hover:border-gray-600'
                }`}
              >
                <Icon name={opcao.icone} size={16} className="mt-0.5 shrink-0" />
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{opcao.rotulo}</span>
                  <span className="block text-[11px] text-gray-500 dark:text-gray-400">
                    {opcao.descricao}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {/* 🎨 [FIM: COMPONENTE - CONCILIATION FORMMODAL - TIPO] */}

      {/* 🎨 [INÍCIO: COMPONENTE - CONCILIATION FORMMODAL - CONTA E CATEGORIA] */}
      {resolucao.tipo && !movimentacao && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="block text-xs font-medium text-gray-600 dark:text-gray-300">
              {resolucao.tipo === 'income'
                ? 'Conta onde o dinheiro entrou'
                : 'Conta de onde o dinheiro saiu'}
            </span>
            <select
              className={CLASSE_CAMPO}
              value={resolucao.accountId}
              onChange={(evento) =>
                setResolucao((atual) => ({ ...atual, accountId: evento.target.value }))
              }
              aria-label="Conta do lançamento"
            >
              <option value="">Escolha a conta…</option>
              {accounts.map((conta) => (
                <option key={conta.id} value={conta.id}>
                  {conta.name}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="block text-xs font-medium text-gray-600 dark:text-gray-300">
              Categoria
            </span>
            <select
              className={CLASSE_CAMPO}
              value={resolucao.categoryId}
              onChange={(evento) =>
                setResolucao((atual) => ({ ...atual, categoryId: evento.target.value }))
              }
              aria-label="Categoria do lançamento"
            >
              <option value="">Sem categoria (concluir assim)</option>
              {categoriasDoTipo.map((categoria) => (
                <option key={categoria.id} value={categoria.id}>
                  {categoria.name}
                </option>
              ))}
            </select>
          </label>
          {!resolucao.categoryId && (
            <p className="sm:col-span-2 text-xs text-gray-500 dark:text-gray-400">
              Sem categoria o lançamento conclui e continua visível em Transações (“Não categorizadas”)
              para ser classificado depois. A regra permanente exige uma categoria.
            </p>
          )}
        </div>
      )}
      {/* 🎨 [FIM: COMPONENTE - CONCILIATION FORMMODAL - CONTA E CATEGORIA] */}

      {/* 🎨 [INÍCIO: COMPONENTE - CONCILIATION FORMMODAL - PONTAS] */}
      {movimentacao && rotulos && (
        <div className="space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-end gap-2">
            <label className="space-y-1">
              <span className="block text-xs font-medium text-gray-600 dark:text-gray-300">
                {rotulos.origem}
              </span>
              <select
                className={CLASSE_CAMPO}
                value={resolucao.accountId}
                onChange={(evento) =>
                  setResolucao((atual) => ({ ...atual, accountId: evento.target.value }))
                }
                aria-label="Conta de origem"
              >
                <option value="">Escolha a conta…</option>
                {accounts.map((conta) => (
                  <option key={conta.id} value={conta.id}>
                    {conta.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={inverterPontas}
              title="Inverter as pontas"
              aria-label="Inverter as pontas"
              className="self-end mb-0.5 p-2 rounded-lg border border-gray-200 dark:border-gray-600 text-gray-500 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/50"
            >
              <Icon name="switch" size={16} />
            </button>
            <label className="space-y-1">
              <span className="block text-xs font-medium text-gray-600 dark:text-gray-300">
                {rotulos.destino}
              </span>
              <select
                className={CLASSE_CAMPO}
                value={resolucao.toAccountId}
                onChange={(evento) =>
                  setResolucao((atual) => ({ ...atual, toAccountId: evento.target.value }))
                }
                aria-label="Conta de destino"
              >
                <option value="">Escolha a conta…</option>
                {accounts.map((conta) => (
                  <option key={conta.id} value={conta.id}>
                    {conta.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {rotulos.dica && (
            <p className="text-xs text-gray-500 dark:text-gray-400">{rotulos.dica}</p>
          )}
          {mesmaConta && (
            <p
              className={`text-xs ${
                neutra
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : 'text-amber-700 dark:text-amber-300'
              }`}
            >
              {neutra
                ? 'Mesma conta nas duas pontas: movimentação NEUTRA — não soma no saldo nem entra em Receitas/Despesas.'
                : 'Para a MESMA conta, marque Resgate ou Aplicação (a transferência comum vira receita, §47).'}
            </p>
          )}
        </div>
      )}
      {/* 🎨 [FIM: COMPONENTE - CONCILIATION FORMMODAL - PONTAS] */}

      {/* 🎨 [INÍCIO: COMPONENTE - CONCILIATION FORMMODAL - PERMANENCIA] */}
      <div className="space-y-2 rounded-xl border border-gray-200 dark:border-gray-700 p-3">
        <label
          className={`flex items-start gap-2 ${podePermanente ? 'cursor-pointer' : 'opacity-70'}`}
          title={
            erroDaChave ??
            (faltaCategoriaParaPermanecer
              ? 'A regra permanente será criada quando você escolher uma categoria'
              : 'Criar a regra que as próximas importações de mesmo nome já herdam')
          }
        >
          <input
            type="checkbox"
            className="w-4 h-4 mt-0.5 rounded border-gray-400 text-indigo-600 focus:ring-2 focus:ring-indigo-500"
            checked={permanenteMarcada}
            disabled={!podePermanente}
            onChange={(evento) => setPermanente(evento.target.checked)}
          />
          <span className="text-sm text-gray-700 dark:text-gray-200">
            Tornar permanente{rotuloDosFatores}
            <span className="block text-[11px] text-gray-500 dark:text-gray-400">
              As próximas importações com este nome já entram com estas definições.
            </span>
          </span>
        </label>

        {!podePermanente && (
          <p className="text-xs text-amber-700 dark:text-amber-300">
            {erroDaChave ?? 'Sem contraparte/descrição para criar a regra.'}
          </p>
        )}
        {podePermanente && faltaCategoriaParaPermanecer && (
          <p className="text-xs text-amber-700 dark:text-amber-300">
            A regra permanente só será criada quando você escolher uma categoria acima
            (receita/despesa).
          </p>
        )}

        {permanenteMarcada && !semelhantesAtivo && (
          <label className="flex items-start gap-2 pl-6 cursor-pointer">
            <input
              type="checkbox"
              className="w-4 h-4 mt-0.5 rounded border-gray-400 text-indigo-600 focus:ring-2 focus:ring-indigo-500"
              checked={aplicarAgora}
              onChange={(evento) => setAplicarAgora(evento.target.checked)}
            />
            <span className="text-sm text-gray-700 dark:text-gray-200">
              Aplicar também aos lançamentos já existentes
              {alcance ? ` (${alcance.total})` : ''}
              <span className="block text-[11px] text-gray-500 dark:text-gray-400">
                O servidor reaplica a regra e reacerta o saldo; o que você editou é respeitado.
              </span>
            </span>
          </label>
        )}

        {permanenteMarcada && semelhantesAtivo && (
          <p className="text-[11px] text-gray-500 dark:text-gray-400 pl-6">
            A replicação abaixo já aplica estas definições aos lançamentos existentes; a regra
            permanente fica só para as próximas importações.
          </p>
        )}

        {permanenteMarcada && mesmaConta && neutra && (
          <p className="text-xs text-emerald-700 dark:text-emerald-300">
            A regra mantém a movimentação NEUTRA nas próximas importações (mesma conta).
          </p>
        )}
        {permanenteMarcada && mesmaConta && !neutra && (
          <p className="text-xs text-amber-700 dark:text-amber-300">
            Com a mesma conta, a regra de transferência comum gera RECEITA (§47). Marque Resgate ou
            Aplicação para manter neutro.
          </p>
        )}
      </div>
      {/* 🎨 [FIM: COMPONENTE - CONCILIATION FORMMODAL - PERMANENCIA] */}

      {/* 🎨 [INÍCIO: COMPONENTE - CONCILIATION FORMMODAL - SEMELHANTES] */}
      <div className="space-y-2 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/60 dark:bg-indigo-900/20 p-3">
        <label
          className={`flex items-start gap-2 ${podeSemelhantes ? 'cursor-pointer' : 'opacity-70'}`}
          title={
            podeSemelhantes
              ? 'Replicar esta decisão nos lançamentos já existentes de mesmo nome'
              : 'Sem contraparte/descrição para identificar a nomenclatura.'
          }
        >
          <input
            type="checkbox"
            className="w-4 h-4 mt-0.5 rounded border-gray-400 text-indigo-600 focus:ring-2 focus:ring-indigo-500"
            checked={semelhantesAtivo}
            disabled={!podeSemelhantes}
            onChange={(evento) => setAplicarSemelhantes(evento.target.checked)}
          />
          <span className="text-sm text-gray-700 dark:text-gray-200">
            Aplicar estas alterações aos lançamentos de mesmo nome
            {fatorUnico && alcanceSemelhantes ? ` (${alcanceSemelhantes.total})` : ''}
            <span className="block text-[11px] text-gray-500 dark:text-gray-400">
              Vale para os já existentes neste workspace — inclusive concluídos. O que você editou à
              mão é respeitado.
            </span>
          </span>
        </label>
        {semelhantesAtivo && alcanceSemelhantes && (
          <p className="text-[11px] text-gray-600 dark:text-gray-300">
            Encontrados: {alcanceSemelhantes.total} lançamento(s)
            {alcanceSemelhantes.despesas ? ` · ${alcanceSemelhantes.despesas} despesa(s)` : ''}
            {alcanceSemelhantes.receitas ? ` · ${alcanceSemelhantes.receitas} receita(s)` : ''}
            {alcanceSemelhantes.transferencias
              ? ` · ${alcanceSemelhantes.transferencias} transferência(s)`
              : ''}
            .
          </p>
        )}
        {fatoresValidos.length > 1 && (
          <p className="text-[11px] text-gray-500 dark:text-gray-400">
            A replicação vale para os {fatoresValidos.length} estabelecimentos/descrições
            selecionados.
          </p>
        )}
        {!podeSemelhantes && (
          <p className="text-xs text-amber-700 dark:text-amber-300">
            {erroDaChave ?? 'Sem contraparte/descrição para identificar a nomenclatura.'}
          </p>
        )}
      </div>
      {/* 🎨 [FIM: COMPONENTE - CONCILIATION FORMMODAL - SEMELHANTES] */}

      {resolucao.tipo && problema && (
        <p className="text-xs text-amber-700 dark:text-amber-300">{problema}</p>
      )}
    </FormModal>
  );
};
// 🎨 [FIM: COMPONENTE - CONCILIATION FORMMODAL - MODAL]
// 🎨 [FIM: COMPONENTE - CONCILIATION FORMMODAL]