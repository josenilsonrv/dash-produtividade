import { useEffect, useMemo, useRef, useState } from 'react';
import readXlsxFile from 'read-excel-file/browser';
import { Modal } from '../ui/Modal.tsx';
import { Button } from '../ui/Button.tsx';
import { Field, Input, Select } from '../ui/Field.tsx';
import { Icon } from '../../lib/icons.tsx';
import { useApp } from '../../context/AppContext.tsx';
import { parseAmount, parseCsv, parseDate } from '../../lib/csv.ts';
import { parseOfx } from '../../lib/ofx.ts';
import { classifyCandidates } from '../../lib/importDedup.ts';
import { resolveCategory } from '../../lib/categorizer.ts';
import { contaPadrao } from '../../services/settings.ts';
import { sourceFromFormat } from '../../lib/transactionSource.ts';
import { previewPdf } from '../../services/importPdf.ts';
import { destinoDoLote, montarItensDoLote } from '../../lib/importDestination.ts';
import type { DestinoDoLote } from '../../lib/importDestination.ts';
import { Spinner } from '../ui/Spinner.tsx';
import { getCurrentMonth, todayISO } from '../../lib/format.ts';
import { anoDaReferencia } from '../../lib/faturaPeriodo.ts';
import type { Account, CreditCard, ImportJob } from '../../types/index.ts';

export type ImportFormat = 'OFX' | 'CSV' | 'Excel' | 'PDF';

export interface ImportFileModalProps {
  isOpen: boolean;
  onClose: () => void;
  format: ImportFormat;
  /**
   * Já abre no destino certo: o card "PDF Fatura do Cartão" abre em `card` (§3.3). Padrão: conta.
   */
  destinoPadrao?: DestinoDoLote;
}

interface ParsedRow {
  date: string;
  amount: number;
  description: string;
  type: 'income' | 'expense';
  /** Presente nas linhas de OFX. */
  fitid?: string;
  /** Presentes na prévia da fatura (modo fatura, `PARCELA n/m`). */
  installmentGroup?: string;
  installmentNumber?: number;
  installmentTotal?: number;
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

/**
 * DESTINO do lote (§I1): "Conta" (select de contas) ou "Cartão" (select de cartões).
 *
 * Compra de cartão não tem conta: o cartão vira o portador da deduplicação (§P2) e a conta só é
 * debitada no pagamento da fatura. Quando o cartão é sincronizado (Open Finance), avisamos que
 * importar o PDF pode duplicar compras já baixadas (§P4).
 */
interface SeletorDeDestinoProps {
  accounts: Account[];
  cards: CreditCard[];
  destino: DestinoDoLote;
  onChangeDestino: (destino: DestinoDoLote) => void;
  accountId: string;
  onChangeAccount: (id: string) => void;
  cardId: string;
  onChangeCard: (id: string) => void;
  /** O mês/ano de referência da fatura só aparece no destino CARTÃO com PDF (§6). */
  mostrarPeriodo: boolean;
  mesReferencia: string;
  onChangeMesReferencia: (valor: string) => void;
}

const SeletorDeDestino: React.FC<SeletorDeDestinoProps> = ({
  accounts,
  cards,
  destino,
  onChangeDestino,
  accountId,
  onChangeAccount,
  cardId,
  onChangeCard,
  mostrarPeriodo,
  mesReferencia,
  onChangeMesReferencia,
}) => {
  const cartao = cards.find((item) => item.id === cardId);

  return (
    <>
      <Field label="Destino">
        <Select value={destino} onChange={(e) => onChangeDestino(e.target.value as DestinoDoLote)}>
          <option value="account">Conta</option>
          <option value="card">Cartão</option>
        </Select>
      </Field>

      {destino === 'account' ? (
        <Field label="Conta de destino">
          <Select value={accountId} onChange={(e) => onChangeAccount(e.target.value)}>
            <option value="">Selecione...</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} - {a.institution}</option>)}
          </Select>
        </Field>
      ) : (
        <>
          <Field label="Cartão de destino">
            <Select value={cardId} onChange={(e) => onChangeCard(e.target.value)}>
              <option value="">Selecione...</option>
              {cards.map((c) => <option key={c.id} value={c.id}>{c.name} - {c.brand}</option>)}
            </Select>
          </Field>
          {cartao?.externalId && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 text-sm">
              <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
              <span>
                Este cartão é sincronizado (Open Finance): importar o PDF pode duplicar compras já
                baixadas pela sincronização.
              </span>
            </div>
          )}
          {mostrarPeriodo && (
            // M1 (§6): o ano do ciclo corrige as datas `dd/mm` sem ano do PDF da fatura.
            <Field label="Mês/ano de referência da fatura">
              <Input
                type="month"
                value={mesReferencia}
                onChange={(e) => onChangeMesReferencia(e.target.value)}
              />
            </Field>
          )}
        </>
      )}
    </>
  );
};

