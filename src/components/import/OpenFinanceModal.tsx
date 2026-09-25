// 🎨 [INÍCIO: COMPONENTE - OPENFINANCEMODAL]
import { useEffect, useRef, useState } from 'react';
import type { ComponentType } from 'react';
import { Modal } from '../ui/Modal.tsx';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../../lib/icons.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { useApp } from '../../context/AppContext.tsx';
import {
  createConnectToken,
  describeOpenFinanceError,
  listConnections,
  refreshConnections,
  registerConnection,
  revokeConnection,
  syncConnection,
} from '../../services/openFinance.ts';
import type { SyncSummary } from '../../services/openFinance.ts';
import { pareceChunkDesatualizado } from '../../lib/chunkLoad.ts';
import { formatDate } from '../../lib/format.ts';
import type { OpenFinanceConnection } from '../../types/index.ts';

// 🎨 [INÍCIO: COMPONENTE - OPENFINANCEMODAL - OPEN FINANCE MODAL PROPS]
export interface OpenFinanceModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/** Marca de "já recarreguei por chunk desatualizado" — na sessão, para não virar loop. */
const MARCA_DE_RECARGA = 'fincontrol:recarga-por-chunk';

/** Recarrega a página UMA vez (retorna `true` se o reload foi disparado). */
// 🎨 [FIM: COMPONENTE - OPENFINANCEMODAL - OPEN FINANCE MODAL PROPS]
// 🎨 [INÍCIO: COMPONENTE - OPENFINANCEMODAL - RECARREGAR UMA VEZ]
function recarregarUmaVez(): boolean {
  try {
    if (sessionStorage.getItem(MARCA_DE_RECARGA)) return false;
    sessionStorage.setItem(MARCA_DE_RECARGA, '1');
  } catch {
    return false; // storage indisponível: não arrisca recarregar às cegas
  }
  window.location.reload();
  return true;
}

/** O import deu certo: o bundle atual está completo, então a marca pode sair. */
// 🎨 [FIM: COMPONENTE - OPENFINANCEMODAL - RECARREGAR UMA VEZ]
// 🎨 [INÍCIO: COMPONENTE - OPENFINANCEMODAL - LIMPAR MARCA DE RECARGA]
function limparMarcaDeRecarga(): void {
  try {
    sessionStorage.removeItem(MARCA_DE_RECARGA);
  } catch {
    /* ignora */
  }
}

/**
 * Props mínimas do widget Pluggy Connect.
 *
 * Declaradas aqui em vez de importar os tipos do pacote: o widget entra por **import
 * dinâmico** (só é baixado quando alguém vai conectar, e não roda no SSR do smoke), então o
 * tipo precisa estar disponível sem carregar o módulo.
 */
/** Item do Pluggy como o widget o devolve (só o que usamos). */
// 🎨 [FIM: COMPONENTE - OPENFINANCEMODAL - LIMPAR MARCA DE RECARGA]
// 🎨 [INÍCIO: COMPONENTE - OPENFINANCEMODAL - PLUGGY ITEM]
interface PluggyItem {
  id: string;
  status?: string;
  executionStatus?: string;
  error?: unknown;
  connector?: { id?: number; name?: string } | null;
}
// 🎨 [FIM: COMPONENTE - OPENFINANCEMODAL - PLUGGY ITEM]

// 🎨 [INÍCIO: COMPONENTE - OPENFINANCEMODAL - PLUGGY CONNECT PROPS]
interface PluggyConnectProps {
  connectToken: string;
  includeSandbox?: boolean;
  /** Abre o OAuth no navegador do sistema (provedores que recusam iframe). */
  forceOauthInBrowser?: boolean;
  onSuccess: (dados: { item: { id: string } }) => void;
  onError: (falha: { message?: string; data?: { item?: PluggyItem } }) => void;
  onClose: () => void;
  /**
   * Eventos do widget. Usamos `ITEM_RESPONSE` como rede de segurança do `onSuccess`: nos
   * fluxos OAuth com redirecionamento (celular) o `onSuccess` pode não disparar, mas o item
   * continua sendo reportado a cada consulta de status.
   */
  onEvent?: (payload: {
    event?: string;
    item?: PluggyItem;
    connector?: { id?: number; name?: string } | null;
  }) => void;
}
// 🎨 [FIM: COMPONENTE - OPENFINANCEMODAL - PLUGGY CONNECT PROPS]

