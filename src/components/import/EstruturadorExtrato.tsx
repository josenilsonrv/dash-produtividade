import { Button } from '../ui/Button.tsx';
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
 * CONFIGURADOR DE ESTRUTURA DO EXTRATO (§5/§6/§9/§10).
 *
 * O usuário só precisa dizer ONDE está a DATA, a DESCRIÇÃO e o VALOR da movimentação — e o
 * que IGNORAR (saldo, ID, agência). A tela mostra a MESMA representação usada no detalhe do
 * lote (linhas e colunas), com os valores reais detectados no PDF.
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
  onAplicar: () => void;
  onCancelar: () => void;
  aplicando: boolean;
}

const ROTULO_DA_ORGANIZACAO: Record<string, string> = {
  TABLE: 'Tabela (linhas e colunas)',
  LIST: 'Lista (uma linha por movimentação)',
  GROUPED_DATE: 'Data agrupadora (uma data, várias movimentações)',
  MULTILINE: 'Blocos (movimentação em várias linhas)',
  UNKNOWN: 'Não identificada',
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
  onAplicar,
  onCancelar,
  aplicando,
}) => {
  const pendencia = pendenciasDoModelo(modelo);
  const temTabela = modelo.mode === 'columns' && modelo.columns.length > 0;
  const temLinhas = modelo.mode === 'lines' && modelo.lines.length > 0;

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
            Alguns valores são incertos — confirme abaixo.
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
        <div className="overflow-auto rounded-xl border border-gray-200 dark:border-gray-700">
          <table className="w-full min-w-[560px]">
            <thead className="bg-gray-50 dark:bg-gray-700/50">
              <tr>
                <th className="text-left px-3 py-2 text-xs font-medium text-gray-500 uppercase">
                  Informação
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
              {modelo.columns.map((coluna) => (
                <tr key={coluna.index}>
                  <td className="px-3 py-2 text-sm text-gray-900 dark:text-white whitespace-nowrap">
                    {coluna.header || `Coluna ${coluna.index + 1}`}
                  </td>
                  <td className="px-3 py-2 text-sm text-gray-500 dark:text-gray-400">
                    {(analise.columns[coluna.index]?.amostra ?? []).join(' · ') || '—'}
                  </td>
                  <td className="px-3 py-2">
                    <Select
                      value={coluna.role}
                      onChange={(e) =>
                        onChangeModelo(
                          trocarPapelColuna(modelo, coluna.index, e.target.value as PapelDoElemento),
                        )
                      }
                      aria-label={`Função da coluna ${coluna.index + 1}`}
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

      <div className="flex justify-between gap-3">
        <Button variant="ghost" onClick={onCancelar} disabled={aplicando}>
          Continuar automaticamente
        </Button>
        <Button onClick={onAplicar} disabled={Boolean(pendencia) || aplicando}>
          {aplicando ? 'Extraindo…' : 'Aplicar e pré-visualizar'}
        </Button>
      </div>
    </div>
  );
};


