// 🔄 [INÍCIO: SERVIÇO - MERCADOPAGO]
/**
 * Camada do Mercado Pago (integração PESSOAL do dono do servidor).
 *
 * Diferente do Open Finance, não há widget nem OAuth: o dono configura as credenciais no
 * `backend/.env` e o backend sincroniza usando a API do Mercado Pago. O navegador nunca vê
 * credencial nenhuma — só pede a sincronização.
 *
 * Duas ações, com papéis diferentes:
 *
 * - `importarDoMercadoPago` (menu ⋮ → "Importar do Mercado Pago"): consulta a API por uma janela
 *   de dias, traz o que falta e preenche a hora dos lançamentos existentes (backfill).
 * - `atualizarHistorico` (menu ⋮ → "Atualizar histórico"): NÃO consulta o provedor; agrupa numa
 *   nova linha do Histórico os lançamentos que o tempo real (webhook) trouxe e ainda não foram
 *   documentados.
 *
 * A função é privada: o backend só libera para o dono configurado (`MERCADOPAGO_OWNER_*`).
 * O `status()` é a única leitura disponível e serve para decidir se o card aparece na tela;
 * para quem não é o dono ele responde `isOwner: false`.
 */
import { api } from './api.ts';
import { comAtividade } from './collection.ts';
import { refreshAfterSync } from './db.ts';

// 🔄 [INÍCIO: SERVIÇO - MERCADOPAGO - MERCADO PAGO STATUS]
export interface MercadoPagoStatus {
  enabled: boolean;
  configured: boolean;
  isOwner: boolean;
  accountName?: string;
  /** Janela padrão da busca, em dias (o provedor só devolve pagamentos recentes). */
  beginDays?: number;
  /** O webhook do tempo real está configurado (`MERCADOPAGO_WEBHOOK_SECRET`)? */
  webhookConfigured?: boolean;
  /** ISO do último aviso aceito do webhook (vazio = nenhum ainda). */
  lastWebhookAt?: string;
  /** Resumo do último aviso (importados/pulados/ignorados) — diagnóstico. */
  lastWebhookResult?: string;
}

/** O que a importação criou/atualizou — usado para dizer ao usuário o que aconteceu. */
// 🔄 [FIM: SERVIÇO - MERCADOPAGO - MERCADO PAGO STATUS]
// 🔄 [INÍCIO: SERVIÇO - MERCADOPAGO - MERCADO PAGO SYNC SUMMARY]
export interface MercadoPagoSyncSummary {
  accountId: string;
  accountsCreated: number;
  accountsUpdated: number;
  cardsCreated: number;
  cardsUpdated: number;
  transactionsCreated: number;
  /** Movimentos que já estavam no extrato (não entraram de novo). */
  transactionsSkipped: number;
  /** Movimentos que VOCÊ desfez: continuam fora, mesmo que o provedor mande de novo. */
  transactionsIgnored: number;
  /**
   * Movimentos que o provedor mandou mas NÃO puderam ser lidos (registro estranho): aparecem aqui
   * em vez de derrubar a sincronização inteira com "Erro interno no servidor".
   */
  transactionsErrored?: number;
  /**
   * Quantos lançamentos que você havia **desfeito** voltaram nesta importação.
   * Sempre 0 quando `trazerDeVolta` não foi pedido (e o cron nunca pede).
   */
  transactionsRestored?: number;
  /**
   * Quantos lançamentos **já importados** tiveram o `status` reconciliado com o provedor
   * (0 = nada mudou). É uma mudança que as telas precisam recarregar.
   */
  statusUpdated?: number;
  /** Janela de busca usada nesta sincronização, em dias (0 quando a busca foi em horas). */
  days: number;
  /** Horas usadas na busca CURTA ("última hora"/"último dia"); `null` nas demais. */
  hours?: number | null;
  /**
   * §Saldo: o saldo da conta ficou **negativo** e não há um "Saldo inicial" registrado. Sinaliza
   * que a janela importada não cobre o dinheiro que já existia — a tela orienta a registrar o
   * ponto de partida (um **lançamento**, nunca um campo da conta).
   */
  saldoSemPontoDePartida?: boolean;
}

