import { useEffect, useMemo, useState } from 'react';
import readXlsxFile from 'read-excel-file/browser';
import { Modal } from '../ui/Modal.tsx';
import { Button } from '../ui/Button.tsx';
import { Field, Select } from '../ui/Field.tsx';
import { Icon } from '../../lib/icons.tsx';
import { useApp } from '../../context/AppContext.tsx';
import { parseAmount, parseCsv, parseDate } from '../../lib/csv.ts';
import { parseOfx } from '../../lib/ofx.ts';
import { classifyCandidates } from '../../lib/importDedup.ts';
import { resolveCategory } from '../../lib/categorizer.ts';
import { listTemplates } from '../../services/importTemplates.ts';
import { contaPadrao } from '../../services/settings.ts';
import { sourceFromFormat } from '../../lib/transactionSource.ts';
import { previewPdf } from '../../services/importPdf.ts';
import { Spinner } from '../ui/Spinner.tsx';
import type { ImportTemplate } from '../../types/index.ts';
import { todayISO } from '../../lib/format.ts';
import type { ImportJob, Transaction } from '../../types/index.ts';

export type ImportFormat = 'OFX' | 'CSV' | 'Excel' | 'PDF';

export interface ImportFileModalProps {
  isOpen: boolean;
  onClose: () => void;
  format: ImportFormat;
}

interface ParsedRow {
  date: string;
  amount: number;
  description: string;
  type: 'income' | 'expense';
  /** Presente nas linhas de OFX. */
  fitid?: string;
}

type Step = 'file' | 'map' | 'preview';

const norm = (value: string) =>
  value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const guess = (headers: string[], names: string[]): number => {
  for (let i = 0; i < headers.length; i += 1) {
    if (names.some((n) => norm(headers[i]).includes(n))) return i;
  }
  return -1;
};

