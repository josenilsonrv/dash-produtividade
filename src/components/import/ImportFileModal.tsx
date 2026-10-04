// 🎨 [INÍCIO: COMPONENTE - IMPORTFILEMODAL]
import { useEffect, useMemo, useRef, useState } from 'react';
import readXlsxFile from 'read-excel-file/browser';
import { Modal } from '../ui/Modal.tsx';
import { Button } from '../ui/Button.tsx';
import { Field, Input, Select } from '../ui/Field.tsx';
import { Icon } from '../../lib/icons.tsx';
import { useApp } from '../../context/AppContext.tsx';
import { parseAmount, parseCsv, parseDate } from '../../lib/csv.ts';
import { parseOfx } from '../../lib/ofx.ts';
import { previewDuplicatesRequest } from '../../services/imports.ts';
import { useConsultaFatiada } from '../../services/queries.ts';
import { contaPadrao } from '../../services/settings.ts';
import { analisarPdf, previewPdf } from '../../services/importPdf.ts';
import type { CandidatoIgnorado, PdfAnalise, PdfConfig } from '../../services/importPdf.ts';
import { PreviaDoLote } from './PreviaDoLote.tsx';
import {
  ajudaDoBotaoDaImportacao,
  avisoDeVolume,
  deveUsarFilaAssincrona,
  mostrarEditorDeColunas,
  rotuloDoBotaoDaImportacao,
} from '../../lib/importWindow.ts';
import { StatusDoLote } from './StatusDoLote.tsx';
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
import { mensagemDaFalhaDeImportacao } from '../../lib/importMessages.ts';
import { getCurrentMonth, todayISO } from '../../lib/format.ts';
import { anoDaReferencia } from '../../lib/faturaPeriodo.ts';
import type { Account, CreditCard, ImportJob, ImportJobStatusResposta } from '../../types/index.ts';

// 🎨 [INÍCIO: COMPONENTE - IMPORTFILEMODAL - IMPORT FORMAT]
export type ImportFormat = 'OFX' | 'CSV' | 'Excel' | 'PDF';
// 🎨 [FIM: COMPONENTE - IMPORTFILEMODAL - IMPORT FORMAT]


// 🎨 [INÍCIO: COMPONENTE - IMPORTFILEMODAL - IMPORT FILE MODAL PROPS]
export interface ImportFileModalProps {
  isOpen: boolean;
  onClose: () => void;
  format: ImportFormat;
  /**
   * Já abre no destino certo: o card "PDF Fatura do Cartão" abre em `card` (§3.3). Padrão: conta.
   */
  destinoPadrao?: DestinoDoLote;
}
// 🎨 [FIM: COMPONENTE - IMPORTFILEMODAL - IMPORT FILE MODAL PROPS]

// 🎨 [INÍCIO: COMPONENTE - IMPORTFILEMODAL - PARSED ROW]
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

/**
 * Passos da janela. A ESCOLHA DAS COLUNAS vive dentro do passo `preview` (§UX): não existe mais
 * a janela separada de configurador — o botão da janela nasce como "Aplicar" (relê o arquivo com
 * as colunas escolhidas) e, depois de aplicado, vira "Importar N transações".
 */
// 🎨 [FIM: COMPONENTE - IMPORTFILEMODAL - PARSED ROW]
// 🎨 [INÍCIO: COMPONENTE - IMPORTFILEMODAL - STEP]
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
// 🎨 [FIM: COMPONENTE - IMPORTFILEMODAL - STEP]
// 🎨 [INÍCIO: COMPONENTE - IMPORTFILEMODAL - SELETOR DE DESTINO PROPS]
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
// 🎨 [FIM: COMPONENTE - IMPORTFILEMODAL - SELETOR DE DESTINO PROPS]

