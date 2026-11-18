// 🎨 [INÍCIO: COMPONENTE - LISTFILTERBAR]
import type { ReactNode } from 'react';
import { Button } from '../ui/Button.tsx';
import { SegmentedControl } from '../ui/SegmentedControl.tsx';
import type { SegmentedOption } from '../ui/SegmentedControl.tsx';
import { Icon } from '../../lib/icons.tsx';

/**
 * Classe única dos campos da barra (select de mês e busca).
 * Antes cada tela repetia a mesma string (e divergia: `w-56` x `w-52`) — agora tem UM dono.
 */
export const FILTER_INPUT_CLASS =
  'px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 outline-none';

// 🎨 [INÍCIO: COMPONENTE - LISTFILTERBAR - LIST FILTER BAR PROPS]
export interface ListFilterBarProps<T extends string = string> {
  /** Linha de contagem à esquerda (ex.: "12 lançamentos em Setembro 2026"). */
  summary?: ReactNode;
  /** Abas opcionais (ex.: Todas | Fixas | Variáveis). */
  tabs?: {
    options: SegmentedOption<T>[];
    value: T;
    onChange: (value: T) => void;
    ariaLabel?: string;
  };
  /** Seletor de mês (`YYYY-MM`). */
  month?: {
    options: string[];
    value: string;
    onChange: (value: string) => void;
    formatLabel: (month: string) => string;
  };
  /** Campo de busca por texto. */
  search?: {
    value: string;
    onChange: (value: string) => void;
    placeholder: string;
    className?: string;
  };
  /**
   * Controles ESPECÍFICOS da tela (período, conta, tipo, faixa, ordem...) numa segunda linha.
   * Existe para a Conciliação usar a MESMA barra das demais seções sem inventar um grid próprio:
   * o que é comum (abas, resumo, busca) fica na régua única; o que é dela vem por aqui.
   */
  extra?: ReactNode;
  /** Exportação (CSV) — o botão desabilita quando não há o que exportar. */
  onExport?: () => void;
  exportDisabled?: boolean;
}
// 🎨 [FIM: COMPONENTE - LISTFILTERBAR - LIST FILTER BAR PROPS]

/**
 * Barra de filtros PADRONIZADA das telas operacionais (Contas, Despesas, Receitas).
 *
 * Reúne as quatro dimensões de filtragem — abas, mês, busca por texto e exportar — num único
 * componente. Sem ele, cada tela repetia o markup e divergia em detalhes (`lg:` x `sm:`, largura do
 * campo, `inputClass` local). As telas passam a ter a MESMA barra; só mudam as opções que enviam.
 */
// 🎨 [INÍCIO: COMPONENTE - LISTFILTERBAR - LIST FILTER BAR]
export function ListFilterBar<T extends string>({
  summary,
  tabs,
  month,
  search,
  extra,
  onExport,
  exportDisabled,
}: ListFilterBarProps<T>) {
  const temControles = Boolean(month || search || onExport);

  /**
   * `flex-wrap`: quando não cabe tudo numa linha (ex.: as 6 abas de tipo de conta na coluna dos
   * filtros, que fica ao lado de uma sidebar de 224px), a barra QUEBRA em vez de estourar a largura
   * e sobrepor/espremer os textos e botões — era o defeito relatado.
   */
  return (
    <div className="flex flex-wrap items-center gap-3">
      {tabs && (
        /* `overflow-x-auto` + `w-max`: com muitas abas a barra ROLA na horizontal; os rótulos nunca
         * encolhem nem vazam por cima dos controles ao lado. */
        <div className="min-w-0 max-w-full overflow-x-auto pb-0.5">
          <SegmentedControl
            ariaLabel={tabs.ariaLabel}
            options={tabs.options}
            value={tabs.value}
            onChange={tabs.onChange}
            size="sm"
            className="w-max"
          />
        </div>
      )}

      {summary && <div className="text-sm text-gray-500 dark:text-gray-400">{summary}</div>}

      {temControles && (
        <div className="flex w-full flex-col gap-2 sm:ml-auto sm:w-auto sm:flex-row sm:items-center">
          {month && month.options.length > 0 && (
            <select
              value={month.value}
              onChange={(e) => month.onChange(e.target.value)}
              className={`${FILTER_INPUT_CLASS} w-full sm:w-auto`}
            >
              {month.options.map((m) => (
                <option key={m} value={m}>
                  {month.formatLabel(m)}
                </option>
              ))}
            </select>
          )}
          {search && (
            <input
              type="text"
              value={search.value}
              onChange={(e) => search.onChange(e.target.value)}
              placeholder={search.placeholder}
              className={`${FILTER_INPUT_CLASS} w-full sm:w-56 ${search.className ?? ''}`}
            />
          )}
          {onExport && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onExport}
              disabled={exportDisabled}
              className="w-full shrink-0 whitespace-nowrap sm:w-auto"
            >
              <Icon name="download" size={14} /> Exportar
            </Button>
          )}
        </div>
      )}

      {/* `w-full`: os controles específicos quebram para a linha de baixo sem espremer os comuns. */}
      {extra && <div className="flex w-full flex-wrap items-center gap-2">{extra}</div>}
    </div>
  );
}
// 🎨 [FIM: COMPONENTE - LISTFILTERBAR - LIST FILTER BAR]
// 🎨 [FIM: COMPONENTE - LISTFILTERBAR]