export const ImportFileModal: React.FC<ImportFileModalProps> = ({ isOpen, onClose, format, destinoPadrao }) => {
  const { accounts, cards, categories, categoryKeywords, categoryRules, transactions, importTransactions, currentWorkspace, formatCurrency } = useApp();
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
  const [destino, setDestino] = useState<DestinoDoLote>('account');
  const [cardId, setCardId] = useState('');
  const [result, setResult] = useState<ImportJob | null>(null);
  const [categoryOverrides, setCategoryOverrides] = useState<Record<number, string>>({});
  const [lendo, setLendo] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erroLeitura, setErroLeitura] = useState<string | null>(null);
  // Mês/ano de referência da fatura (§6/M1) e o arquivo guardado para permitir a re-leitura.
  const [mesReferencia, setMesReferencia] = useState(getCurrentMonth());
  const [arquivoPdf, setArquivoPdf] = useState<File | null>(null);
  // Linhas que o parser do PDF ignorou (cabeçalho/resumo/pagamento) — Melhoria 2 (M2).
  const [ignoradas, setIgnoradas] = useState(0);
  // Último mês/ano com que o PDF foi lido: trocar o campo NÃO pode re-ler em laço (§11).
  const periodoLido = useRef('');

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
    setCategoryOverrides({});
    setErroLeitura(null);
    setLendo(false);
    setEnviando(false);
    setMesReferencia(getCurrentMonth());
    setArquivoPdf(null);
    setIgnoradas(0);
    periodoLido.current = '';
    // Conta padrão escolhida pelo usuário (§48) e o destino inicial (§I1). O card "Fatura do
    // cartão" já abre em `card`, com o primeiro cartão selecionado para adiantar o fluxo.
    setAccountId(contaPadrao(accounts));
    const inicial: DestinoDoLote = destinoPadrao ?? 'account';
    setDestino(inicial);
    setCardId(inicial === 'card' ? (cards[0]?.id ?? '') : '');
  }, [isOpen, accounts, cards, destinoPadrao]);

  const accept =
    format === 'OFX' ? '.ofx,.txt' : format === 'CSV' ? '.csv,.txt' : format === 'PDF' ? '.pdf' : '.xlsx';

  /**
   * Detecção por DADOS (§13) — reduz o mapeamento manual a exceções. Escolhe a coluna que mais
   * se parece com cada campo pelos VALORES, não pelo nome:
   * - **data**: maior proporção de células que parseiam como data;
   * - **valor**: coluna que parseia como moeda e tem mais VARIEDADE (a de saldo repete);
   * - **descrição**: coluna de texto mais variada entre as que não são data nem valor.
   */
  const guessByData = (
    tableRows: string[][],
    tableHeaders: string[],
  ): { date: number; amount: number; description: number } => {
    const amostra = tableRows.slice(0, 100);
    const stats = tableHeaders.map((_, col) => {
      let preenchidos = 0;
      let datas = 0;
      let moedas = 0;
      const distintos = new Set<string>();
      for (const row of amostra) {
        const cell = (row[col] ?? '').trim();
        if (!cell) continue;
        preenchidos += 1;
        distintos.add(cell);
        if (parseDate(cell)) datas += 1;
        else if (parseAmount(cell) !== 0) moedas += 1;
      }
      const total = preenchidos || 1;
      return {
        col,
        pctData: datas / total,
        pctMoeda: moedas / total,
        distintos: distintos.size,
      };
    });

    const porData = [...stats].filter((s) => s.pctData >= 0.6).sort((a, b) => b.pctData - a.pctData)[0];
    const porMoeda = [...stats]
      .filter((s) => s.pctMoeda >= 0.6)
      .sort((a, b) => b.distintos - a.distintos)[0];
    const usadas = new Set([porData?.col, porMoeda?.col]);
    const porTexto = [...stats]
      .filter((s) => !usadas.has(s.col) && s.pctData < 0.6 && s.pctMoeda < 0.6)
      .sort((a, b) => b.distintos - a.distintos)[0];

    return {
      date: porData?.col ?? -1,
      amount: porMoeda?.col ?? -1,
      description: porTexto?.col ?? -1,
    };
  };

  /**
   * Leitura do PDF no SERVIDOR (§P3): o navegador não interpreta o arquivo. No destino CARTÃO
   * lemos no MODO FATURA com o ANO DA REFERÊNCIA escolhido (§6/M1), para as datas `dd/mm` sem ano
   * caírem no ciclo certo. Guarda o arquivo para permitir a re-leitura quando o mês/ano muda.
   */
  const lerPdf = async (file: File, mes: string = mesReferencia) => {
    setArquivoPdf(file);
    setLendo(true);
    setErroLeitura(null);
    try {
      const previa = await previewPdf(file, currentWorkspace?.id ?? '', {
        modo: destino === 'card' ? 'fatura' : 'extrato',
        anoPadrao: anoDaReferencia(mes),
        cardId: destino === 'card' ? cardId : undefined,
      });
      if (previa.fileName) setFileName(previa.fileName);
      setLinhasProntas(previa.rows.map((row) => ({ ...row, date: row.date || todayISO() })));
      setIgnoradas(previa.ignored);
      periodoLido.current = mes;
      setStep('preview');
    } catch (falha) {
      setErroLeitura(falha instanceof Error ? falha.message : String(falha));
    } finally {
      setLendo(false);
    }
  };

  /**
   * Trocar o mês/ano da fatura RE-LÊ o PDF já escolhido (§6/M1): o ano das datas `dd/mm` muda.
   * Só no destino cartão e só quando o valor realmente muda (guarda contra laço — §11).
   */
  const handleMesReferencia = (valor: string) => {
    setMesReferencia(valor);
    if (!arquivoPdf || destino !== 'card') return;
    if (valor === periodoLido.current) return;
    void lerPdf(arquivoPdf, valor);
  };

  const handleFile = async (file: File) => {
    setFileName(file.name);
    setErroLeitura(null);
    // Cada arquivo tem a própria contagem de linhas ignoradas (só o PDF preenche).
    setIgnoradas(0);

    if (format === 'OFX') {
      const entries = parseOfx(await file.text());
      setLinhasProntas(entries.map((e) => ({ ...e, date: e.date || todayISO() })));
      setStep('preview');
      return;
    }

    if (format === 'PDF') {
      // A leitura do PDF acontece no SERVIDOR (pypdf + parser): o navegador não interpreta o
      // arquivo. O bloco vive em `lerPdf` porque a troca do mês/ano da fatura precisa repeti-lo.
      await lerPdf(file);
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
    // Nome primeiro (mais barato); o que o nome não resolver, os DADOS decidem (§13).
    const porNome = {
      date: guess(tableHeaders, ['data', 'date', 'vencimento']),
      amount: guess(tableHeaders, ['valor', 'amount', 'value']),
      description: guess(tableHeaders, ['descri', 'memo', 'histor', 'lancamento']),
    };
    const porDados = guessByData(tableRows, tableHeaders);
    setDateCol(porNome.date >= 0 ? porNome.date : porDados.date);
    setAmountCol(porNome.amount >= 0 ? porNome.amount : porDados.amount);
    setDescCol(porNome.description >= 0 ? porNome.description : porDados.description);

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

  // Estimativa de duplicadas para o botão. A decisão FINAL é do SERVIDOR (§2.6): o cliente não
  // grava mais com `classifyCandidatesCruzado` — só usa a contagem como prévia. O portador é a
  // CONTA ou o CARTAO (§P2), igual ao backend.
  const duplicates = useMemo(() => {
    const alvo = destinoDoLote(destino, accountId, cardId);
    const { duplicates: matched } = classifyCandidates(
      parsedRows.map((r) => ({
        date: r.date,
        amount: r.amount,
        description: r.description,
        accountId: alvo.accountId ?? '',
        cardId: alvo.cardId,
        workspaceId: undefined,
        fitid: r.fitid,
      })),
      transactions,
    );
    return matched.length;
  }, [parsedRows, transactions, destino, accountId, cardId]);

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
          categoryKeywords,
        );
      }),
    [parsedRows, categoryOverrides, categories, transactions, categoryRules, format, categoryKeywords],
  );

  const resolvedCategories = useMemo(() => decisions.map((item) => item.categoryId), [decisions]);

  /** Destino escolhido? Sem ele o servidor recusa ("conta OU cartão", §P1). */
  const destinoEscolhido = destino === 'card' ? Boolean(cardId) : Boolean(accountId);

  const availableCategories = useMemo(
    () => categories.filter((c) => c.type === 'expense' || c.type === 'income' || c.type === 'both'),
    [categories],
  );

  /**
   * Envia o lote ao SERVIDOR (§2.4). A PRÉVIA fica no cliente; a GRAVAÇÃO, a deduplicação, a
   * categoria final, o saldo, o `ImportJob` e o pareamento são do backend (`ingerir_lote`).
   * Só o override de categoria por linha viaja como decisão do usuário (`manual`).
   */
  const handleImport = async () => {
    const items = montarItensDoLote(parsedRows, destino, accountId, cardId, categoryOverrides);
    setEnviando(true);
    setErroLeitura(null);
    try {
      const job = await importTransactions(
        items,
        {
          file: fileName || `Importação ${format}`,
          format,
        },
        destinoDoLote(destino, accountId, cardId).cardId,
      );
      setResult(job);
    } catch (falha) {
      setErroLeitura(falha instanceof Error ? falha.message : String(falha));
    } finally {
      setEnviando(false);
    }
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
            <SeletorDeDestino
              accounts={accounts}
              cards={cards}
              destino={destino}
              onChangeDestino={setDestino}
              accountId={accountId}
              onChangeAccount={setAccountId}
              cardId={cardId}
              onChangeCard={setCardId}
              mostrarPeriodo={format === 'PDF' && destino === 'card'}
              mesReferencia={mesReferencia}
              onChangeMesReferencia={handleMesReferencia}
            />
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
                disabled={dateCol < 0 || amountCol < 0 || descCol < 0 || !destinoEscolhido}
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

                {/* M2 (§7): o parser do PDF ignora cabeçalho, resumo e pagamento — avisar quando há. */}
                {ignoradas > 0 && (
                  <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 text-sm">
                    <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
                    <span>
                      {ignoradas} linha(s) não reconhecida(s) — cabeçalho, resumo ou pagamento. Confira o
                      PDF se algum lançamento importante não aparecer.
                    </span>
                  </div>
                )}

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

                <SeletorDeDestino
                  accounts={accounts}
                  cards={cards}
                  destino={destino}
                  onChangeDestino={setDestino}
                  accountId={accountId}
                  onChangeAccount={setAccountId}
                  cardId={cardId}
                  onChangeCard={setCardId}
                  mostrarPeriodo={format === 'PDF' && destino === 'card'}
                  mesReferencia={mesReferencia}
                  onChangeMesReferencia={handleMesReferencia}
                />

                <div className="flex justify-between gap-3">
                  <Button variant="ghost" onClick={() => setStep(format === 'OFX' || format === 'PDF' ? 'file' : 'map')} disabled={enviando}>Voltar</Button>
                  <Button disabled={parsedRows.length === 0 || enviando || !destinoEscolhido} onClick={() => void handleImport()}>
                    {enviando ? <Spinner size={16} /> : <Icon name="download" size={16} />}
                    {enviando ? ' Importando…' : ` Importar ${parsedRows.length - duplicates} transações`}
                  </Button>
                </div>

                {erroLeitura && (
                  <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 text-sm">
                    <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
                    <span>{erroLeitura}</span>
                  </div>
                )}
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

