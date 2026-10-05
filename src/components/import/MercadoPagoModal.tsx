// 🎨 [INÍCIO: COMPONENTE - MERCADOPAGOMODAL]
import { useEffect, useState } from 'react';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { Modal } from '../ui/Modal.tsx';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../../lib/icons.tsx';
import { useApp } from '../../context/AppContext.tsx';
import { describeMercadoPagoError, importarDoMercadoPago, precisaRegistrarSaldoInicial, syncMudouAlgo } from '../../services/mercadoPago.ts';
import { ajustarLastro } from '../../services/lastro.ts';
import type { MercadoPagoStatus, MercadoPagoSyncSummary, MercadoPagoWindow } from '../../services/mercadoPago.ts';

// 🎨 [INÍCIO: COMPONENTE - MERCADOPAGOMODAL - MERCADO PAGO MODAL PROPS]
export interface MercadoPagoModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Estado da integração — é o que alimenta o selo "Tempo real ativo". */
  status?: MercadoPagoStatus | null;
}

/**
 * Sela o TEMPO REAL com fato, não com suposição: o backend diz se o webhook está configurado e
 * quando foi o último aviso aceito (`lastWebhookAt`). Sem isso o usuário não teria como saber se
 * as transações estão mesmo chegando sozinhas.
 */
const seloDoTempoReal = (estado?: MercadoPagoStatus | null): { ativo: boolean; texto: string } => {
  if (!estado?.webhookConfigured) {
    return {
      ativo: false,
      texto: 'Tempo real desligado — defina MERCADOPAGO_WEBHOOK_SECRET e registre a URL do webhook.',
    };
  }
  if (!estado.lastWebhookAt) {
    return { ativo: true, texto: 'Tempo real ativo — nenhum aviso recebido ainda.' };
  }
  const quando = new Date(estado.lastWebhookAt).toLocaleString('pt-BR');
  return {
    ativo: true,
    texto: `Tempo real ativo — último aviso em ${quando}${estado.lastWebhookResult ? ` (${estado.lastWebhookResult})` : ''}.`,
  };
};

/**
 * Períodos oferecidos na importação — AGRUPADOS no seletor (`<optgroup>`), para o usuário achar
 * rápido o que quer.
 *
 * O provedor devolve os pagamentos por INTERVALO: se o usuário só pedir o padrão, um lançamento
 * mais antigo simplesmente não aparece — e a leitura era "os dados vêm incompletos".
 *
 * - **Recentes** usa `hours`: busca com instante exato, para conferir algo que acabou de cair
 *   ("Última hora" não pode virar "o dia inteiro").
 * - **Histórico** usa `days`: traz o acervo, do último mês até 5 anos.
 */
const PERIODOS: { grupo: 'Recentes' | 'Histórico'; label: string; janela: MercadoPagoWindow }[] = [
  { grupo: 'Recentes', label: 'Última hora', janela: { hours: 1 } },
  { grupo: 'Recentes', label: 'Último dia', janela: { hours: 24 } },
  { grupo: 'Recentes', label: 'Último mês', janela: { days: 30 } },
  { grupo: 'Histórico', label: 'Últimos 3 meses', janela: { days: 90 } },
  { grupo: 'Histórico', label: 'Últimos 6 meses', janela: { days: 180 } },
  { grupo: 'Histórico', label: 'Último ano', janela: { days: 365 } },
  { grupo: 'Histórico', label: 'Últimos 5 anos', janela: { days: 1825 } },
];

/** Grupos na ordem em que aparecem (derivados da lista, sem repetir a ordem na mão). */
const GRUPOS = Array.from(new Set(PERIODOS.map((periodo) => periodo.grupo)));

/**
 * Seleção inicial: **Últimos 3 meses** — o MESMO período que o servidor usa por padrão. Começar
 * em "Última hora" faria o clique em "Importar" trazer quase nada para quem não mexeu no seletor.
 */
const PERIODO_PADRAO = PERIODOS.findIndex((periodo) => periodo.janela.days === 90);

