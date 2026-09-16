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
 * Períodos oferecidos na sincronização.
 *
 * O provedor devolve os pagamentos por INTERVALO: se o usuário só pedir o padrão (90 dias),
 * um lançamento mais antigo simplesmente não aparece — e a leitura era "os dados vêm
 * incompletos". Aqui ele escolhe o quanto buscar.
 */
const PERIODOS = [
  { days: 90, label: 'Últimos 90 dias' },
  { days: 180, label: 'Últimos 6 meses' },
  { days: 365, label: 'Último ano' },
  { days: 1825, label: 'Últimos 5 anos' },
];

/**
 * Mercado Pago (integração pessoal).
 *
 * O backend guarda as credenciais e fala com a API do Mercado Pago; aqui só pedimos a
 * sincronização e mostramos o resultado.
 *
 * O saldo da conta é o **resultado das movimentações já realizadas** que estão no app: a API
 * não expõe o saldo da carteira. Compra parcelada entra como um lançamento por parcela (as
 * futuras ficam pendentes e aparecem em Parcelamentos).
 */
export const MercadoPagoModal: React.FC<MercadoPagoModalProps> = ({ isOpen, onClose }) => {
  const { currentWorkspace, pushToast, refreshAfterSync } = useApp();
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [resumo, setResumo] = useState<MercadoPagoSyncSummary | null>(null);
  const [dias, setDias] = useState(PERIODOS[0].days);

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
      const dados = await sync(workspaceId, dias);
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
            inclusive Pix para carregar a carteira — entram como
            <strong> transferência</strong>: não contam como receita nem despesa, mas movem o
            saldo da carteira (você pode reclassificar depois, se quiser). Compra
            <strong> parcelada</strong> entra como um lançamento por parcela (as futuras ficam
            pendentes e aparecem em Parcelamentos).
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
              {resumo.transactionsIgnored > 0 && (
                <li>
                  {resumo.transactionsIgnored} movimento(s) que você desfez continuam fora do
                  extrato (o Mercado Pago ainda os envia, mas a sua escolha prevalece).
                </li>
              )}
            </ul>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
            <span>Período</span>
            <select
              value={dias}
              onChange={(e) => setDias(Number(e.target.value))}
              disabled={ocupado}
              className="px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm"
            >
              {PERIODOS.map((periodo) => (
                <option key={periodo.days} value={periodo.days}>{periodo.label}</option>
              ))}
            </select>
          </label>
          <p className="text-xs text-gray-400">
            O saldo da conta é calculado a partir das movimentações importadas — a API não expõe
            o saldo da carteira. Lançamentos fora do período não são buscados.
          </p>
          <Button onClick={() => { void sincronizar(); }} disabled={ocupado || !workspaceId}>
            <Icon name="refresh" size={16} className={ocupado ? 'animate-spin' : ''} />
            {ocupado ? 'Sincronizando…' : 'Sincronizar agora'}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