// 🎨 [INÍCIO: COMPONENTE - OPENFINANCEMODAL - PLUGGY CONNECT COMPONENT]
type PluggyConnectComponent = ComponentType<PluggyConnectProps>;

const STATUS: Record<OpenFinanceConnection['status'], { rotulo: string; classe: string }> = {
  connecting: { rotulo: 'Conectando…', classe: 'text-amber-600 dark:text-amber-400' },
  connected: { rotulo: 'Conectada', classe: 'text-emerald-600 dark:text-emerald-400' },
  error: { rotulo: 'Com erro', classe: 'text-red-600 dark:text-red-400' },
  revoked: { rotulo: 'Revogada', classe: 'text-gray-500 dark:text-gray-400' },
  expired: { rotulo: 'Consentimento expirado', classe: 'text-amber-600 dark:text-amber-400' },
};

/**
 * Open Finance (Pluggy).
 *
 * O usuário conecta a conta no **widget oficial** da Pluggy, que cuida de escolher a
 * instituição, validar credenciais e pedir o MFA. O app nunca vê senha de banco: recebe só
 * o `itemId` no fim e pede ao backend para sincronizar.
 */
// 🎨 [FIM: COMPONENTE - OPENFINANCEMODAL - PLUGGY CONNECT COMPONENT]
// 🎨 [INÍCIO: COMPONENTE - OPENFINANCEMODAL - OPEN FINANCE MODAL]
export const OpenFinanceModal: React.FC<OpenFinanceModalProps> = ({ isOpen, onClose }) => {
  const { currentWorkspace, pushToast, refreshAfterSync } = useApp();
  const [connections, setConnections] = useState<OpenFinanceConnection[]>([]);
  const [widget, setWidget] = useState<PluggyConnectComponent | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [sandbox, setSandbox] = useState(false);
  const [forcarOauthNoNavegador, setForcarOauthNoNavegador] = useState(false);
  const [ocupado, setOcupado] = useState<'conectar' | 'sincronizar' | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [resumo, setResumo] = useState<SyncSummary | null>(null);
  const [aRevogar, setARevogar] = useState<OpenFinanceConnection | null>(null);
  // Evita registrar a MESMA conexão duas vezes (o widget pode mandar `onSuccess` e
  // `ITEM_RESPONSE` para o mesmo item).
  const conexaoEmAndamento = useRef<string | null>(null);

  const workspaceId = currentWorkspace?.id ?? '';

  useEffect(() => {
    if (!isOpen) return;
    setConnections(listConnections());
    setErro(null);
    setResumo(null);
    setToken(null);
    setWidget(null);
    // O item leva alguns segundos para ficar PRONTO na Pluggy: reconciliar o status ao abrir
    // evita mostrar "Conectando…" para sempre. Best-effort — a tela não depende disso.
    refreshConnections()
      .then(() => setConnections(listConnections()))
      .catch(() => undefined);
  }, [isOpen]);

  const abrirWidget = async (): Promise<void> => {
    if (!workspaceId) {
      setErro('Selecione um workspace antes de conectar uma conta.');
      return;
    }
    setErro(null);
    setResumo(null);
    setOcupado('conectar');
    try {
      const dados = await createConnectToken(workspaceId);
      // Import dinâmico de propósito: o widget só é baixado quando alguém vai conectar.
      let modulo: typeof import('react-pluggy-connect');
      try {
        modulo = await import('react-pluggy-connect');
        limparMarcaDeRecarga();
      } catch (falha) {
        // Um deploy novo troca o nome do chunk. Se esta aba ficou com o bundle antigo, o
        // import pede um arquivo que não existe mais e falha ("Failed to fetch") — recarregar
        // uma vez traz o bundle novo; se falhar de novo, avisamos em vez de insistir.
        if (pareceChunkDesatualizado(falha)) {
          if (recarregarUmaVez()) return;
          setErro('O aplicativo foi atualizado. Recarregue a página e tente de novo.');
          return;
        }
        throw falha;
      }
      setWidget(() => modulo.PluggyConnect as unknown as PluggyConnectComponent);
      setSandbox(dados.includeSandbox);
      setForcarOauthNoNavegador(Boolean(dados.forceOauthInBrowser));
      setToken(dados.connectToken);
      // Registro do que o SERVIDOR mandou para o widget — separa "flag não chegou" de
      // "fluxo falhou no banco".
      console.log('[FinControl] Open Finance: token pronto', {
        includeSandbox: dados.includeSandbox,
        forceOauthInBrowser: dados.forceOauthInBrowser,
      });
    } catch (falha) {
      setErro(describeOpenFinanceError(falha));
    } finally {
      setOcupado(null);
    }
  };

  const sincronizar = async (id: string): Promise<void> => {
    setErro(null);
    setResumo(null);
    setOcupado('sincronizar');
    try {
      const dados = await syncConnection(id, workspaceId);
      // Atualiza as TELAS (contas, cartões, lançamentos). O `syncConnection` só recarrega o
      // cache das coleções; sem isto o resumo dizia "41 novos lançamentos" e a lista na tela
      // seguia vazia até um reload.
      await refreshAfterSync();
      setResumo(dados);
      setConnections(listConnections());
      pushToast('Dados sincronizados com a instituição.', 'success');
    } catch (falha) {
      setErro(describeOpenFinanceError(falha));
    } finally {
      setOcupado(null);
    }
  };

  /** Chamado pelo widget quando a conexão termina com sucesso. */
  const aoConectar = async (itemId: string): Promise<void> => {
    setToken(null);
    setWidget(null);
    setOcupado('sincronizar');
    try {
      const conexao = await registerConnection(itemId, workspaceId);
      const dados = await syncConnection(conexao.id, workspaceId);
      await refreshAfterSync();
      setResumo(dados);
      setConnections(listConnections());
      pushToast('Conta conectada e sincronizada.', 'success');
    } catch (falha) {
      setErro(describeOpenFinanceError(falha));
    } finally {
      setOcupado(null);
    }
  };

  const revogar = async (): Promise<void> => {
    if (!aRevogar) return;
    const alvo = aRevogar;
    setARevogar(null);
    setErro(null);
    try {
      await revokeConnection(alvo.id);
      setConnections(listConnections());
      pushToast('Conexão revogada. Os lançamentos já importados continuam aqui.', 'info');
    } catch (falha) {
      setErro(describeOpenFinanceError(falha));
    }
  };

  const Widget = widget;

  return (
    <>
      <Modal isOpen={isOpen} onClose={onClose} title="Open Finance (Pluggy)" size="lg">
        <div className="space-y-5">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            A instituição é escolhida no próprio widget e as credenciais ficam com a Pluggy —
            o FinControl nunca vê a senha do seu banco. Depois de conectar, saldos e
            lançamentos são sincronizados para o workspace{' '}
            <strong>{currentWorkspace?.name ?? '—'}</strong>.
          </p>

          {erro && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-red-50 dark:bg-red-900/20 text-sm text-red-700 dark:text-red-300">
              <Icon name="circleAlert" size={16} className="mt-0.5 shrink-0" />
              <span>{erro}</span>
            </div>
          )}

          {resumo && (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-900/20 text-sm text-emerald-800 dark:text-emerald-200">
              <p className="font-medium mb-1">Sincronização concluída</p>
              <ul className="space-y-0.5">
                <li>
                  Contas: {resumo.accountsCreated} criada(s), {resumo.accountsUpdated} atualizada(s)
                </li>
                <li>
                  Cartões: {resumo.cardsCreated} criado(s), {resumo.cardsUpdated} atualizado(s)
                </li>
                <li>
                  Lançamentos: {resumo.transactionsCreated} novo(s), {resumo.transactionsSkipped} já existiam
                </li>
              </ul>
            </div>
          )}

          {connections.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-medium text-gray-700 dark:text-gray-200">Conexões</p>
              {connections.map((conexao) => {
                const situacao = STATUS[conexao.status] ?? STATUS.connecting;
                return (
                  <div
                    key={conexao.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl border border-gray-200 dark:border-gray-700"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-gray-900 dark:text-white truncate">
                        {conexao.institutionName || 'Instituição'}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        <span className={situacao.classe}>{situacao.rotulo}</span>
                        {conexao.lastSyncAt
                          ? ` · última sincronização ${formatDate(conexao.lastSyncAt)}`
                          : ' · nunca sincronizada'}
                        {conexao.consentExpiresAt
                          ? ` · consentimento até ${formatDate(conexao.consentExpiresAt)}`
                          : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => { void sincronizar(conexao.id); }}
                        disabled={ocupado !== null}
                      >
                        <Icon name="refresh" size={14} className={ocupado === conexao.id ? 'animate-spin' : ''} />
                        {ocupado === conexao.id ? 'Sincronizando…' : 'Sincronizar'}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setARevogar(conexao)}
                        disabled={ocupado !== null}
                        ariaLabel="Revogar conexão"
                      >
                        <Icon name="trash" size={14} />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-xs text-gray-400">
              {sandbox
                ? 'Conectores de teste (Sandbox) disponíveis no widget — senha password-ok, MFA 123456.'
                : 'O widget lista as instituições reais. Os conectores de teste (Sandbox) ficam desligados em produção.'}
            </p>
            <Button onClick={() => { void abrirWidget(); }} disabled={ocupado !== null || !workspaceId}>
              <Icon name="plug" size={16} />
              {ocupado === 'conectar' ? 'Abrindo…' : 'Conectar conta'}
            </Button>
          </div>
        </div>
      </Modal>

      {Widget && token && (
        <Widget
          connectToken={token}
          includeSandbox={sandbox}
          forceOauthInBrowser={forcarOauthNoNavegador}
          onSuccess={({ item }) => {
            if (conexaoEmAndamento.current === item.id) return;
            conexaoEmAndamento.current = item.id;
            void aoConectar(item.id);
          }}
          onEvent={(evento) => {
            // Rede de segurança do `onSuccess`: no fluxo OAuth com redirecionamento (celular)
            // ele pode não disparar, mas o widget continua reportando o item no `ITEM_RESPONSE`.
            const item = evento?.item;
            // O conector vem em `connector` (SELECTED_INSTITUTION) ou dentro do item
            // (ITEM_RESPONSE) — é o dado que diz QUAL instituição está sendo testada.
            const conector = evento?.connector ?? item?.connector ?? null;
            const rotuloConector = conector?.name
              ? `${conector.name}${conector.id ? ` (#${conector.id})` : ''}`
              : '-';
            console.log(
              '[FinControl] Open Finance (widget):',
              evento?.event,
              '| conector:', rotuloConector,
              '| item:', item?.id ?? '-',
              '| status:', item?.status ?? '-',
            );
            if (evento?.event !== 'ITEM_RESPONSE' || !item?.id) return;
            if (conexaoEmAndamento.current === item.id) return;
            conexaoEmAndamento.current = item.id;
            void aoConectar(item.id);
          }}
          onError={(falha) => {
            setToken(null);
            setWidget(null);
            // O erro do widget vem da Pluggy (ex.: falha no retorno do OAuth). Guardamos o
            // payload inteiro no console e mostramos o item/status quando existirem — é o que
            // permite descobrir a causa depois.
            console.error('[FinControl] Open Finance: erro do widget', falha);
            const item = falha?.data?.item;
            const detalhe = item?.id
              ? ` (item ${item.id}${item.status ? `, status ${item.status}` : ''})`
              : '';
            setErro(
              falha?.message
                ? `Pluggy: ${falha.message}${detalhe}`
                : 'A conexão foi interrompida.',
            );
          }}
          onClose={() => {
            setToken(null);
            setWidget(null);
          }}
        />
      )}

      <ConfirmDialog
        isOpen={aRevogar !== null}
        title="Revogar conexão"
        message={`Revogar a conexão com ${aRevogar?.institutionName ?? 'a instituição'}? Os lançamentos já importados continuam no app; o que para é a sincronização.`}
        confirmLabel="Revogar"
        onConfirm={() => { void revogar(); }}
        onClose={() => setARevogar(null)}
      />
    </>
  );
};
// 🎨 [FIM: COMPONENTE - OPENFINANCEMODAL - OPEN FINANCE MODAL]
// 🎨 [FIM: COMPONENTE - OPENFINANCEMODAL]
