import { useState } from 'react';
import { Icon } from '../../lib/icons.tsx';
import type { CandidatoIgnorado } from '../../services/importPdf.ts';

/**
 * PRÉVIA do que o servidor leu do arquivo (§T2/§T5).
 *
 * Antes a tela mostrava números que NÃO correspondiam à tabela: os cartões contavam as linhas
 * extraídas e a "estimativa de duplicadas", o aviso contava as linhas IGNORADAS pelo servidor
 * (outra semântica) e a tabela renderizava no máximo 50 linhas — era impossível conferir o
 * resultado. Agora:
 *
 * - as três ORIGENS aparecem separadas: lidas, fora da tabela (ruído do documento) e não
 *   reconhecidas (o que exige conferência);
 * - a tabela mostra TODAS as linhas lidas (com rolagem);
 * - o detalhamento diz, agora sim, o que ficou de fora e POR QUÊ.
 *
 * Componente de APRESENTAÇÃO: recebe tudo por props para poder ser testado sem DOM.
 */
export interface LinhaDaPreviaVisivel {
  date: string;
  description: string;
  amount: number;
  type: 'income' | 'expense';
}

export interface PreviaDoLoteProps {
  linhas: LinhaDaPreviaVisivel[];
  /** Estimativa de duplicadas (a decisão final é do SERVIDOR). */
  duplicadas: number;
  foraDaTabela: number;
  naoReconhecidas: number;
  motivos: Record<string, number>;
  ignorados: CandidatoIgnorado[];
  formatCurrency: (valor: number) => string;
  /** Presente quando o arquivo é PDF de extrato (abre o configurador de estrutura). */
  onConfigurarEstrutura?: () => void;
}

/** Tradução do motivo técnico para o que o usuário precisa saber. */
export const ROTULO_DO_MOTIVO: Record<string, string> = {
  REPEATED_HEADER: 'Cabeçalho repetido de outra página',
  SUMMARY_OR_FOOTER: 'Resumo, saldo ou rodapé',
  NOT_A_TRANSACTION_VALUE: 'Valor que não é movimentação',
  WITHOUT_DATE: 'Sem data reconhecível',
  VALUE_IN_DESCRIPTION: 'Valor caindo no meio da descrição',
  USER_MARKED_AS_IGNORE: 'Coluna marcada como ignorar',
  ROW_FALLBACK_COLUMN: 'Valor lido numa coluna alternativa',
  ROW_NOT_SPLIT: 'Linha com duas movimentações que não deu para separar',
};

/** Rótulo legível de um motivo — inclusive os `IGNORED/<CLASSIFICAÇÃO>` do servidor. */
export function rotuloDoMotivo(motivo: string): string {
  if (ROTULO_DO_MOTIVO[motivo]) return ROTULO_DO_MOTIVO[motivo];
  if (motivo.startsWith('IGNORED/')) {
    return `Coluna ignorada na extração (${motivo.slice('IGNORED/'.length).toLowerCase()})`;
  }
  return motivo || 'Motivo não informado';
}

const Cartao: React.FC<{ rotulo: string; valor: number; tom: string }> = ({
  rotulo,
  valor,
  tom,
}) => (
  <div className={`p-3 rounded-xl text-center ${tom}`}>
    <p className="text-xs">{rotulo}</p>
    <p className="text-lg font-bold">{valor}</p>
  </div>
);

/**
 * Quantas linhas a lista desenha de uma vez.
 *
 * Extrato de MILHARES de movimentações: renderizar 5.000 linhas de uma vez trava a janela. O
 * limite é de RENDERIZAÇÃO, não de dado — a contagem total continua na tela e "Mostrar mais"
 * libera o resto, sem esconder nada em silêncio (o defeito antigo era o corte fixo em 50, que
 * mentia sobre o que existia).
 */
const LIMITE_VISIVEL = 200;

