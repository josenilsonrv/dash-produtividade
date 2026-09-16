import { Icon } from '../../lib/icons.tsx';
import { Input, Select } from '../ui/Field.tsx';
import {
  PAPEIS,
  pendenciasDoModelo,
  ROTULO_DO_PAPEL,
  trocarPapelColuna,
  trocarPapelLinha,
} from '../../lib/pdfEstrutura.ts';
import type { ModeloEstrutura } from '../../lib/pdfEstrutura.ts';
import type { PapelDoElemento, PdfAnalise } from '../../services/importPdf.ts';
import type { ModeloSalvo } from '../../services/pdfExtractModels.ts';

/**
 * ESCOLHA DAS COLUNAS DO EXTRATO (§5/§6/§9/§10).
 *
 * O usuário só precisa dizer ONDE está a DATA, a DESCRIÇÃO e o VALOR da movimentação — e o
 * que IGNORAR (saldo, ID, agência). A tela mostra a MESMA representação usada no detalhe do
 * lote (linhas e colunas), com os valores reais detectados no PDF.
 *
 * NÃO tem botão próprio (§UX): vive DENTRO da janela de importação, e quem aplica a escolha é o
 * botão principal dela ("Aplicar", que vira "Importar" depois de reler o arquivo).
 *
 * Componente de APRESENTAÇÃO: toda a regra vive em `src/lib/pdfEstrutura.ts`; a extração é do
 * servidor (a configuração apenas ORIENTA o mesmo pipeline).
 */
export interface EstruturadorExtratoProps {
  analise: PdfAnalise;
  modelo: ModeloEstrutura;
  onChangeModelo: (modelo: ModeloEstrutura) => void;
  modelosSalvos: ModeloSalvo[];
  onUsarModelo: (modelo: ModeloSalvo) => void;
  onExcluirModelo: (id: string) => void;
  salvar: boolean;
  onChangeSalvar: (valor: boolean) => void;
  nomeModelo: string;
  onChangeNomeModelo: (valor: string) => void;
}

const ROTULO_DA_ORGANIZACAO: Record<string, string> = {
  TABLE: 'Tabela (linhas e colunas)',
  LIST: 'Lista (uma linha por movimentação)',
  GROUPED_DATE: 'Data agrupadora (uma data, várias movimentações)',
  MULTILINE: 'Blocos (movimentação em várias linhas)',
  UNKNOWN: 'Não identificada',
};

/** Tipo LIDO de cada coluna, como dica na tabela (§6) — ajuda a conferir antes de aplicar. */
const ROTULO_DO_TIPO: Record<string, string> = {
  date: 'data',
  money: 'dinheiro',
  text: 'texto',
  empty: 'vazio',
};

const OpcoesDePapel: React.FC = () => (
  <>
    {PAPEIS.map((papel) => (
      <option key={papel} value={papel}>
        {ROTULO_DO_PAPEL[papel]}
      </option>
    ))}
  </>
);