// 🎨 [INÍCIO: COMPONENTE - IMPORTFILEMODAL - IMPORT FILE MODAL]
export const ImportFileModal: React.FC<ImportFileModalProps> = ({ isOpen, onClose, format, destinoPadrao }) => {
  const {
    accounts, cards, importTransactions, importarLoteAssincrono,
    currentWorkspace, formatCurrency,
  } =
    useApp();
  /** Total de lançamentos (para o aviso de volume) — do SERVIDOR, sem baixar a coleção (§4). */
  const { dados: contagemTx } = useConsultaFatiada<{ total: number }>('transactions/count', {});
  const totalTx = contagemTx?.total ?? 0;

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
  // Arquivo ORIGINAL selecionado (qualquer formato). Guardado porque o caminho ASSÍNCRONO (F2)
  // precisa reenviá-lo junto com o lote já coletado.
  const [arquivo, setArquivo] = useState<File | null>(null);
  // Estado do lote na FILA (F2): atualizado a cada leitura do `/status` enquanto processa.
  const [processando, setProcessando] = useState<ImportJobStatusResposta | null>(null);
  // Linhas que o parser do PDF deixou de fora (cabeçalho/resumo/pagamento) — Melhoria 2 (M2).
  // A contagem vem SEPARADA por significado (§T5): "fora da tabela" (ruído do documento) e
  // "não reconhecidas" (sem data/valor). Antes eram um número só, exibido com uma frase que
  // juntava as duas coisas — a tela mentia sobre o que exigia ação.
  const [foraDaTabela, setForaDaTabela] = useState(0);
  const [naoReconhecidas, setNaoReconhecidas] = useState(0);
  const [motivosIgnorados, setMotivosIgnorados] = useState<Record<string, number>>({});
  const [candidatosIgnorados, setCandidatosIgnorados] = useState<CandidatoIgnorado[]>([]);
  // ESTRUTURA do PDF (§3/§5): a análise alimenta o configurador; o modelo é a escolha do
  // usuário e só existe quando ele decide configurar. Sem nada disso, a extração é automática.
  const [analisePdf, setAnalisePdf] = useState<PdfAnalise | null>(null);
  const [modeloEstrutura, setModeloEstrutura] = useState<ModeloEstrutura | null>(null);
  const [modelosSalvos, setModelosSalvos] = useState<ModeloSalvo[]>([]);
  const [modeloReconhecido, setModeloReconhecido] = useState<ModeloSalvo | null>(null);
  const [salvarModelo, setSalvarModelo] = useState(false);
  const [nomeModelo, setNomeModelo] = useState('');
  const [configAplicada, setConfigAplicada] = useState<PdfConfig | null>(null);
  /**
   * A estrutura das colunas já foi APLICADA nesta janela?
   *
   * Falso = o botão principal é "Aplicar" (relê o arquivo com as colunas escolhidas). Verdadeiro =
   * o botão vira "Importar N transações". Trocar qualquer papel volta para "Aplicar": importar com
   * uma estrutura que não foi lida seria gravar com a leitura velha.
   */
  const [estruturaAplicada, setEstruturaAplicada] = useState(true);
  /** Avisos do servidor na prévia — inclusive a sugestão de configurar a estrutura (§28). */
  const [avisos, setAvisos] = useState<string[]>([]);
  /** Como o servidor leu o arquivo (`AUTOMATIC`, `USER_CONFIGURED`, `AUTOMATIC_GROUPED`...). */
  const [modoExtracao, setModoExtracao] = useState('');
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
    setArquivo(null);
    setProcessando(null);
    setForaDaTabela(0);
    setNaoReconhecidas(0);
    setMotivosIgnorados({});
    setCandidatosIgnorados([]);
    setAnalisePdf(null);
    setModeloEstrutura(null);
    setEstruturaAplicada(true);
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
  const lerPdf = async (
    file: File,
    mes: string = mesReferencia,
    config: PdfConfig | null = null,
  ): Promise<boolean> => {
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
      setAvisos(previa.avisos ?? []);
      setModoExtracao(previa.extractionMode ?? '');
      // Contagem SEPARADA por significado (§T5). `naoReconhecidas` cai no complemento quando o
      // servidor não separa (modo fatura) — a soma continua fechando com `ignored`.
      const fora = previa.foraDaTabela ?? 0;
      setForaDaTabela(fora);
      setNaoReconhecidas(previa.naoReconhecidas ?? Math.max(previa.ignored - fora, 0));
      setMotivosIgnorados(previa.motivos ?? {});
      setCandidatosIgnorados(previa.diagnostics?.ignoredCandidates ?? []);
      setConfigAplicada(config);
      periodoLido.current = mes;
      setStep('preview');
      return true;
    } catch (falha) {
      setErroLeitura(mensagemDaFalhaDeImportacao(falha));
      return false;
    } finally {
      setLendo(false);
    }
  };

  /**
   * Analisa a ESTRUTURA do PDF e JA mostra a previa com as colunas (§UX).
   *
   * Nao existe mais a janela de "quer configurar?": a escolha das colunas fica na propria janela
   * de importacao e e opcional — quem nao mexer em nada so clica em Importar depois de aplicar.
   * Um modelo salvo compativel e reconhecido aqui (§19).
   */
  const analisarEstrutura = async (file: File) => {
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
      // A previa ja entra com a extracao AUTOMATICA; o usuario mexe nas colunas se quiser e o
      // botao principal ("Aplicar") rele o arquivo com a escolha dele.
      const leu = await lerPdf(file, mesReferencia, null);
      setEstruturaAplicada(leu);
    } catch (falha) {
      // A analise pode falhar (backend ainda sem a rota, PDF que ela nao conseguiu ler): em vez de
      // deixar o usuario preso na tela de arquivo, seguimos na extracao AUTOMATICA de sempre —
      // ela propria mostra a mensagem quando o PDF tambem nao puder ser lido. Configurar continua
      // sendo opcional: nunca e pre-requisito para importar.
      console.info('[FinControl] analise da estrutura indisponivel; usando a extracao automatica.');
      const leu = await lerPdf(file, mesReferencia, null);
      setEstruturaAplicada(leu);
    } finally {
      setLendo(false);
    }
  };

  /** Modelo salvo compatível com o documento analisado (§19) — no máximo um é sugerido. */
  const modeloCompativelCom = (analise: PdfAnalise): ModeloSalvo | null =>
    listarModelos().find((modelo) => modeloCompativel(modelo, analise)) ?? null;

  /**
   * Usa um modelo salvo (§19) — o usuário ainda pode editar antes de aplicar.
   *
   * Fica na MESMA janela: o modelo é só preenchido nas colunas, e o botão volta para "Aplicar"
   * (importar com uma estrutura que não foi lida gravaria com a leitura anterior).
   */
  const usarModeloSalvo = (salvo: ModeloSalvo) => {
    setModeloEstrutura({
      mode: salvo.mode,
      columns: salvo.columns,
      lines: salvo.lines,
      groupDate: salvo.groupDate,
      organization: salvo.organization,
      signature: salvo.signature,
    });
    setEstruturaAplicada(false);
  };

  /** Troca de papel numa coluna/linha: a estrutura deixa de estar aplicada. */
  const alterarModelo = (novo: ModeloEstrutura) => {
    setModeloEstrutura(novo);
    setEstruturaAplicada(false);
  };

  const excluirModeloSalvo = (id: string) => {
    removerModeloSalvo(id);
    setModelosSalvos(listarModelos());
    setModeloReconhecido((atual) => (atual?.id === id ? null : atual));
  };

  /**
   * Aplica o modelo configurado: grava (se pedido) e RELÊ o arquivo com as colunas escolhidas.
   *
   * É o "Aplicar" do botão principal desta janela (§UX): o modelo orienta a leitura, quem valida o
   * resultado continua sendo o servidor (§13), e a prévia logo abaixo passa a refletir a escolha.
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
    const leu = await lerPdf(arquivoPdf, mesReferencia, config);
    // Só marca como aplicada quando a leitura DEU CERTO: se o servidor recusou a configuração
    // (422 com o motivo), o botão continua "Aplicar" — e a mensagem fica na tela.
    if (leu) setEstruturaAplicada(true);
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
    setArquivo(file);
    setProcessando(null);
    setErroLeitura(null);
    // Cada arquivo tem a própria contagem de linhas ignoradas (só o PDF preenche).
    setForaDaTabela(0);
    setNaoReconhecidas(0);
    setMotivosIgnorados({});
    setCandidatosIgnorados([]);
    // Arquivo novo = estrutura nova: nada aplicado até o usuário mandar aplicar.
    setEstruturaAplicada(true);

    if (format === 'OFX') {
      const entries = parseOfx(await file.text());
      setLinhasProntas(entries.map((e) => ({ ...e, date: e.date || todayISO() })));
      setStep('preview');
      return;
    }

    if (format === 'PDF') {
      // Destino CARTÃO é a FATURA: fluxo próprio, sem configurador (não mexemos nele — §34).
      // Destino CONTA é o extrato: analisa a estrutura e já mostra a prévia com as colunas (§UX).
      if (destino === 'card') await lerPdf(file);
      else await analisarEstrutura(file);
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

  // 🎨 [INÍCIO: COMPONENTE - IMPORTFILEMODAL - PREVIA DE DUPLICATAS DO SERVIDOR]
  const [duplicates, setDuplicates] = useState(0);
  useEffect(() => {
    const alvo = destinoDoLote(destino, accountId, cardId);
    const candidates = parsedRows.map((r) => ({
      date: r.date,
      amount: r.amount,
      description: r.description,
      accountId: alvo.accountId ?? '',
      cardId: alvo.cardId,
      // O workspace FAZ PARTE da identidade da duplicata (`sameWorkspace`).
      workspaceId: currentWorkspace?.id,
      fitid: r.fitid,
    }));
    if (candidates.length === 0) {
      setDuplicates(0);
      return;
    }
    let ativo = true;
    previewDuplicatesRequest({ workspaceId: currentWorkspace?.id, candidates })
      .then((resposta) => { if (ativo) setDuplicates(resposta.duplicates); })
      .catch(() => {});
    return () => { ativo = false; };
  }, [parsedRows, destino, accountId, cardId, currentWorkspace?.id]);
  // 🎨 [FIM: COMPONENTE - IMPORTFILEMODAL - PREVIA DE DUPLICATAS DO SERVIDOR]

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
   * O editor de colunas SÓ ajuda quando a análise encontrou uma coluna de DATA e uma de VALOR:
   * sem elas não há papel a atribuir nem coluna a ignorar.
   *
   * É o caso do extrato do Banco Inter, lido por DATA AGRUPADA (a data divide a linha com o saldo
   * do dia): a análise devolve colunas de texto sem cabeçalho e a extração vem do leitor de dia
   * agrupado (`AUTOMATIC_GROUPED`). Oferecer o editor ali seria ruído — melhor dizer por que não
   * há o que escolher.
   */
  /**
   * O editor de colunas aparece nesta janela? A REGRA mora em `importWindow.mostrarEditorDeColunas`
   * (pura e testada): deliberadamente NÃO exige que a análise tenha achado colunas de data/valor —
   * esconder o editor já causou a queixa de que "a seleção das colunas não está aparecendo".
   */
  const temEstrutura = mostrarEditorDeColunas({
    formato: format,
    destino,
    temAnalise: Boolean(analisePdf),
    temModelo: Boolean(modeloEstrutura),
  });
  /** O extrato foi lido pela data agrupada? (§recall de outros bancos) */
  const lidoPorDataAgrupada = modoExtracao === 'AUTOMATIC_GROUPED';
  /**
   * Aviso de VOLUME: a gravação do lote cresce com `linhas × histórico` (medido). Avisar antes é
   * melhor do que o usuário esperar o tempo máximo e receber "tempo esgotado" sem explicação.
   */
  /**
   * Vai pela FILA (F2)? Lote acima do orçamento de ingestão E com o arquivo em mãos (o upload
   * precisa dele). Nesse caso o aviso de volume perde o sentido: o lote não fica preso no POST.
   */
  const vaiParaAFila =
    deveUsarFilaAssincrona(parsedRows.length, totalTx) && Boolean(arquivo);
  const avisoVolume = vaiParaAFila
    ? null
    : avisoDeVolume(parsedRows.length, totalTx);
  const pendenciaDaEstrutura =
    temEstrutura && modeloEstrutura ? pendenciasDoModelo(modeloEstrutura) : null;
  /** Enquanto a estrutura escolhida não foi lida, o botão principal é "Aplicar". */
  const aguardandoAplicar = temEstrutura && !estruturaAplicada;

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
    setProcessando(null);
    setErroLeitura(null);
    try {
      const cardIdDoLote = destinoDoLote(destino, accountId, cardId).cardId;
      const meta = {
        file: fileName || `Importação ${format}`,
        format,
      };
      // F2: lote acima do orçamento de ingestão vai pela FILA (o arquivo ORIGINAL + os itens já
      // coletados). O caminho síncrono continua valendo para os lotes pequenos.
      const job =
        vaiParaAFila && arquivo
          ? await importarLoteAssincrono(
              { file: arquivo, items, meta, cardId: cardIdDoLote },
              setProcessando,
            )
          : await importTransactions(items, meta, cardIdDoLote);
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
      setErroLeitura(mensagemDaFalhaDeImportacao(falha));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`Importar ${format}`} size="lg">
      <div className="space-y-5">
        {/* DESTINO do ambiente (Modelo A): a importação vai SEMPRE para o workspace ATUAL. Para
            importar no Pessoal ou na Empresa, troque no seletor de workspace do topo — por isso o
            aviso aparece em TODAS as etapas. Os ambientes seguem isolados por `workspaceId`. */}
        {currentWorkspace && (
          <div className="flex items-center gap-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 px-3 py-2 text-xs text-gray-600 dark:text-gray-300">
            <Icon name={currentWorkspace.type === 'business' ? 'building' : 'user'} size={14} className="shrink-0" />
            <span>
              Importando para:{' '}
              <span className="font-medium text-gray-900 dark:text-white">{currentWorkspace.name}</span>{' '}
              ({currentWorkspace.type === 'business' ? 'Empresa' : 'Pessoal'})
            </span>
          </div>
        )}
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
                {/* Prévia conferível (§T2/§T5): contagens SEPARADAS por significado, TODAS as
                    linhas lidas (sem o corte de 50) e o detalhamento do que ficou de fora. */}
                <PreviaDoLote
                  linhas={parsedRows}
                  duplicadas={duplicates}
                  foraDaTabela={foraDaTabela}
                  naoReconhecidas={naoReconhecidas}
                  motivos={motivosIgnorados}
                  ignorados={candidatosIgnorados}
                  formatCurrency={formatCurrency}
                />

                {vaiParaAFila && !enviando && (
                  <div className="flex items-start gap-2 p-3 rounded-xl bg-indigo-50 dark:bg-indigo-900/20 text-indigo-700 dark:text-indigo-300 text-sm">
                    <Icon name="download" size={16} className="mt-0.5 shrink-0" />
                    <span>
                      Lote grande: a importação vai para a fila do servidor e o app continua livre.
                      Acompanhe o estado em{' '}
                      <span className="font-medium">Importações → Histórico</span>.
                    </span>
                  </div>
                )}

                <StatusDoLote
                  enviando={enviando}
                  vaiParaAFila={vaiParaAFila}
                  processando={processando}
                />

                {avisoVolume && (
                  <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 text-sm">
                    <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
                    <span>{avisoVolume}</span>
                  </div>
                )}

                {/* A ESCOLHA DAS COLUNAS fica ABAIXO da lista (§UX): o usuário confere as
                    movimentações lidas e, logo depois, diz quais colunas entram. Sem a janela
                    separada de configurador ("Salvar") que confundia o fluxo, e sem repetir as
                    movimentações aqui — nesta seção aparecem só as LEGENDAS. */}
                {temEstrutura && analisePdf && modeloEstrutura && (
                  <div className="space-y-3 rounded-xl border border-gray-200 dark:border-gray-700 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium text-gray-900 dark:text-white">
                        Colunas do documento
                      </p>
                      {modeloReconhecido && (
                        <p className="flex flex-wrap items-center gap-2 text-xs text-indigo-600 dark:text-indigo-300">
                          <Icon name="badgeCheck" size={14} />
                          <span>
                            Modelo reconhecido:{' '}
                            <span className="font-medium">{modeloReconhecido.nome}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => usarModeloSalvo(modeloReconhecido)}
                            className="underline underline-offset-2"
                          >
                            Usar modelo
                          </button>
                        </p>
                      )}
                    </div>
                    <p className="text-xs text-gray-400 dark:text-gray-500">
                      Escolha as <span className="font-medium">colunas que devem entrar</span> na
                      importação — o que ficar como <span className="font-medium">Ignorar</span> não
                      vira movimentação (é assim que saldo e ID da operação deixam de ser lidos como
                      lançamento). Ajuste abaixo e clique em Aplicar para reler o arquivo.
                    </p>
                    {/* Aviso (não substitui o editor): quando a leitura veio da data agrupada, a
                        análise pode nao ter colunas de data/valor — mas quem decide o que serve e
                        o usuario, entao o editor continua disponivel. */}
                    {lidoPorDataAgrupada && (
                      <p className="text-xs text-gray-400 dark:text-gray-500">
                        Este extrato vem sendo lido pela data e pelo valor de cada linha (a data
                        divide a linha com o saldo do dia). As colunas abaixo são o que a análise
                        enxergou — dá para ajustar mesmo assim.
                      </p>
                    )}
                    <EstruturadorExtrato
                      analise={analisePdf}
                      modelo={modeloEstrutura}
                      onChangeModelo={alterarModelo}
                      modelosSalvos={modelosSalvos}
                      onUsarModelo={usarModeloSalvo}
                      onExcluirModelo={excluirModeloSalvo}
                      salvar={salvarModelo}
                      onChangeSalvar={setSalvarModelo}
                      nomeModelo={nomeModelo}
                      onChangeNomeModelo={setNomeModelo}
                    />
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
                    </div>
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

                <div className="flex justify-between gap-3">
                  <Button variant="ghost" onClick={() => setStep(format === 'OFX' || format === 'PDF' ? 'file' : 'map')} disabled={enviando || lendo}>Voltar</Button>
                  <div className="flex flex-col items-end gap-1">
                    {/* Botão principal: "Aplicar" (relê com as colunas escolhidas) -> "Importar N
                        transações" (grava o lote). Ver `src/lib/importWindow.ts`. */}
                    <Button
                      disabled={
                        enviando ||
                        lendo ||
                        (aguardandoAplicar
                          ? Boolean(pendenciaDaEstrutura)
                          : parsedRows.length === 0 || !destinoEscolhido)
                      }
                      onClick={() =>
                        aguardandoAplicar ? void aplicarConfiguracao() : void handleImport()
                      }
                    >
                      {enviando || lendo ? (
                        <Spinner size={16} />
                      ) : (
                        <Icon name={aguardandoAplicar ? 'check' : 'download'} size={16} />
                      )}
                      {rotuloDoBotaoDaImportacao({
                        aguardandoAplicar,
                        lendo,
                        enviando,
                        quantidade: parsedRows.length - duplicates,
                      })}
                    </Button>
                    {ajudaDoBotaoDaImportacao({
                      aguardandoAplicar,
                      pendencia: pendenciaDaEstrutura,
                    }) && (
                      <p className="text-xs text-gray-400 dark:text-gray-500 max-w-xs text-right">
                        {ajudaDoBotaoDaImportacao({
                          aguardandoAplicar,
                          pendencia: pendenciaDaEstrutura,
                        })}
                      </p>
                    )}
                  </div>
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
// 🎨 [FIM: COMPONENTE - IMPORTFILEMODAL - IMPORT FILE MODAL]

// 🎨 [FIM: COMPONENTE - IMPORTFILEMODAL]