/**
 * Janela da importação.
 *
 * `hours` = busca CURTA, com instante exato ("última hora", "último dia" = 24). O servidor dá
 * prioridade a ele; o dia inteiro seria grosseiro demais para conferir um Pix recém-caído.
 * `days` cobre o histórico (último mês, 3 meses, 1 ano...).
 */
// 🔄 [FIM: SERVIÇO - MERCADOPAGO - MERCADO PAGO SYNC SUMMARY]
// 🔄 [INÍCIO: SERVIÇO - MERCADOPAGO - MERCADO PAGO WINDOW]
export interface MercadoPagoWindow {
  hours?: number;
  days?: number;
}

/** O que a atualização do Histórico documentou (lote criado, se houve pendentes). */
// 🔄 [FIM: SERVIÇO - MERCADOPAGO - MERCADO PAGO WINDOW]
// 🔄 [INÍCIO: SERVIÇO - MERCADOPAGO - MERCADO PAGO HISTORY SUMMARY]
export interface MercadoPagoHistorySummary {
  /** Quantos lançamentos foram documentados nesta linha. */
  documented: number;
  /** Id do lote criado — `null` quando não havia nada pendente. */
  jobId: string | null;
}

/**
 * A sincronização MUDOU algo que as telas precisam recarregar?
 *
 * Existe para **INTERROMPER** o trabalho quando não há nada novo: sem isto, uma sincronização que
 * não encontrou nada (ex.: "Atualizar histórico" sem pendentes) ainda disparava o recarregamento de
 * contas/cartões/lançamentos/Histórico — e a faixa **"Sincronizando…"** ficava acesa DEPOIS do
 * aviso, como se ainda houvesse algo em andamento.
 *
 * `accountsUpdated`/`cardsUpdated` **não** entram: o backend marca "1" sempre que o registro já
 * existia (é contador de "confirmou", não de mudança), então usá-los nunca interromperia nada.
 */
// 🔄 [FIM: SERVIÇO - MERCADOPAGO - MERCADO PAGO HISTORY SUMMARY]
// 🔄 [INÍCIO: SERVIÇO - MERCADOPAGO - SYNC MUDOU ALGO]
export function syncMudouAlgo(resumo: MercadoPagoSyncSummary): boolean {
  return (
    resumo.accountsCreated > 0 ||
    resumo.cardsCreated > 0 ||
    resumo.transactionsCreated > 0 ||
    (resumo.transactionsRestored ?? 0) > 0 ||
    (resumo.statusUpdated ?? 0) > 0
  );
}

/**
 * §Saldo: o sync sinalizou que falta o PONTO DE PARTIDA (o lançamento "Saldo inicial") da conta?
 *
 * O saldo de uma conta `app` é o resultado das movimentações — e a janela importada pode não
 * cobrir o dinheiro que já existia. Nesse caso o saldo fica negativo e a tela orienta a registrar
 * o Saldo inicial, em vez de aceitar o número negativo em silêncio.
 */
export function precisaRegistrarSaldoInicial(resumo: MercadoPagoSyncSummary): boolean {
  return resumo.saldoSemPontoDePartida === true;
}

/** Estado da integração para o usuário atual (decide se o card aparece). */
// 🔄 [FIM: SERVIÇO - MERCADOPAGO - SYNC MUDOU ALGO]
// 🔄 [INÍCIO: SERVIÇO - MERCADOPAGO - STATUS]
export function status(): Promise<MercadoPagoStatus> {
  return api.get<MercadoPagoStatus>('/mercadopago/status');
}

/**
 * "Importar do Mercado Pago": traz saldo e movimentações da conta para o workspace (idempotente).
 *
 * `janela` diz o período a buscar: `hours` para as buscas curtas ("última hora"/"último dia") e
 * `days` para o histórico. Sem ela vale o padrão do servidor. Esta é a ação de BACKFILL: além de
 * importar o que falta, ela preenche a hora (`occurredAt`) dos lançamentos já existentes.
 *
 * `trazerDeVolta` refaz o que você DESFEZ **dentro do período escolhido** — é o único caminho que
 * reverte o "o desfazer prevalece". Sem ele (e é assim que o cron chama), os `externalId`
 * desfeitos continuam sendo pulados.
 *
 * `contaPoteId` (opcional) é a conta do **POTE** (cofrinho do Mercado Pago, §60): quando informada, a
 * movimentação de pote vira **transferência das duas pontas** no servidor (aporte `saldo → pote`,
 * resgate `pote → saldo`) — o dinheiro move o saldo das DUAS contas. Sem ela, o lançamento entra como
 * ponta única (receita/despesa), como antes.
 */
