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
import { contaPadrao } from '../../services/settings.ts';
import { analisarPdf, previewPdf } from '../../services/importPdf.ts';
import type { PdfAnalise, PdfConfig } from '../../services/importPdf.ts';
import {
  configDoModelo,
  modeloCompativel,
  modeloDeColunas,
  modeloDeLinhas,
  pendenciasDoModelo,
} from '../../lib/pdfEstrutura.ts';
import type { ModeloEstrutura } from '../../lib/pdfEstrutura.ts';
import {
  listarModelos,
  registrarUsoDoLote,
  removerModelo as removerModeloSalvo,
  salvarModelo as persistirModelo,
} from '../../services/pdfExtractModels.ts';
import type { ModeloSalvo } from '../../services/pdfExtractModels.ts';
import { EstruturadorExtrato } from './EstruturadorExtrato.tsx';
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

type Step = 'file' | 'map' | 'preview' | 'estrutura-oferta' | 'estrutura';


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
  const { accounts, cards, transactions, importTransactions, currentWorkspace, formatCurrency } =
    useApp();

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
  const [lendo, setLendo] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erroLeitura, setErroLeitura] = useState<string | null>(null);
  // Mês/ano de referência da fatura (§6/M1) e o arquivo guardado para permitir a re-leitura.
  const [mesReferencia, setMesReferencia] = useState(getCurrentMonth());
  const [arquivoPdf, setArquivoPdf] = useState<File | null>(null);
  // Linhas que o parser do PDF ignorou (cabeçalho/resumo/pagamento) — Melhoria 2 (M2).
  const [ignoradas, setIgnoradas] = useState(0);
  // ESTRUTURA do PDF (§3/§5): a análise alimenta o configurador; o modelo é a escolha do
  // usuário e só existe quando ele decide configurar. Sem nada disso, a extração é automática.
  const [analisePdf, setAnalisePdf] = useState<PdfAnalise | null>(null);
  const [modeloEstrutura, setModeloEstrutura] = useState<ModeloEstrutura | null>(null);
  const [modelosSalvos, setModelosSalvos] = useState<ModeloSalvo[]>([]);
  const [modeloReconhecido, setModeloReconhecido] = useState<ModeloSalvo | null>(null);
  const [salvarModelo, setSalvarModelo] = useState(false);
  const [nomeModelo, setNomeModelo] = useState('');
  const [configAplicada, setConfigAplicada] = useState<PdfConfig | null>(null);
  /** Avisos do servidor na prévia — inclusive a sugestão de configurar a estrutura (§28). */
  const [avisos, setAvisos] = useState<string[]>([]);
  // Último mês/ano com que o PDF foi lido: trocar o campo NÃO pode re-ler em laço (§11).
  const periodoLido = useRef('');
  // O reset roda UMA vez por abertura (ver comentário no efeito abaixo).
  const jaResetou = useRef(false);

  /**
   * Zera o estado a cada ABERTURA da modal.
   *
   * As dependências são SÓ `isOpen` de propósito. `accounts`/`cards` vêm do `AppContext`, que os
   * monta com `.filter(...)` — um array NOVO a cada render do provider (toast, tempo real, sync de
   * qualquer coleção). Com eles na lista de dependências, este efeito re-disparava em qualquer
   * re-render e devolvia a modal ao passo `file`, apagando a análise da estrutura e o modelo em
   * configuração: era a janela de configuração do extrato "sumindo".
   *
   * Como a modal é desmontada ao fechar (`ImportPage`/`ReconciliationPage` só a renderizam com
   * config ativa), o reset é defensivo — e o preenchimento de conta/cartão padrão fica no efeito
   * seguinte, que nunca apaga nada.
   */
  useEffect(() => {
    if (!isOpen) {
      jaResetou.current = false;
      return;
    }
    if (jaResetou.current) return;
    jaResetou.current = true;
    setStep('file');
    setFileName('');
    setHeaders([]);
    setRows([]);
    setLinhasProntas([]);
    setDateCol(-1);
    setAmountCol(-1);
    setDescCol(-1);
    setResult(null);
    setErroLeitura(null);
    setLendo(false);
    setEnviando(false);
    setMesReferencia(getCurrentMonth());
    setArquivoPdf(null);
    setIgnoradas(0);
    setAnalisePdf(null);
    setModeloEstrutura(null);
    setModeloReconhecido(null);
    setSalvarModelo(false);
    setNomeModelo('');
    setConfigAplicada(null);
    setAvisos([]);
    // Modelos salvos (§18) lidos uma vez ao abrir a modal.
    setModelosSalvos(listarModelos());
    periodoLido.current = '';
    // Destino inicial (§I1): o card "Fatura do cartão" já abre em `card`.
    setDestino(destinoPadrao ?? 'account');
  }, [isOpen, destinoPadrao]);

  /**
   * Preenche a CONTA/CARTÃO padrão (§48/§I1) quando os dados chegam — sem limpar nada.
   *
   * Roda a cada mudança de `accounts`/`cards`, mas só age quando o campo está VAZIO: uma vez
   * preenchido, sai sem tocar no estado (por isso não pode "sumir" com o que o usuário escolheu).
   */
  useEffect(() => {
    if (!isOpen) return;
    if (!accountId && accounts.length > 0) setAccountId(contaPadrao(accounts));
    if (!cardId && destino === 'card' && cards.length > 0) setCardId(cards[0]?.id ?? '');
  }, [isOpen, accounts, cards, accountId, cardId, destino]);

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
   *
   * `config` é o MODELO do usuário (§5): quando vem, orienta a extração; quando é `null`, a
   * leitura é automática (configurar nunca é obrigatório).
   */
  const lerPdf = async (file: File, mes: string = mesReferencia, config: PdfConfig | null = null) => {
    setArquivoPdf(file);
    setLendo(true);
    setErroLeitura(null);
    try {
      const previa = await previewPdf(file, currentWorkspace?.id ?? '', {
        modo: destino === 'card' ? 'fatura' : 'extrato',
        anoPadrao: anoDaReferencia(mes),
        cardId: destino === 'card' ? cardId : undefined,
        config,
      });
      if (previa.fileName) setFileName(previa.fileName);
      setLinhasProntas(previa.rows.map((row) => ({ ...row, date: row.date || todayISO() })));
      setIgnoradas(previa.ignored);
      setAvisos(previa.avisos ?? []);
      setConfigAplicada(config);
      periodoLido.current = mes;
      setStep('preview');
    } catch (falha) {
      setErroLeitura(falha instanceof Error ? falha.message : String(falha));
    } finally {
      setLendo(false);
    }
  };

  /**
   * Analisa a ESTRUTURA do PDF e oferece o configurador (§3). Nada é obrigatório: a tela só
   * mostra a pergunta e o usuário decide. Um modelo salvo compatível é reconhecido aqui (§19).
   */
  const oferecerEstruturador = async (file: File) => {
    setArquivoPdf(file);
    setLendo(true);
    setErroLeitura(null);
    try {
      const analise = await analisarPdf(file, currentWorkspace?.id ?? '', {
        anoPadrao: anoDaReferencia(mesReferencia),
      });
      if (analise.fileName) setFileName(analise.fileName);
      setAnalisePdf(analise);
      setModeloReconhecido(modeloCompativelCom(analise));
      setModeloEstrutura(
        analise.columns.length > 0
          ? modeloDeColunas(analise.columns, {
              organization: analise.organization,
              signature: analise.signature,
            })
          : modeloDeLinhas(analise.lines, {
              organization: analise.organization,
              signature: analise.signature,
              groupDate: analise.organization === 'GROUPED_DATE',
            }),
      );
      setNomeModelo(
        analise.columns.some((coluna) => coluna.header)
          ? `Extrato — ${analise.columns
              .map((coluna) => coluna.header)
              .filter(Boolean)
              .slice(0, 3)
              .join(' / ')}`
          : 'Modelo de extração',
      );
      setStep('estrutura-oferta');
    } catch (falha) {
      // A analise pode falhar (backend ainda sem a rota, PDF que ela nao conseguiu ler): em vez de
      // deixar o usuario preso na tela de arquivo, seguimos na extracao AUTOMATICA de sempre —
      // ela propria mostra a mensagem quando o PDF tambem nao puder ser lido. Configurar continua
      // sendo opcional: nunca e pre-requisito para importar.
      console.info('[FinControl] analise da estrutura indisponivel; usando a extracao automatica.');
      await lerPdf(file, mesReferencia, null);
    } finally {
      setLendo(false);
    }
  };

  /** Modelo salvo compatível com o documento analisado (§19) — no máximo um é sugerido. */
  const modeloCompativelCom = (analise: PdfAnalise): ModeloSalvo | null =>
    listarModelos().find((modelo) => modeloCompativel(modelo, analise)) ?? null;

  /** Aplica um modelo salvo no configurador (§19) — o usuário ainda pode editar antes. */
  const usarModeloSalvo = (salvo: ModeloSalvo) => {
    setModeloEstrutura({
      mode: salvo.mode,
      columns: salvo.columns,
      lines: salvo.lines,
      groupDate: salvo.groupDate,
      organization: salvo.organization,
      signature: salvo.signature,
    });
    setStep('estrutura');
  };

  const excluirModeloSalvo = (id: string) => {
    removerModeloSalvo(id);
    setModelosSalvos(listarModelos());
    setModeloReconhecido((atual) => (atual?.id === id ? null : atual));
  };

  /**
   * Aplica o modelo configurado: grava (se pedido), extrai com ele e mostra a prévia normal (§17).
   * O modelo orienta a leitura; quem valida o resultado continua sendo o servidor (§13).
   */
  const aplicarConfiguracao = async () => {
    if (!arquivoPdf || !modeloEstrutura) return;
    if (pendenciasDoModelo(modeloEstrutura)) return;
    const config = configDoModelo(modeloEstrutura);
    if (salvarModelo) {
      persistirModelo({
        nome: nomeModelo,
        signature: analisePdf?.signature ?? '',
        organization: analisePdf?.organization ?? 'UNKNOWN',
        mode: modeloEstrutura.mode,
        columns: modeloEstrutura.columns,
        lines: modeloEstrutura.lines,
        groupDate: modeloEstrutura.groupDate,
      });
      setModelosSalvos(listarModelos());
    }
    await lerPdf(arquivoPdf, mesReferencia, config);
  };

  /**
   * Trocar o mês/ano da fatura RE-LÊ o PDF já escolhido (§6/M1): o ano das datas `dd/mm` muda.
   * Só no destino cartão e só quando o valor realmente muda (guarda contra laço — §11).
   */
  const handleMesReferencia = (valor: string) => {
    setMesReferencia(valor);
    if (!arquivoPdf || destino !== 'card') return;
    if (valor === periodoLido.current) return;
    void lerPdf(arquivoPdf, valor, configAplicada);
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
      // Destino CARTÃO é a FATURA: fluxo próprio, sem configurador (não mexemos nele — §34).
      // Destino CONTA é o extrato: analisa a estrutura e OFERECE configurar (§3), sem obrigar.
      if (destino === 'card') await lerPdf(file);
      else await oferecerEstruturador(file);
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
   *
   * A PRÉVIA não categoriza (§D8): a categoria é resolvida no FLUXO (`ingerir_lote`), como já
   * acontecia quando nenhum override era enviado, e o usuário reclassifica depois (no lançamento
   * ou na Conciliação). Por isso a tabela da prévia não tem mais a coluna Categoria.
   */
  const destinoEscolhido = destino === 'card' ? Boolean(cardId) : Boolean(accountId);

  /**
   * Envia o lote ao SERVIDOR (§2.4). A PRÉVIA fica no cliente; a GRAVAÇÃO, a deduplicação, a
   * categoria final, o saldo, o `ImportJob` e o pareamento são do backend (`ingerir_lote`).
   *
   * Quando o usuário configurou a estrutura, o lote fica associado ao MODELO usado (§D10) — é o
   * que faz o detalhe expandido exibir a mesma estrutura que ele definiu.
   */
  const handleImport = async () => {
    const items = montarItensDoLote(parsedRows, destino, accountId, cardId);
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
      if (configAplicada && modeloEstrutura) {
        registrarUsoDoLote(job.id, {
          nome: salvarModelo && nomeModelo ? nomeModelo : 'Estrutura configurada',
          mode: modeloEstrutura.mode,
          columns: modeloEstrutura.columns,
          lines: modeloEstrutura.lines,
        });
      }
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

        {step === 'estrutura-oferta' && analisePdf && (
          <>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Analisamos <span className="font-medium">{fileName}</span> e identificamos a estrutura
              do documento.
            </p>

            <div className="p-4 rounded-xl bg-gray-50 dark:bg-gray-700/40 space-y-2">
              <p className="text-sm font-medium text-gray-900 dark:text-white">
                Configurar estrutura do extrato?
              </p>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Você pode indicar onde estão <span className="font-medium">Data</span>,{' '}
                <span className="font-medium">Descrição</span> e{' '}
                <span className="font-medium">Valor</span> para aumentar a precisão da extração e
                evitar que informações como saldo sejam interpretadas como movimentações. Esta
                etapa é opcional.
              </p>

              {modeloReconhecido && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-indigo-600 dark:text-indigo-300">
                  <Icon name="badgeCheck" size={14} />
                  <span>
                    Modelo de extração reconhecido: <span className="font-medium">{modeloReconhecido.nome}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => usarModeloSalvo(modeloReconhecido)}
                    className="underline underline-offset-2"
                  >
                    Usar modelo
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep('estrutura')}
                    className="underline underline-offset-2"
                  >
                    Editar configuração
                  </button>
                </div>
              )}

              {analisePdf.avisos.length > 0 && (
                <ul className="space-y-1">
                  {analisePdf.avisos.map((aviso, indice) => (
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
            </div>

            <div className="flex flex-wrap justify-between gap-3">
              <Button variant="secondary" onClick={onClose}>
                Cancelar
              </Button>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="ghost"
                  disabled={lendo}
                  onClick={() => {
                    if (arquivoPdf) void lerPdf(arquivoPdf, mesReferencia, null);
                  }}
                >
                  Continuar automaticamente
                </Button>
                <Button onClick={() => setStep('estrutura')} disabled={lendo}>
                  Configurar estrutura
                </Button>
              </div>
            </div>
          </>
        )}

        {step === 'estrutura' && analisePdf && modeloEstrutura && (
          <>
            <EstruturadorExtrato
              analise={analisePdf}
              modelo={modeloEstrutura}
              onChangeModelo={setModeloEstrutura}
              modelosSalvos={modelosSalvos}
              onUsarModelo={usarModeloSalvo}
              onExcluirModelo={excluirModeloSalvo}
              salvar={salvarModelo}
              onChangeSalvar={setSalvarModelo}
              nomeModelo={nomeModelo}
              onChangeNomeModelo={setNomeModelo}
              onAplicar={() => void aplicarConfiguracao()}
              onCancelar={() => {
                if (arquivoPdf) void lerPdf(arquivoPdf, mesReferencia, null);
              }}
              aplicando={lendo}
            />
            {/* O erro da EXTRAÇÃO aparece AQUI: sem isto, um mapa que não casa com o PDF não
                dava sinal nenhum ao clicar em Salvar (a modal ficava parada). */}
            {erroLeitura && (
              <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 text-sm">
                <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
                <span>{erroLeitura}</span>
              </div>
            )}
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

                {/* M2 (§7): o parser do PDF ignora cabeçalho, resumo e rodapé — avisar quando há. */}
                {ignoradas > 0 && (
                  <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 text-sm">
                    <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
                    <div className="space-y-1">
                      <p>
                        {ignoradas} linha(s) ficaram fora (resumo, cabeçalho ou rodapé). Confira se
                        <span className="font-medium"> todas as movimentações apareceram</span> —
                        se faltar alguma, use &ldquo;Configurar estrutura&rdquo;.
                      </p>
                      {format === 'PDF' && destino === 'account' && analisePdf && (
                        <button
                          type="button"
                          onClick={() => setStep('estrutura')}
                          className="font-medium underline underline-offset-2"
                        >
                          Configurar estrutura
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* §28: baixa confiança do extrator sugere configurar a estrutura, sem obrigar. */}
                {avisos.length > 0 && (
                  <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 text-sm">
                    <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
                    <div className="space-y-1">
                      {avisos.map((aviso, indice) => (
                        <p key={indice}>{aviso}</p>
                      ))}
                      {format === 'PDF' && destino === 'account' && analisePdf && (
                        <button
                          type="button"
                          onClick={() => setStep('estrutura')}
                          className="font-medium underline underline-offset-2"
                        >
                          Configurar estrutura
                        </button>
                      )}
                    </div>
                  </div>
                )}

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
                      {parsedRows.slice(0, 50).map((r, i) => (
                        <tr key={i}>
                          <td className="px-3 py-2 text-sm text-gray-600 dark:text-gray-300 whitespace-nowrap">{r.date}</td>
                          <td className="px-3 py-2 text-sm text-gray-900 dark:text-white">{r.description}</td>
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