/**
 * Mercado Pago (integração pessoal) — ação "Importar do Mercado Pago".
 *
 * O backend guarda as credenciais e fala com a API do Mercado Pago; aqui só pedimos a
 * importação (backfill por período) e mostramos o resultado. As transações NOVAS chegam sozinhas
 * pelo tempo real (webhook); o que ainda não tem linha no Histórico é documentado pela ação
 * "Atualizar histórico" (menu ⋮ do card).
 *
 * O saldo da conta é o **resultado das movimentações já realizadas** que estão no app: a API
 * não expõe o saldo da carteira. Compra parcelada entra como um lançamento por parcela (as
 * futuras ficam pendentes e aparecem em Parcelamentos).
 */
// 🎨 [FIM: COMPONENTE - MERCADOPAGOMODAL - MERCADO PAGO MODAL PROPS]
// 🎨 [INÍCIO: COMPONENTE - MERCADOPAGOMODAL - MERCADO PAGO MODAL]
export const MercadoPagoModal: React.FC<MercadoPagoModalProps> = ({ isOpen, onClose, status }) => {
  const { accounts, currentWorkspace, pushToast, refreshAfterSync } = useApp();
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [resumo, setResumo] = useState<MercadoPagoSyncSummary | null>(null);
  /** Quantas contas o ajuste de lastro (§61) corrigiu nesta sincronização (0 = nada pendente). */
  const [lastros, setLastros] = useState(0);
  const [periodo, setPeriodo] = useState(PERIODO_PADRAO);
  /**
   * §60 (Fase 3) — conta do POTE (cofrinho do Mercado Pago). Quando escolhida, a movimentação de
   * pote do provedor vira TRANSFERÊNCIA das duas pontas (aporte `saldo → pote`, resgate `pote →
   * saldo`), e o saldo das DUAS contas reflete o dinheiro mudando de lugar. Vazio = ponta única.
   */
  const [contaPote, setContaPote] = useState('');

  const workspaceId = currentWorkspace?.id ?? '';
  const tempoReal = seloDoTempoReal(status);
  /** Janela escolhida no seletor: `hours` nas curtas ("Última hora"/"Último dia"), `days` no resto. */
  const janela = PERIODOS[periodo].janela;
  /** Contas de INVESTIMENTO do workspace — candidatas a POTE (o cofrinho, §60). */
  const potesDisponiveis = accounts.filter(
    (conta) => conta.workspaceId === workspaceId && conta.type === 'investment',
  );
  /**
   * "Trazer de volta": refaz o que foi DESFEITO dentro da janela pedida. Fica **desligado** por
   * padrão — é a única ação que reverte o "o desfazer prevalece" (recria o que você apagou).
   * O cron nunca a usa: sem tela, ele não tem como confirmar.
   */
  const [trazerDeVolta, setTrazerDeVolta] = useState(false);
  const [confirmandoRetorno, setConfirmandoRetorno] = useState(false);
  /** Se a ÚLTIMA sincronização pediu "trazer de volta" (para o aviso de "nada a restaurar"). */
  const [pediuRetorno, setPediuRetorno] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setErro(null);
    setResumo(null);
    setPediuRetorno(false);
    setLastros(0);
    setContaPote('');
  }, [isOpen]);

  const importar = async (trazer: boolean): Promise<void> => {
    if (!workspaceId) {
      setErro('Selecione um workspace antes de importar.');
      return;
    }
    setErro(null);
    setResumo(null);
    setOcupado(true);
    setPediuRetorno(trazer);
    try {
      const dados = await importarDoMercadoPago(workspaceId, janela, trazer, contaPote);
      /*
       * LASTRO (§61): o sync SINALIZA o saldo negativo (`saldoSemPontoDePartida`) e NÃO cria o
       * ajuste — a janela importada pode não ser a final (o usuário ainda registraria o "Saldo
       * inicial" e os dois SOMARIAM). Quem cria é esta chamada: o lançamento "Ajuste de saldo"
       * entra em Transações (o endpoint avisa o tempo real de `transactions`/`accounts`).
       */
      try {
        const { ajustados } = await ajustarLastro(workspaceId);
        setLastros(ajustados);
        if (ajustados > 0) {
          pushToast(`Lastro ajustado automaticamente em ${ajustados} conta(s).`, 'info');
        }
      } catch (falha) {
        // Acessório: sem o ajuste a sincronização continua válida (o resumo ainda orienta).
        console.error('[FinControl] ajuste de lastro falhou:', falha);
      }
      // A AÇÃO É MANUAL: recarrega as TELAS SEMPRE, mesmo quando o resumo diz "0 novo". O banco
      // pode já ter os lançamentos (ex.: uma tentativa anterior que gravou e estourou o tempo) e
      // sem este passo eles ficariam invisíveis até um F5. O serviço faz o mesmo no CACHE.
      await refreshAfterSync();
      const mudou = syncMudouAlgo(dados);
      pushToast(
        mudou
          ? 'Importação do Mercado Pago concluída.'
          : 'Sincronização concluída — as telas foram recarregadas.',
        mudou ? 'success' : 'info',
      );
      setResumo(dados);
    } catch (falha) {
      setErro(describeMercadoPagoError(falha));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <>
      <Modal isOpen={isOpen} onClose={onClose} title="Mercado Pago" size="lg">
      <div className="space-y-5">
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Importa as movimentações da sua conta do Mercado Pago para o workspace{' '}
          <strong>{currentWorkspace?.name ?? '—'}</strong>. Use quando precisar buscar o histórico
          (o provedor só devolve um intervalo por vez). As transações <strong>novas</strong> chegam
          sozinhas pelo tempo real; o botão <strong>Atualizar histórico</strong> (menu ⋮ do card)
          documenta o que já chegou. Recurso pessoal: apenas a sua conta tem acesso a esta
          integração.
        </p>

        {/* Selo do TEMPO REAL: configurado? quando foi o último aviso? (vem do /mercadopago/status) */}
        <div
          className={`flex items-start gap-2 p-3 rounded-xl text-sm ${
            tempoReal.ativo
              ? 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-800 dark:text-emerald-200'
              : 'bg-gray-100 dark:bg-gray-700/40 text-gray-600 dark:text-gray-300'
          }`}
        >
          <Icon name={tempoReal.ativo ? 'check' : 'circleAlert'} size={16} className="mt-0.5 shrink-0" />
          <span>{tempoReal.texto}</span>
        </div>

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
              {(resumo.transactionsErrored ?? 0) > 0 && (
                <li>
                  <strong>{resumo.transactionsErrored}</strong> movimento(s) vieram do Mercado Pago
                  mas não puderam ser lidos e ficaram de fora desta vez. A sincronização
                  continuou — tente de novo mais tarde.
                </li>
              )}
              {(resumo.transactionsRestored ?? 0) > 0 && (
                <li>
                  {resumo.transactionsRestored} lançamento(s) que você havia desfeito{' '}
                  <strong>voltaram</strong>.
                </li>
              )}
            </ul>
            {pediuRetorno && (resumo.transactionsRestored ?? 0) === 0 && (
              <p className="mt-2 pt-2 border-t border-emerald-200/60 dark:border-emerald-700/40 text-xs">
                Você pediu para trazer de volta o que foi desfeito, mas nenhum lançamento desfeito
                foi encontrado no período escolhido. Se o que você desfez é mais antigo, selecione
                um período maior e tente de novo.
              </p>
            )}
            {lastros > 0 && (
              <p className="mt-2 pt-2 border-t border-emerald-200/60 dark:border-emerald-700/40 text-xs">
                Lastro ajustado automaticamente em <strong>{lastros}</strong> conta(s) que ficaram
                com saldo negativo — o dinheiro já estava lá antes da janela importada. O
                lançamento <strong>Ajuste de saldo</strong> já está em Transações.
              </p>
            )}
            {precisaRegistrarSaldoInicial(resumo) && lastros === 0 && (
              <p className="mt-2 pt-2 border-t border-emerald-200/60 dark:border-emerald-700/40 text-xs">
                Atenção: o saldo desta conta ficou <strong>negativo</strong> porque a janela
                importada não cobre o dinheiro que já estava nela. Registre o{' '}
                <strong>Saldo inicial</strong> em Contas (é um lançamento) para o saldo refletir a
                realidade.
              </p>
            )}
          </div>
        )}

        {/*
          "Trazer de volta" fica FORA do rodapé: é uma decisão à parte do período e vem com
          aviso, porque recria o que foi apagado de propósito. Desligado por padrão.
        */}
        <label className="flex items-start gap-2 text-sm text-gray-600 dark:text-gray-300">
          <input
            type="checkbox"
            checked={trazerDeVolta}
            onChange={(e) => setTrazerDeVolta(e.target.checked)}
            disabled={ocupado}
            className="mt-0.5"
          />
          <span>
            Trazer de volta os lançamentos que eu <strong>desfiz</strong> neste período
            <span className="block text-xs text-gray-400">
              Sem esta opção eles ficam fora para sempre ("o desfazer prevalece"). A importação
              automática do cron nunca traz de volta.
            </span>
          </span>
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
            <span>Período</span>
            <select
              value={periodo}
              onChange={(e) => setPeriodo(Number(e.target.value))}
              disabled={ocupado}
              className="px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm"
            >
              {/* Agrupado: "Recentes" (busca com hora exata) × "Histórico" (o acervo). */}
              {GRUPOS.map((grupo) => (
                <optgroup key={grupo} label={grupo}>
                  {PERIODOS.map((opcao, indice) =>
                    opcao.grupo === grupo ? (
                      <option key={opcao.label} value={indice}>{opcao.label}</option>
                    ) : null,
                  )}
                </optgroup>
              ))}
            </select>
          </label>
          <p className="text-xs text-gray-400">
            O saldo da conta é calculado a partir das movimentações importadas — a API não expõe
            o saldo da carteira. Lançamentos fora do período não são buscados.
          </p>
          <Button
            onClick={() => {
              // Com a opção ligada, CONFIRMA antes: a ação recria lançamentos apagados.
              if (trazerDeVolta) {
                setConfirmandoRetorno(true);
                return;
              }
              void importar(false);
            }}
            disabled={ocupado || !workspaceId}
          >
            {/* Ícone `refresh` COM rotação enquanto trabalha — o botão continua o mesmo de antes. */}
            <Icon name="refresh" size={16} className={ocupado ? 'animate-spin' : ''} />
            {ocupado ? 'Importando…' : 'Importar do Mercado Pago'}
          </Button>
        </div>

        {/*
          §60 (Fase 3) — CONTA DO POTE (cofrinho do Mercado Pago). Quando escolhida, a movimentação
          de pote do provedor vira TRANSFERÊNCIA das duas pontas (aporte `saldo → pote`, resgate
          `pote → saldo`) e o saldo das DUAS contas reflete o dinheiro mudando de lugar. Opcional:
          sem escolha, o lançamento entra como ponta única (receita/despesa), como antes.
        */}
        {/* 🎨 [INÍCIO: COMPONENTE - MERCADOPAGOMODAL - CONTA DO POTE] */}
        <label className="flex flex-col gap-1 text-sm text-gray-600 dark:text-gray-300">
          <span className="flex items-center gap-2">
            <span>Conta do pote (cofrinho)</span>
            <select
              value={contaPote}
              onChange={(e) => setContaPote(e.target.value)}
              disabled={ocupado}
              className="px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm"
            >
              <option value="">Nenhuma — pote fica ponta única</option>
              {potesDisponiveis.map((conta) => (
                <option key={conta.id} value={conta.id}>
                  {conta.name}
                </option>
              ))}
            </select>
          </span>
          <span className="text-xs text-gray-400">
            Escolha o cofrinho (uma conta de <strong>investimento</strong>) para o aporte/resgate
            virar transferência e o saldo das duas contas refletir a movimentação — o dinheiro só
            mudou de lugar.
          </span>
        </label>
        {/* 🎨 [FIM: COMPONENTE - MERCADOPAGOMODAL - CONTA DO POTE] */}
      </div>
      </Modal>

      {/*
        Confirmacao ANTES de trazer de volta: e uma acao sem volta (recria lancamentos que o
        usuario apagou de proposito). So aparece quando a opcao esta ligada — o cron, que nao
        tem tela, nunca passa por aqui.
      */}
      <ConfirmDialog
        isOpen={confirmandoRetorno}
        title="Trazer de volta o que foi desfeito"
        message={`Os lançamentos que você desfez DENTRO do período escolhido (${PERIODOS[periodo].label}) voltarão a ser importados. Se você apagou algo de propósito, ele será recriado. Continuar?`}
        confirmLabel="Trazer de volta"
        onConfirm={() => {
          setConfirmandoRetorno(false);
          void importar(true);
        }}
        onClose={() => setConfirmandoRetorno(false)}
      />
    </>
  );
};
// 🎨 [FIM: COMPONENTE - MERCADOPAGOMODAL - MERCADO PAGO MODAL]
// 🎨 [FIM: COMPONENTE - MERCADOPAGOMODAL]
