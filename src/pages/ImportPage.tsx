// 🎨 [INÍCIO: PÁGINA - IMPORT]
import { Fragment, useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { Card } from '../components/ui/Card.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { Icon } from '../lib/icons.tsx';
import type { IconName } from '../lib/icons.tsx';
import { ImportFileModal } from '../components/import/ImportFileModal.tsx';
import type { ImportFormat } from '../components/import/ImportFileModal.tsx';
import { ImportBatchDetails } from '../components/import/ImportBatchDetails.tsx';
import { usosDosLotes } from '../services/pdfExtractModels.ts';
import { estruturaDoLote } from '../lib/pdfEstrutura.ts';
import { OpenFinanceModal } from '../components/import/OpenFinanceModal.tsx';
import { MercadoPagoModal } from '../components/import/MercadoPagoModal.tsx';
import { ItemActionsMenu } from '../components/ui/ItemActionsMenu.tsx';
import { Spinner } from '../components/ui/Spinner.tsx';
import {
  atualizarHistorico,
  describeMercadoPagoError,
  status as mercadoPagoStatus,
} from '../services/mercadoPago.ts';
import type { MercadoPagoStatus } from '../services/mercadoPago.ts';
import { tentarAteAcordar } from '../services/collection.ts';
import { precisaMostrarStatus, rotuloDoStatus } from '../lib/importStatus.ts';
import type { ImportJob } from '../types/index.ts';

// 🎨 [INÍCIO: PÁGINA - IMPORT - FORMAT KIND]
type FormatKind = 'file' | 'openfinance' | 'pdf' | 'fatura' | 'mercadopago';

const FORMATS: { title: string; desc: string; icon: IconName; color: string; kind: FormatKind }[] = [
  { title: 'OFX', desc: 'Extrato bancário padrão', icon: 'landmark', color: '#3b82f6', kind: 'file' },
  { title: 'CSV', desc: 'Arquivo texto separado por vírgulas', icon: 'file', color: '#22c55e', kind: 'file' },
  { title: 'Excel', desc: 'Planilhas .xlsx', icon: 'spreadsheet', color: '#3b82f6', kind: 'file' },
  { title: 'PDF Extrato', desc: 'Extrato em PDF com texto selecionável', icon: 'fileCheck', color: '#ef4444', kind: 'pdf' },
  // Mesmo ícone do "PDF Extrato" (a fatura também é um PDF): só o destino inicial muda (§3.3).
  { title: 'PDF Fatura do Cartão', desc: 'PDF da fatura (compras do cartão)', icon: 'fileCheck', color: '#8b5cf6', kind: 'fatura' },
  { title: 'Open Finance', desc: 'Conectar via APIs autorizadas', icon: 'plug', color: '#0ea5e9', kind: 'openfinance' },
];

/** Configuração de abertura do modal de arquivo: formato e destino inicial (§I1). */
// 🎨 [FIM: PÁGINA - IMPORT - FORMAT KIND]
// 🎨 [INÍCIO: PÁGINA - IMPORT - FILE MODAL CONFIG]
interface FileModalConfig {
  format: ImportFormat;
  destinoPadrao: 'account' | 'card';
}

/**
 * Card do Mercado Pago — integração **pessoal** do dono do servidor.
 *
 * Não entra na lista fixa: só aparece quando o backend confirma (`/mercadopago/status`) que
 * este usuário é o dono. Na versão comercializada a função fica desligada e este card não
 * existe para os demais usuários.
 */
const FORMATO_MERCADO_PAGO: { title: string; desc: string; icon: IconName; color: string; kind: FormatKind } = {
  title: 'Mercado Pago',
  desc: 'Atualizar histórico ou importar via API',
  icon: 'dollar',
  color: '#0ea5e9',
  kind: 'mercadopago',
};

/**
 * Detalhe por nível de duplicidade (tooltip da coluna "Duplicadas", §4.1).
 * `externalId`/FITID são identidade do provedor; `hash`/`similar` são heurística.
 */
const levelsTitle = (job: ImportJob): string | undefined => {
  if (!job.levels) return undefined;
  const { externalId, fitid, hash, similar } = job.levels;
  return `Por nível — externalId: ${externalId} · FITID: ${fitid} · hash: ${hash} · similar: ${similar}`;
};

/** Lotes de provedor não "devolvem" saldo ao desfazer: quem manda no valor é a fonte (§4.2). */
const avisoDoDesfazer = (job: ImportJob): string =>
  job.format === 'Open Finance' || job.format === 'Mercado Pago'
    ? ' O saldo desta conta vem da instituição/provedor: na próxima sincronização, o banco continuará considerando estas movimentações.'
    : '';
// 🎨 [FIM: PÁGINA - IMPORT - FILE MODAL CONFIG]

// 🎨 [INÍCIO: PÁGINA - IMPORT - IMPORT PAGE]
export const ImportPage: React.FC = () => {
  const { importJobs, categories, undoImport, formatDate, currentWorkspace, pushToast, refreshAfterSync } = useApp();
  const [fileConfig, setFileConfig] = useState<FileModalConfig | null>(null);
  const [ofOpen, setOfOpen] = useState(false);
  const [mpOpen, setMpOpen] = useState(false);
  const [mpEstado, setMpEstado] = useState<MercadoPagoStatus | null>(null);
  const [toUndo, setToUndo] = useState<ImportJob | null>(null);
  // Lote que está sendo DESFEITO agora (trava/segue o botão e mostra o spinner na linha).
  const [desfazendoId, setDesfazendoId] = useState<string | null>(null);
  // Lote aberto no detalhe EXPANSÍVEL (H1): só o lote aberto é calculado/renderizado (§11).
  const [loteAberto, setLoteAberto] = useState<string | null>(null);

  // O card do Mercado Pago só aparece para o dono configurado no backend. A chamada passa
  // pelo mesmo retry das coleções: no plano gratuito o Render hiberna e a primeira requisição
  // pode falhar — sem isso o card "sumia" e só voltava num novo carregamento da página.
  useEffect(() => {
    let ativo = true;
    tentarAteAcordar(() => mercadoPagoStatus())
      .then((estado) => {
        if (ativo) setMpEstado(estado);
      })
      .catch(() => {
        /* integração privada: sem resposta do backend, não mostra o card */
      });
    return () => {
      ativo = false;
    };
  }, []);

  const mpDisponivel = Boolean(mpEstado?.isOwner);

  const formatos = useMemo(
    () => (mpDisponivel ? [...FORMATS, FORMATO_MERCADO_PAGO] : FORMATS),
    [mpDisponivel],
  );

  /**
   * "Atualizar histórico": agrupa numa NOVA linha do Histórico os lançamentos do Mercado Pago que
   * o tempo real (webhook) trouxe e ainda não foram documentados. NÃO consulta o provedor — por
   * isso é instantâneo e não depende da API do Mercado Pago.
   */
  const atualizarHistoricoDoMercadoPago = async (): Promise<void> => {
    const workspaceId = currentWorkspace?.id;
    if (!workspaceId) {
      pushToast('Selecione um workspace antes de atualizar o histórico.', 'error');
      return;
    }
    try {
      const dados = await atualizarHistorico(workspaceId);
      // NADA PENDENTE: mostra o aviso e INTERROMPE. Não há o que recarregar nas telas — era o
      // recarregamento "a mais" que deixava a faixa "Sincronizando…" acesa depois do aviso.
      if (dados.documented === 0) {
        pushToast('O histórico já está atualizado — nada pendente.', 'info');
        return;
      }
      // Atualiza o ESTADO das telas (o serviço já recarregou o cache das coleções).
      await refreshAfterSync();
      pushToast(
        `Histórico atualizado: ${dados.documented} lançamento(s) documentado(s).`,
        'success',
      );
    } catch (falha) {
      pushToast(describeMercadoPagoError(falha), 'error');
    }
  };

  const handleCard = (kind: FormatKind, title: string) => {
    if (kind === 'openfinance') setOfOpen(true);
    else if (kind === 'mercadopago') setMpOpen(true);
    // PDF entra no mesmo fluxo de arquivo (a leitura acontece no servidor).
    else if (kind === 'pdf') setFileConfig({ format: 'PDF', destinoPadrao: 'account' });
    // "PDF Fatura do Cartão": o MESMO PDF, mas já aberto no destino Cartão (§3.3).
    else if (kind === 'fatura') setFileConfig({ format: 'PDF', destinoPadrao: 'card' });
    else setFileConfig({ format: title as ImportFormat, destinoPadrao: 'account' });
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Importações</h1>
          <p className="text-gray-500 dark:text-gray-400">Importe seus extratos e faturas</p>
        </div>
      </div>

      {/* Opções */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {formatos.map((item) => (
          <Card key={item.title} className="p-5 relative" onClick={() => handleCard(item.kind, item.title)}>
            {/*
              Menu do card do Mercado Pago (⋮): as duas AÇÕES da integração, com rótulo.
              "Atualizar histórico" documenta o que o tempo real já trouxe; "Importar do Mercado
              Pago" é o backfill (consulta a API). O `stopPropagation` interno do menu impede que
              o clique abra o card.
            */}
            {item.kind === 'mercadopago' && (
              <ItemActionsMenu
                className="absolute right-3 top-3 z-10"
                itemLabel="Mercado Pago"
                actions={[
                  {
                    label: 'Atualizar histórico',
                    icon: 'refresh',
                    onClick: () => { void atualizarHistoricoDoMercadoPago(); },
                  },
                  {
                    label: 'Importar do Mercado Pago',
                    icon: 'download',
                    onClick: () => setMpOpen(true),
                  },
                ]}
              />
            )}
            <div className="flex items-center gap-3 mb-2">
              <div className="w-12 h-12 rounded-xl flex items-center justify-center" style={{ backgroundColor: item.color + '20', color: item.color }}>
                <Icon name={item.icon} size={22} />
              </div>
              <div>
                <p className="font-semibold text-gray-900 dark:text-white">{item.title}</p>
                <p className="text-xs text-gray-500">{item.desc}</p>
              </div>
            </div>
          </Card>
        ))}
      </div>

      <Card className="p-6">
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Histórico de Importações</h3>
        {importJobs.length === 0 ? (
          <EmptyState icon="download" title="Nenhuma importação" description="Escolha um formato acima para importar seus dados." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50 dark:bg-gray-700/50">
                <tr>
                  <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase">Arquivo</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase hidden sm:table-cell">Formato</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase hidden md:table-cell">Data</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase">Encontradas</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase hidden sm:table-cell">Importadas</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase hidden sm:table-cell">Duplicadas</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase hidden sm:table-cell">Para conciliar</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase hidden sm:table-cell">Erros</th>
                  <th className="text-right px-4 py-3 text-xs font-medium text-gray-500 uppercase">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                {importJobs.map((item) => {
                  const aberto = loteAberto === item.id;
                  return (
                    <Fragment key={item.id}>
                      <tr className="hover:bg-gray-50 dark:hover:bg-gray-700/30">
                        <td className="px-4 py-3 text-sm text-gray-900 dark:text-white font-medium">
                          {item.file}
                          {/* F2: o selo só aparece quando o lote NÃO está no estado normal — lotes
                              síncronos já nascem concluídos e não precisam de rótulo. */}
                          {precisaMostrarStatus(item.status) && (
                            <span
                              title={item.error ?? undefined}
                              className="ml-2 align-middle text-[11px] px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300"
                            >
                              {rotuloDoStatus(item.status)}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden sm:table-cell">{item.format}</td>
                        <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden md:table-cell">{formatDate(item.date)}</td>
                        <td className="px-4 py-3 text-sm text-gray-900 dark:text-white font-medium">{item.found}</td>
                        <td className="px-4 py-3 text-sm text-green-600 font-medium hidden sm:table-cell">{item.imported}</td>
                        <td className="px-4 py-3 text-sm text-yellow-600 font-medium hidden sm:table-cell" title={levelsTitle(item)}>{item.duplicates}</td>
                        <td className="px-4 py-3 text-sm text-indigo-600 font-medium hidden sm:table-cell">{item.possible ?? 0}</td>
                        <td className="px-4 py-3 text-sm text-red-500 font-medium hidden sm:table-cell" title={item.errors > 0 ? 'Linhas que não puderam ser importadas.' : undefined}>{item.errors}</td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {/* Detalhe do lote (H1): vale para arquivo, Open Finance e Mercado Pago. */}
                          <button
                            onClick={() => setLoteAberto(aberto ? null : item.id)}
                            title={aberto ? 'Ocultar lançamentos do lote' : 'Ver lançamentos do lote'}
                            aria-label={aberto ? 'Ocultar lançamentos do lote' : 'Ver lançamentos do lote'}
                            aria-expanded={aberto}
                            className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg text-gray-400 hover:text-indigo-600 transition-colors"
                          >
                            <Icon name={aberto ? 'chevronUp' : 'chevronDown'} size={16} />
                          </button>
                          <button
                            onClick={() => setToUndo(item)}
                            disabled={desfazendoId === item.id}
                            title={desfazendoId === item.id ? 'Desfazendo…' : 'Desfazer'}
                            aria-label="Desfazer"
                            className="p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-gray-400 hover:text-red-600 transition-colors disabled:opacity-50"
                          >
                            {desfazendoId === item.id ? <Spinner size={16} /> : <Icon name="unlink" size={16} />}
                          </button>
                        </td>
                      </tr>
                      {aberto && (
                        <tr>
                          <td colSpan={9} className="p-0">
                            {/* §D10: lote importado com um modelo do usuário exibe a MESMA
                                estrutura configurada (Data | Descrição | Valor). */}
                            <ImportBatchDetails
                              job={item}
                              categories={categories}
                              estrutura={estruturaDoLote(item, usosDosLotes())}
                            />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {fileConfig && (
        <ImportFileModal
          isOpen
          onClose={() => setFileConfig(null)}
          format={fileConfig.format}
          destinoPadrao={fileConfig.destinoPadrao}
        />
      )}

      <OpenFinanceModal isOpen={ofOpen} onClose={() => setOfOpen(false)} />
      <MercadoPagoModal isOpen={mpOpen} onClose={() => setMpOpen(false)} status={mpEstado} />

      <ConfirmDialog
        isOpen={!!toUndo}
        title="Desfazer importação"
        message={toUndo ? `Desfazer "${toUndo.file}"? As ${toUndo.imported} transação(ões) importadas serão removidas.${avisoDoDesfazer(toUndo)}` : ''}
        confirmLabel="Desfazer"
        onConfirm={() => {
          if (!toUndo) return;
          const id = toUndo.id;
          setDesfazendoId(id);
          void undoImport(id).finally(() => setDesfazendoId(null));
        }}
        onClose={() => setToUndo(null)}
      />
    </div>
  );
};
// 🎨 [FIM: PÁGINA - IMPORT - IMPORT PAGE]
// 🎨 [FIM: PÁGINA - IMPORT]