export const EstruturadorExtrato: React.FC<EstruturadorExtratoProps> = ({
  analise,
  modelo,
  onChangeModelo,
  modelosSalvos,
  onUsarModelo,
  onExcluirModelo,
  salvar,
  onChangeSalvar,
  nomeModelo,
  onChangeNomeModelo,
}) => {
  const pendencia = pendenciasDoModelo(modelo);
  const temTabela = modelo.mode === 'columns' && modelo.columns.length > 0;
  const temLinhas = modelo.mode === 'lines' && modelo.lines.length > 0;
  /** Linhas de exemplo: cada linha é uma movimentação do PDF, com as células na coluna certa. */
  const amostra = analise.sample ?? [];

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-500 dark:text-gray-400">
        Indique <span className="font-medium">onde está a Data, a Descrição e o Valor</span> da
        movimentação. Marque o resto como <span className="font-medium">Ignorar</span> — é assim
        que informações como saldo deixam de ser interpretadas como movimentações.
      </p>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="px-2 py-1 rounded-lg bg-gray-100 dark:bg-gray-700/60 text-gray-600 dark:text-gray-300">
          Estrutura detectada: {ROTULO_DA_ORGANIZACAO[analise.organization] ?? analise.organization}
        </span>
        {analise.ambiguous && (
          <span className="px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300">
            Alguns valores são incertos — compare os valores de cada coluna abaixo e marque a
            movimentação.
          </span>
        )}
      </div>

      {analise.avisos.length > 0 && (
        <ul className="space-y-1">
          {analise.avisos.map((aviso, indice) => (
            <li
              key={indice}
              className="flex items-start gap-2 text-xs text-gray-500 dark:text-gray-400"
            >
              <Icon name="info" size={14} className="mt-0.5 shrink-0" />
              <span>{aviso}</span>
            </li>
          ))}
        </ul>
      )}

      {temTabela && (
        <div className="space-y-2">
          <p className="text-xs text-gray-500 dark:text-gray-400">
            A tabela abaixo é o que o sistema leu do PDF: as <span className="font-medium">legendas
            ficam nas colunas</span> e cada <span className="font-medium">linha é uma
            movimentação</span>. Confira a <span className="font-medium">Função</span> de cada
            coluna antes de aplicar.
          </p>
          <div className="overflow-auto rounded-xl border border-gray-200 dark:border-gray-700">
            <table className="w-full min-w-[640px]">
              <thead className="bg-gray-50 dark:bg-gray-700/50 align-top">
                <tr>
                  {modelo.columns.map((coluna) => {
                    const lida = analise.columns[coluna.index];
                    return (
                      <th
                        key={coluna.index}
                        className="px-3 py-2 text-left align-top border-b border-gray-200 dark:border-gray-700"
                      >
                        <div className="flex flex-col gap-1 min-w-36">
                          <span className="text-xs font-semibold text-gray-900 dark:text-white whitespace-nowrap">
                            {coluna.header || `Coluna ${coluna.index + 1}`}
                          </span>
                          {/* Dica do TIPO lido (data/dinheiro/texto) — ajuda a conferir a coluna. */}
                          <span className="text-[10px] uppercase tracking-wide text-gray-400">
                            {ROTULO_DO_TIPO[lida?.tipo ?? ''] ?? lida?.tipo ?? ''}
                            {lida?.classificacao === 'BALANCE' ? ' · saldo' : ''}
                            {lida?.classificacao === 'TRANSACTION_AMOUNT' ? ' · movimentação' : ''}
                          </span>
                          {/* §T7: com MAIS DE UMA coluna de dinheiro, a lista de valores reais e o
                              que permite ao usuário decidir qual é a movimentação e qual é saldo. */}
                          {lida?.tipo === 'money' && (lida?.amostra?.length ?? 0) > 0 && (
                            <span className="text-[10px] text-gray-400">
                              {lida.amostra.slice(0, 3).join(' · ')}
                            </span>
                          )}
                          <Select
                            value={coluna.role}
                            onChange={(e) =>
                              onChangeModelo(
                                trocarPapelColuna(
                                  modelo,
                                  coluna.index,
                                  e.target.value as PapelDoElemento,
                                ),
                              )
                            }
                            aria-label={`Função da coluna ${coluna.index + 1}`}
                            className="text-xs"
                          >
                            <OpcoesDePapel />
                          </Select>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                {amostra.map((linha, posicao) => (
                  <tr key={posicao} className="align-top">
                    {modelo.columns.map((coluna) => (
                      <td
                        key={coluna.index}
                        className={`px-3 py-1.5 text-sm whitespace-nowrap ${
                          coluna.role === 'ignore'
                            ? 'text-gray-400 dark:text-gray-500'
                            : 'text-gray-900 dark:text-white'
                        }`}
                        title={linha[coluna.index] ?? ''}
                      >
                        {linha[coluna.index] || '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {amostra.length === 0 && (
            <p className="text-xs text-gray-400">
              Sem linhas de exemplo para mostrar — confira a coluna pela legenda.
            </p>
          )}
        </div>
      )}

      {!temTabela && temLinhas && (
        <div className="overflow-auto rounded-xl border border-gray-200 dark:border-gray-700">
          <table className="w-full min-w-[520px]">
            <thead className="bg-gray-50 dark:bg-gray-700/50">
              <tr>
                <th className="text-left px-3 py-2 text-xs font-medium text-gray-500 uppercase">
                  Elemento
                </th>
                <th className="text-left px-3 py-2 text-xs font-medium text-gray-500 uppercase">
                  Exemplo no PDF
                </th>
                <th className="text-left px-3 py-2 text-xs font-medium text-gray-500 uppercase">
                  Função
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
              {modelo.lines.map((linha) => (
                <tr key={linha.order}>
                  <td className="px-3 py-2 text-sm text-gray-900 dark:text-white whitespace-nowrap">
                    Linha {linha.order + 1}
                  </td>
                  <td className="px-3 py-2 text-sm text-gray-500 dark:text-gray-400">
                    {analise.lines[linha.order]?.text ?? '—'}
                  </td>
                  <td className="px-3 py-2">
                    <Select
                      value={linha.role}
                      onChange={(e) =>
                        onChangeModelo(
                          trocarPapelLinha(modelo, linha.order, e.target.value as PapelDoElemento),
                        )
                      }
                      aria-label={`Função da linha ${linha.order + 1}`}
                      className="min-w-48"
                    >
                      <OpcoesDePapel />
                    </Select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!temTabela && !temLinhas && (
        <div className="flex items-start gap-2 p-3 rounded-xl bg-gray-50 dark:bg-gray-700/40 text-gray-600 dark:text-gray-300 text-sm">
          <Icon name="info" size={16} className="mt-0.5 shrink-0" />
          <span>
            Não há colunas nem elementos para configurar neste PDF — a extração automática já
            interpreta esse formato.
          </span>
        </div>
      )}

      {pendencia && (temTabela || temLinhas) && (
        <p className="text-sm text-amber-600 dark:text-amber-400">{pendencia}</p>
      )}

      {modelosSalvos.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-gray-500 dark:text-gray-400 select-none">
            Modelos salvos ({modelosSalvos.length})
          </summary>
          <ul className="mt-2 space-y-1">
            {modelosSalvos.map((salvo) => (
              <li key={salvo.id} className="flex items-center gap-2">
                <span className="text-gray-700 dark:text-gray-200">{salvo.nome}</span>
                <button
                  type="button"
                  onClick={() => onUsarModelo(salvo)}
                  className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  Aplicar
                </button>
                <button
                  type="button"
                  onClick={() => onExcluirModelo(salvo.id)}
                  className="text-xs text-gray-400 hover:text-red-500"
                >
                  Excluir
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}

      <label className="flex items-start gap-2 text-sm text-gray-600 dark:text-gray-300">
        <input
          type="checkbox"
          checked={salvar}
          onChange={(e) => onChangeSalvar(e.target.checked)}
          className="mt-0.5 rounded border-gray-300 text-indigo-600"
        />
        Salvar esta configuração para próximos extratos semelhantes
      </label>
      {salvar && (
        <Input
          value={nomeModelo}
          onChange={(e) => onChangeNomeModelo(e.target.value)}
          placeholder="Ex.: Mercado Pago — Extrato mensal"
          aria-label="Nome do modelo"
        />
      )}

      {/* Sem botões próprios (§UX): a escolha das colunas vive na JANELA de importação e quem
          aplica é o botão principal dela — antes havia um "Salvar" aqui, numa segunda janela, o
          que confundia o fluxo. A `pendencia` continua sendo exibida: é ela que explica por que o
          botão principal fica desabilitado. */}
      {pendencia && (temTabela || temLinhas) && (
        <p className="text-xs text-gray-400">
          Enquanto a pendência acima existir, o botão <span className="font-medium">Salvar</span>{' '}
          fica indisponível.
        </p>
      )}
    </div>
  );
};