// 🔄 [FIM: SERVIÇO - MERCADOPAGO - STATUS]
// 🔄 [INÍCIO: SERVIÇO - MERCADOPAGO - IMPORTAR DO MERCADO PAGO]
export async function importarDoMercadoPago(
  workspaceId: string,
  janela: MercadoPagoWindow = {},
  trazerDeVolta = false,
  contaPoteId = '',
): Promise<MercadoPagoSyncSummary> {
  // `postLote` (e NÃO `post`): o trabalho no servidor é o MESMO de uma importação de arquivo — o
  // backend busca os pagamentos E roda a ingestão unificada (dedup/pareamento contra o histórico do
  // workspace). Numa janela de meses isso passa dos 60 s e o `post` abortava no meio ("Tempo
  // esgotado"); com o teto de LOTE (300 s) a sincronização conclui. Ver `api.ts`/`imports.ts`.
  const resumo = await comAtividade('sync-mercadopago', 'Sincronizando Mercado Pago', () =>
    api.postLote<MercadoPagoSyncSummary>('/mercadopago/sync', {
      workspaceId,
      ...janela,
      ...(trazerDeVolta ? { trazerDeVolta: true } : {}),
      // §60 (Fases 2/3): a conta do POTE escolhida na tela. Sem ela, o campo nem vai no corpo.
      ...(contaPoteId ? { contaPoteId } : {}),
    }),
  );
  // A AÇÃO É MANUAL (não há cron chamando): recarrega o CACHE das coleções SEMPRE, mesmo quando o
  // resumo diz "0 novo". O banco pode já conter os lançamentos (ex.: uma tentativa anterior que
  // gravou no servidor e estourou o tempo) — e sem este passo eles existiriam no banco e não
  // apareceriam na tela até um F5. O estado das TELAS é recarregado pelo chamador (o modal).
  await refreshAfterSync();
  return resumo;
}

/**
 * "Atualizar histórico": documenta numa NOVA linha do Histórico os lançamentos que o tempo real
 * (webhook) já trouxe e ainda não têm lote. Não consulta o Mercado Pago.
 *
 * A linha criada é o próprio recibo: expandida, mostra as transações (nome de origem, data e
 * hora) no padrão das demais origens. Sem pendentes, nada é criado.
 */
// 🔄 [FIM: SERVIÇO - MERCADOPAGO - IMPORTAR DO MERCADO PAGO]
// 🔄 [INÍCIO: SERVIÇO - MERCADOPAGO - ATUALIZAR HISTORICO]
export async function atualizarHistorico(
  workspaceId: string,
): Promise<MercadoPagoHistorySummary> {
  // `postLote`: documentar o histórico também grava um lote (mesmo custo de ingestão do sync).
  const resumo = await comAtividade(
    'sync-mercadopago',
    'Atualizando o histórico do Mercado Pago',
    () => api.postLote<MercadoPagoHistorySummary>('/mercadopago/historico', { workspaceId }),
  );
  // SEM PENDENTES nada foi criado: INTERROMPE aqui, sem reler as coleções. Era isso que deixava a
  // faixa "Sincronizando…" acesa depois do aviso "O histórico já está atualizado".
  if (resumo.documented > 0) await refreshAfterSync();
  return resumo;
}

/** Texto legível para a falha, venha ela do backend ou do próprio Mercado Pago. */
// 🔄 [FIM: SERVIÇO - MERCADOPAGO - ATUALIZAR HISTORICO]
// 🔄 [INÍCIO: SERVIÇO - MERCADOPAGO - DESCRIBE MERCADO PAGO ERROR]
export function describeMercadoPagoError(falha: unknown): string {
  return falha instanceof Error ? falha.message : String(falha);
}
// 🔄 [FIM: SERVIÇO - MERCADOPAGO - DESCRIBE MERCADO PAGO ERROR]
// 🔄 [FIM: SERVIÇO - MERCADOPAGO]