export const ImportFileModal: React.FC<ImportFileModalProps> = ({ isOpen, onClose, format }) => {
  const { accounts, categories, categoryRules, transactions, importTransactions, currentWorkspace, formatCurrency } = useApp();
  const [step, setStep] = useState<Step>('file');
  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  // Linhas que já chegam prontas (OFX e PDF): não passam pelo mapeamento de colunas.
  const [linhasProntas, setLinhasProntas] = useState<ParsedRow[]>([]);
  const [dateCol, setDateCol] = useState(-1);
  const [amountCol, setAmountCol] = useState(-1);
  const [descCol, setDescCol] = useState(-1);
  const [accountId, setAccountId] = useState('');
  const [result, setResult] = useState<ImportJob | null>(null);
  const [templates, setTemplates] = useState<ImportTemplate[]>([]);
  const [templateId, setTemplateId] = useState('');
  const [categoryOverrides, setCategoryOverrides] = useState<Record<number, string>>({});
  const [lendo, setLendo] = useState(false);
  const [erroLeitura, setErroLeitura] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setStep('file');
    setFileName('');
    setHeaders([]);
    setRows([]);
    setLinhasProntas([]);
    setDateCol(-1);
    setAmountCol(-1);
    setDescCol(-1);
    setResult(null);
    setTemplates([]);
    setTemplateId('');
    setCategoryOverrides({});
    setErroLeitura(null);
    setLendo(false);
    // Conta padrão escolhida pelo usuário (§48).
    setAccountId(contaPadrao(accounts));
  }, [isOpen, accounts]);

  const accept =
    format === 'OFX' ? '.ofx,.txt' : format === 'CSV' ? '.csv,.txt' : format === 'PDF' ? '.pdf' : '.xlsx';

  const findColumn = (hdrs: string[], name: string): number =>
    hdrs.findIndex((h) => norm(h) === norm(name));

  const matchesTemplate = (template: ImportTemplate, hdrs: string[]): boolean =>
    findColumn(hdrs, template.dateColumn) >= 0 &&
    findColumn(hdrs, template.amountColumn) >= 0 &&
    findColumn(hdrs, template.descriptionColumn) >= 0;

  const applyTemplate = (template: ImportTemplate, hdrs: string[] = headers) => {
    const date = findColumn(hdrs, template.dateColumn);
    const amount = findColumn(hdrs, template.amountColumn);
    const description = findColumn(hdrs, template.descriptionColumn);
    if (date >= 0) setDateCol(date);
    if (amount >= 0) setAmountCol(amount);
    if (description >= 0) setDescCol(description);
  };

  const handleFile = async (file: File) => {
    setFileName(file.name);
    setErroLeitura(null);

    if (format === 'OFX') {
      const entries = parseOfx(await file.text());
      setLinhasProntas(entries.map((e) => ({ ...e, date: e.date || todayISO() })));
      setStep('preview');
      return;
    }

    if (format === 'PDF') {
      // A leitura do PDF acontece no SERVIDOR (pypdf + parser de extrato): o navegador não
      // interpreta o arquivo, e o resultado entra no mesmo preview/confirmação/dedup.
      setLendo(true);
      try {
        const previa = await previewPdf(file, currentWorkspace?.id ?? '');
        if (previa.fileName) setFileName(previa.fileName);
        setLinhasProntas(previa.rows.map((row) => ({ ...row, date: row.date || todayISO() })));
        setStep('preview');
      } catch (falha) {
        setErroLeitura(falha instanceof Error ? falha.message : String(falha));
      } finally {
        setLendo(false);
      }
      return;
    }

    let tableHeaders: string[];
    let tableRows: string[][];

    if (format === 'CSV') {
      const table = parseCsv(await file.text());
      tableHeaders = table.headers;
      tableRows = table.rows;
    } else {
      const excelRows = (await readXlsxFile(file)) as unknown as (string | number | Date | boolean | null)[][];
      const asText = excelRows.map((row) =>
        row.map((cell) => (cell instanceof Date ? cell.toISOString().split('T')[0] : String(cell ?? ''))));
      const nonEmpty = asText.filter((r) => r.some((c) => c.trim() !== ''));
      tableHeaders = nonEmpty[0]?.map((h) => h.trim()) ?? [];
      tableRows = nonEmpty.slice(1);
    }

    setHeaders(tableHeaders);
    setRows(tableRows);
    setDateCol(guess(tableHeaders, ['data', 'date', 'vencimento']));
    setAmountCol(guess(tableHeaders, ['valor', 'amount', 'value']));
    setDescCol(guess(tableHeaders, ['descri', 'memo', 'histor', 'lancamento']));

    const available = listTemplates().filter((t) => t.format === format);
    setTemplates(available);
    const matching = available.find((t) => matchesTemplate(t, tableHeaders));
    setTemplateId(matching ? matching.id : '');
    if (matching) applyTemplate(matching, tableHeaders);

    setStep('map');
  };

  const parsedRows: ParsedRow[] = useMemo(() => {
    // OFX e PDF já chegam prontos do parser/servidor.
    if (format === 'OFX' || format === 'PDF') return linhasProntas;
    if (dateCol < 0 || amountCol < 0 || descCol < 0) return [];
    return rows
      .map((row) => {
        const date = parseDate(row[dateCol] ?? '');
        const raw = parseAmount(row[amountCol] ?? '');
        return {
          date,
          amount: Math.abs(raw),
          description: (row[descCol] ?? '').trim() || 'Lançamento importado',
          type: raw >= 0 ? ('income' as const) : ('expense' as const),
        };
      })
      .filter((row) => row.date && row.amount > 0);
  }, [format, linhasProntas, rows, dateCol, amountCol, descCol]);

  // Pré-visualização usa o MESMO motor de deduplicação da importação (§43).
  const duplicates = useMemo(() => {
    const { duplicates: matched } = classifyCandidates(
      parsedRows.map((r) => ({
        date: r.date,
        amount: r.amount,
        description: r.description,
        accountId,
        workspaceId: undefined,
        fitid: r.fitid,
      })),
      transactions,
    );
    return matched.length;
  }, [parsedRows, transactions, accountId]);

  /**
   * Categoria E origem da decisão por linha (§46): a sobreposição do usuário é `manual`;
   * o resto segue a MESMA ordem do backend (regra → aprendizado → palavras-chave).
   */
  const decisions = useMemo(
    () =>
      parsedRows.map((row, index) => {
        const escolhida = categoryOverrides[index];
        if (escolhida) return { categoryId: escolhida, source: 'manual' as const };
        return resolveCategory(
          row.description,
          row.type,
          categories,
          transactions,
          categoryRules,
          sourceFromFormat(format),
        );
      }),
    [parsedRows, categoryOverrides, categories, transactions, categoryRules, format],
  );

  const resolvedCategories = useMemo(() => decisions.map((item) => item.categoryId), [decisions]);

  const availableCategories = useMemo(
    () => categories.filter((c) => c.type === 'expense' || c.type === 'income' || c.type === 'both'),
    [categories],
  );

  const handleImport = () => {
    const list: Omit<Transaction, 'id'>[] = parsedRows.map((r, i) => ({
      type: r.type,
      description: r.description,
      amount: r.amount,
      date: r.date,
      categoryId: resolvedCategories[i],
      categorySource: decisions[i]?.source,
      accountId,
      status: 'paid',
      tags: ['importado'],
      isFixed: false,
      notes: `Importado de ${fileName}`,
      fitid: r.fitid,
    }));
    const job = importTransactions(list, { file: fileName || `Importação ${format}`, format });
    setResult(job);
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`Importar ${format}`} size="lg">
      <div className="space-y-5">
        {step === 'file' && (
          <>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Selecione o arquivo <span className="font-medium">{format}</span> com as transações.
            </p>
            {format === 'PDF' && (
              <p className="text-xs text-gray-400">
                A leitura do PDF é feita no servidor. O arquivo precisa ter <span className="font-medium">texto
                selecionável</span> — PDF digitalizado (imagem) exigiria OCR.
              </p>
            )}
            <Field label="Arquivo">
              <input
                type="file"
                accept={accept}
                disabled={lendo}
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleFile(f); }}
                className="w-full text-sm text-gray-600 dark:text-gray-300 file:mr-3 file:px-4 file:py-2 file:rounded-xl file:border-0 file:bg-indigo-600 file:text-white file:text-sm file:font-medium hover:file:bg-indigo-700 file:cursor-pointer disabled:opacity-60"
              />
            </Field>
            {lendo && (
              <p className="text-sm text-indigo-600 dark:text-indigo-300 flex items-center gap-2">
                <Spinner size={14} /> Lendo o PDF…
              </p>
            )}
            {erroLeitura && (
              <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 text-sm">
                <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
                <span>{erroLeitura}</span>
              </div>
            )}
            <Field label="Conta de destino">
              <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                <option value="">Selecione...</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} - {a.institution}</option>)}
              </Select>
            </Field>
            <div className="flex justify-end">
              <Button variant="secondary" onClick={onClose}>Cancelar</Button>
            </div>
          </>
        )}

        {step === 'map' && (
          <>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {headers.length} coluna(s) em <span className="font-medium">{fileName}</span>. Confirme o mapeamento:
            </p>
            {templates.length > 0 && (
              <Field label="Modelo salvo" hint="Aplica o mapeamento salvo automaticamente">
                <Select
                  value={templateId}
                  onChange={(e) => {
                    setTemplateId(e.target.value);
                    const selected = templates.find((x) => x.id === e.target.value);
                    if (selected) applyTemplate(selected);
                  }}
                >
                  <option value="">Detecção automática</option>
                  {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </Select>
              </Field>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Data">
                <Select value={dateCol} onChange={(e) => setDateCol(Number(e.target.value))}>
                  <option value={-1}>Selecione...</option>
                  {headers.map((h, i) => <option key={i} value={i}>{h || `Coluna ${i + 1}`}</option>)}
                </Select>
              </Field>
              <Field label="Valor">
                <Select value={amountCol} onChange={(e) => setAmountCol(Number(e.target.value))}>
                  <option value={-1}>Selecione...</option>
                  {headers.map((h, i) => <option key={i} value={i}>{h || `Coluna ${i + 1}`}</option>)}
                </Select>
              </Field>
              <Field label="Descrição">
                <Select value={descCol} onChange={(e) => setDescCol(Number(e.target.value))}>
                  <option value={-1}>Selecione...</option>
                  {headers.map((h, i) => <option key={i} value={i}>{h || `Coluna ${i + 1}`}</option>)}
                </Select>
              </Field>
            </div>
            <div className="flex justify-between gap-3">
              <Button variant="ghost" onClick={() => setStep('file')}>Voltar</Button>
              <Button
                disabled={dateCol < 0 || amountCol < 0 || descCol < 0 || !accountId}
                onClick={() => setStep('preview')}
              >
                Pré-visualizar
              </Button>
            </div>
          </>
        )}

        {step === 'preview' && (
          <>
            {!result ? (
              <>
                <div className="grid grid-cols-3 gap-3">
                  <div className="p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50 text-center">
                    <p className="text-xs text-gray-500">Encontradas</p>
                    <p className="text-lg font-bold text-gray-900 dark:text-white">{parsedRows.length}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-yellow-50 dark:bg-yellow-900/20 text-center">
                    <p className="text-xs text-yellow-600 dark:text-yellow-400">Duplicadas</p>
                    <p className="text-lg font-bold text-yellow-700 dark:text-yellow-300">{duplicates}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-green-50 dark:bg-green-900/20 text-center">
                    <p className="text-xs text-green-600 dark:text-green-400">Serão importadas</p>
                    <p className="text-lg font-bold text-green-700 dark:text-green-300">{parsedRows.length - duplicates}</p>
                  </div>
                </div>

                {/* Rola nos dois eixos: com `min-w` a tabela nao espreme as colunas no celular. */}
                <div className="max-h-56 overflow-auto rounded-xl border border-gray-200 dark:border-gray-700">
                  <table className="w-full min-w-[560px]">
                    <thead className="bg-gray-50 dark:bg-gray-700/50 sticky top-0">
                      <tr>
                        <th className="text-left px-3 py-2 text-xs font-medium text-gray-500 uppercase">Data</th>
                        <th className="text-left px-3 py-2 text-xs font-medium text-gray-500 uppercase">Descrição</th>
                        <th className="text-left px-3 py-2 text-xs font-medium text-gray-500 uppercase">Categoria</th>
                        <th className="text-right px-3 py-2 text-xs font-medium text-gray-500 uppercase">Valor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                      {parsedRows.slice(0, 50).map((r, i) => (
                        <tr key={i}>
                          <td className="px-3 py-2 text-sm text-gray-600 dark:text-gray-300 whitespace-nowrap">{r.date}</td>
                          <td className="px-3 py-2 text-sm text-gray-900 dark:text-white">{r.description}</td>
                          <td className="px-3 py-2">
                            <select
                              value={resolvedCategories[i] ?? ''}
                              onChange={(e) => setCategoryOverrides((prev) => ({ ...prev, [i]: e.target.value }))}
                              className="w-full min-w-36 px-2 py-1 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-xs"
                            >
                              {availableCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                            </select>
                          </td>
                          <td className={`px-3 py-2 text-sm text-right font-medium whitespace-nowrap ${r.type === 'income' ? 'text-green-600' : 'text-red-500'}`}>
                            {r.type === 'income' ? '+' : '-'} {formatCurrency(r.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {parsedRows.length === 0 && (
                  <p className="text-sm text-amber-600 dark:text-amber-400">
                    Nenhum lançamento válido encontrado. Verifique o mapeamento das colunas.
                  </p>
                )}

                <Field label="Conta de destino">
                  <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                    {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} - {a.institution}</option>)}
                  </Select>
                </Field>

                <div className="flex justify-between gap-3">
                  <Button variant="ghost" onClick={() => setStep(format === 'OFX' || format === 'PDF' ? 'file' : 'map')}>Voltar</Button>
                  <Button disabled={parsedRows.length === 0} onClick={handleImport}>
                    <Icon name="download" size={16} /> Importar {parsedRows.length - duplicates} transações
                  </Button>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-start gap-3 p-3 rounded-xl bg-green-50 dark:bg-green-900/20">
                  <Icon name="check" size={20} className="text-green-600 mt-0.5" />
                  <div>
                    <p className="font-medium text-green-800 dark:text-green-300">Importação concluída!</p>
                    <p className="text-xs text-green-700 dark:text-green-400 mt-0.5">
                      {result.imported} importada(s) • {result.duplicates} duplicada(s) • {result.errors} erro(s)
                    </p>
                  </div>
                </div>
                <div className="flex justify-end gap-3">
                  <Button variant="secondary" onClick={() => setStep('file')}>Importar outro</Button>
                  <Button onClick={onClose}>Concluir</Button>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  );
};

