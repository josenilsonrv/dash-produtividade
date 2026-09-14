import { useEffect, useState } from 'react';
import { Modal } from '../ui/Modal.tsx';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../../lib/icons.tsx';
import { useApp } from '../../context/AppContext.tsx';
import { describeMercadoPagoError, sync } from '../../services/mercadoPago.ts';
import type { MercadoPagoSyncSummary } from '../../services/mercadoPago.ts';

export interface MercadoPagoModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Mercado Pago (integração pessoal).
 *
 * O backend guarda as credenciais e fala com a API do Mercado Pago; aqui só pedimos a
 * sincronização e mostramos o resultado. O saldo vem do Mercado Pago, então os lançamentos
 * importados **não** ajustam o saldo da conta.
 */
export const MercadoPagoModal: React.FC<MercadoPagoModalProps> = ({ isOpen, onClose }) => {
  const { currentWorkspace, pushToast, refreshAfterSync } = useApp();
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [resumo, setResumo] = useState<MercadoPagoSyncSummary | null>(null);

  const workspaceId = currentWorkspace?.id ?? '';

  useEffect(() => {
    if (!isOpen) return;
    setErro(null);
    setResumo(null);
  }, [isOpen]);

  const sincronizar = async (): Promise<void> => {
    if (!workspaceId) {
      setErro('Selecione um workspace antes de sincronizar.');
      return;
    }
    setErro(null);
    setResumo(null);
    setOcupado(true);
    try {
      const dados = await sync(workspaceId);
      // Atualiza as TELAS (contas, lançamentos e o Histórico de Importações). O `sync` do
      // serviço só recarrega o cache das coleções; sem isto, o resumo diz "218 novos" e a
      // lista continua vazia até recarregar a página.
      await refreshAfterSync();
      setResumo(dados);
      pushToast('Conta do Mercado Pago sincronizada.', 'success');
    } catch (falha) {
      setErro(describeMercadoPagoError(falha));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Mercado Pago" size="lg">
      <div className="space-y-5">
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Sincroniza as movimentações da sua conta do Mercado Pago para o workspace{' '}
          <strong>{currentWorkspace?.name ?? '—'}</strong>. Recurso pessoal: apenas a sua conta
          tem acesso a esta integração.
        </p>

        <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 text-sm text-amber-800 dark:text-amber-200">
          <Icon name="info" size={16} className="mt-0.5 shrink-0" />
          <span>
            Traz os <strong>pagamentos</strong> em que você aparece como pagador (despesas)
            <strong> ou recebedor</strong> (receitas). Transferências entre as suas contas —
            inclusive Pix para carregar a carteira — entram com a categoria
            <strong> Transferências</strong>, que você pode trocar depois.
          </span>
        </div>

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
                Conta: {resumo.accountsCreated} criada(s), {resumo.accountsUpdated} atualizada(s)
              </li>
              <li>
                Lançamentos: {resumo.transactionsCreated} novo(s), {resumo.transactionsSkipped} já
                existiam
              </li>
            </ul>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-xs text-gray-400">
            O saldo da conta é calculado a partir das movimentações importadas — a API não expõe
            o saldo da carteira.
          </p>
          <Button onClick={() => { void sincronizar(); }} disabled={ocupado || !workspaceId}>
            <Icon name="refresh" size={16} />
            {ocupado ? 'Sincronizando…' : 'Sincronizar agora'}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