export const PreviaDoLote: React.FC<PreviaDoLoteProps> = ({
  linhas,
  duplicadas,
  foraDaTabela,
  naoReconhecidas,
  motivos,
  ignorados,
  formatCurrency,
  onConfigurarEstrutura,
}) => {
  const [mostrarFora, setMostrarFora] = useState(false);
  const [janela, setJanela] = useState(LIMITE_VISIVEL);
  const visiveis = linhas.slice(0, janela);
  const totalDeFora = foraDaTabela + naoReconhecidas;
  const motivosOrdenados = Object.entries(motivos).sort(([, a], [, b]) => b - a);

  return (
    <div className="space-y-4">
      {/* As três ORIGENS, com o significado de cada uma — nunca somadas numa frase só. */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Cartao
          rotulo="Movimentações lidas"
          valor={linhas.length}
          tom="bg-gray-50 dark:bg-gray-700/50 text-gray-900 dark:text-white"
        />
        <Cartao
          rotulo="Fora da tabela (resumo/rodapé)"
          valor={foraDaTabela}
          tom="bg-sky-50 dark:bg-sky-900/20 text-sky-700 dark:text-sky-300"
        />
        <Cartao
          rotulo="Não reconhecidas (sem data/valor)"
          valor={naoReconhecidas}
          tom="bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300"
        />
      </div>

      <p className="text-sm text-gray-600 dark:text-gray-300">
        Serão importadas{' '}
        <span className="font-semibold text-gray-900 dark:text-white">
          {linhas.length - duplicadas}
        </span>{' '}
        de {linhas.length} lidas — {duplicadas} já existem (estimativa; a decisão final é do
        servidor).
      </p>

      {totalDeFora > 0 && (
        <div className="flex items-start gap-2 p-3 rounded-xl bg-sky-50 dark:bg-sky-900/20 text-sky-700 dark:text-sky-300 text-sm">
          <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
          <div className="space-y-1">
            <p>
              {totalDeFora} linha(s) não entraram:{' '}
              <span className="font-medium">{foraDaTabela}</span> fora da tabela (resumo, cabeçalho
              repetido ou rodapé) e <span className="font-medium">{naoReconhecidas}</span> sem data
              ou valor reconhecível.
            </p>
            <div className="flex flex-wrap gap-3">
              {ignorados.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMostrarFora((valor) => !valor)}
                  className="font-medium underline underline-offset-2"
                >
                  Ver o que ficou de fora
                </button>
              )}
              {onConfigurarEstrutura && (
                <button
                  type="button"
                  onClick={onConfigurarEstrutura}
                  className="font-medium underline underline-offset-2"
                >
                  Escolher colunas
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {mostrarFora && (
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 p-3 space-y-2">
          {motivosOrdenados.length > 0 && (
            <ul className="space-y-1">
              {motivosOrdenados.map(([motivo, quantidade]) => (
                <li key={motivo} className="text-xs text-gray-600 dark:text-gray-300">
                  <span className="font-medium">{quantidade}x</span> {rotuloDoMotivo(motivo)}
                </li>
              ))}
            </ul>
          )}
          {ignorados.length > 0 && (
            <div className="max-h-40 overflow-auto rounded-lg bg-gray-50 dark:bg-gray-700/40">
              <table className="w-full">
                <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                  {ignorados.map((item, indice) => (
                    <tr key={indice}>
                      <td className="px-2 py-1 text-xs text-gray-700 dark:text-gray-200">
                        {item.raw || '—'}
                      </td>
                      <td className="px-2 py-1 text-xs text-gray-400 whitespace-nowrap">
                        {rotuloDoMotivo(item.reason)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {motivosOrdenados.length === 0 && ignorados.length === 0 && (
            <p className="text-xs text-gray-400">
              O servidor não detalhou os motivos deste arquivo.
            </p>
          )}
        </div>
      )}

      {/* Aviso SUTIL (§UX): a lista abaixo é o que o sistema leu, e o usuário pode dizer o que
          IGNORAR (saldo, ID da operação...) para o extrator não confundir esses valores com
          movimentação. Fica discreto de propósito: é uma opção, não um passo obrigatório. */}
      {onConfigurarEstrutura && (
        <p className="text-xs text-gray-400 dark:text-gray-500">
          Pode escolher quais colunas devem ser ignoradas (ex.: saldo, ID da operação) —{' '}
          <button
            type="button"
            onClick={onConfigurarEstrutura}
            className="underline underline-offset-2"
          >
            escolher colunas
          </button>
          .
        </p>
      )}

      {/* TODAS as linhas lidas: a tabela deixou de cortar em 50 (§T2). */}
      <div className="max-h-56 overflow-auto rounded-xl border border-gray-200 dark:border-gray-700">
        <table className="w-full min-w-[480px]">
          <thead className="bg-gray-50 dark:bg-gray-700/50 sticky top-0">
            <tr>
              <th className="text-left px-3 py-2 text-xs font-medium text-gray-500 uppercase">Data</th>
              <th className="text-left px-3 py-2 text-xs font-medium text-gray-500 uppercase">Descrição</th>
              <th className="text-right px-3 py-2 text-xs font-medium text-gray-500 uppercase">Valor</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
            {visiveis.map((linha, indice) => (
              <tr key={indice}>
                <td className="px-3 py-2 text-sm text-gray-600 dark:text-gray-300 whitespace-nowrap">
                  {linha.date}
                </td>
                <td className="px-3 py-2 text-sm text-gray-900 dark:text-white">
                  {linha.description}
                </td>
                <td
                  className={`px-3 py-2 text-sm text-right font-medium whitespace-nowrap ${
                    linha.type === 'income' ? 'text-green-600' : 'text-red-500'
                  }`}
                >
                  {linha.type === 'income' ? '+' : '-'} {formatCurrency(linha.amount)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Lista longa (milhares de linhas): o resto fica a um clique e a contagem é explícita. */}
      {visiveis.length < linhas.length && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-gray-400 dark:text-gray-500">
            Mostrando {visiveis.length} de {linhas.length} linhas lidas.
          </p>
          <button
            type="button"
            onClick={() => setJanela((valor) => valor + LIMITE_VISIVEL)}
            className="text-xs font-medium text-indigo-600 dark:text-indigo-400 underline underline-offset-2"
          >
            Mostrar mais {Math.min(LIMITE_VISIVEL, linhas.length - visiveis.length)}
          </button>
        </div>
      )}

      {linhas.length === 0 && (
        <p className="text-sm text-amber-600 dark:text-amber-400">
          Nenhum lançamento válido encontrado. Verifique o mapeamento das colunas.
        </p>
      )}
    </div>
  );
};
