// 🔄 [INÍCIO: SERVIÇO - REALTIME]
/**
 * Canal de tempo real (WebSocket).
 *
 * O servidor manda apenas um AVISO curto (`{"type": "transactions.changed"}`) — nenhum dado
 * financeiro passa por aqui. Ao receber, a tela recarrega pela API, que continua sendo o único
 * lugar com autorização (dono/workspace). Assim o WebSocket não vira uma segunda superfície de
 * dados para auditar.
 *
 * Reconecta sozinho com espera crescente: em produção o servidor hiberna (plano gratuito) e a
 * conexão cai — sem isso o app ficaria "surdo" até um F5.
 */
import { apiBaseUrl, getAuthToken } from './api.ts';

// 🔄 [INÍCIO: SERVIÇO - REALTIME - EVENTO TEMPO REAL]
export interface EventoTempoReal {
  type: string;
  /** De onde veio a mudança (`mercadopago`, `openfinance`, ...). Útil para log/telemetria. */
  source?: string;
  /** Detalhe do erro — presente em `auth.error` (sessão recusada pelo backend). */
  detail?: string;
  /**
   * Coleções afetadas (`data.changed`). `["*"]` = recarregue tudo. Ausente/vazio também conta
   * como "tudo" (um evento antigo que ficou em cache não pode virar "nada mudou").
   */
  resources?: string[];
  /**
   * Nome do EVENTO de domínio (F4): `transaction.created`, `statement.paid`...
   *
   * ADITIVO: o canal continua sendo só um aviso e o frontend **não** depende deste campo para
   * recarregar as coleções (é `type` + `resources`). Serve para telemetria e para quem quiser
   * reagir a um evento específico no futuro.
   */
  event?: string;
  /** Ação do evento (`create` | `replace` | `update` | `delete`). Mesmo vocabulário da auditoria. */
  action?: string;
}

/** Espera entre tentativas, em ms (crescente, com teto). */
const ESPERAS = [1000, 2000, 5000, 10000, 20000, 30000];

/** Intervalo do "ping" que mantém a conexão viva (proxies derrubam conexão ociosa). */
const INTERVALO_DO_PING = 25000;

/**
 * Assinaturas por recurso.
 *
 * Cada coleção do app se inscreve com o PRÓPRIO nome (`Collection.resource`), então o aviso
 * chega só em quem precisa recarregar — e uma coleção nova já participa, sem tocar no canal.
 */
// 🔄 [FIM: SERVIÇO - REALTIME - EVENTO TEMPO REAL]
// 🔄 [INÍCIO: SERVIÇO - REALTIME - OUVINTE]
type Ouvinte = () => void;
const ouvintes = new Map<string, Set<Ouvinte>>();

/** Assina as mudanças de um recurso. Devolve a função para cancelar. */
// 🔄 [FIM: SERVIÇO - REALTIME - OUVINTE]
// 🔄 [INÍCIO: SERVIÇO - REALTIME - ASSINAR MUDANCA]
export function assinarMudanca(recurso: string, ouvinte: Ouvinte): () => void {
  const conjunto = ouvintes.get(recurso) ?? new Set<Ouvinte>();
  conjunto.add(ouvinte);
  ouvintes.set(recurso, conjunto);

  return () => {
    conjunto.delete(ouvinte);
    if (conjunto.size === 0) ouvintes.delete(recurso);
  };
}

/**
 * O evento é um aviso de mudança de dados (`data.changed`)?
 *
 * Campos EXTRAS do envelope (F4: `event`/`action`) são ignorados de propósito: o canal continua
 * sendo só um aviso, e o contrato do frontend é `type` + `resources`. Um cliente antigo segue
 * funcionando com um servidor novo — é isso que este teste guarda.
 */
// 🔄 [FIM: SERVIÇO - REALTIME - ASSINAR MUDANCA]
// 🔄 [INÍCIO: SERVIÇO - REALTIME - EH MUDANCA DE DADOS]
export function ehMudancaDeDados(evento: EventoTempoReal | null | undefined): boolean {
  return evento?.type === 'data.changed';
}

/** Entrega o aviso aos inscritos dos recursos afetados (`["*"]` = todos). */
// 🔄 [FIM: SERVIÇO - REALTIME - EH MUDANCA DE DADOS]
// 🔄 [INÍCIO: SERVIÇO - REALTIME - NOTIFICAR]
function notificar(resources: string[] | undefined): void {
  const tudo = !resources || resources.length === 0 || resources.includes('*');
  const alvos = new Set<Ouvinte>();

  if (tudo) {
    ouvintes.forEach((conjunto) => conjunto.forEach((ouvinte) => alvos.add(ouvinte)));
  } else {
    resources.forEach((recurso) =>
      ouvintes.get(recurso)?.forEach((ouvinte) => alvos.add(ouvinte)),
    );
  }

  alvos.forEach((ouvinte) => ouvinte());
}

/**
 * Dispara o MESMO aviso do canal, sem passar pelo servidor.
 *
 * Usado quando uma ação do próprio app já mudou os dados e quer que as telas recarreguem pela
 * via normal (ex.: restaurar as categorias padrão) — assim o caminho de atualização é um só.
 */
// 🔄 [FIM: SERVIÇO - REALTIME - NOTIFICAR]
// 🔄 [INÍCIO: SERVIÇO - REALTIME - AGRUPAR AVISOS]
/**
 * Agrupa os avisos do CANAL (WebSocket) numa janela curta (Fase 3 — sincronização incremental).
 *
 * Uma sincronização do provedor (Mercado Pago / Open Finance) avisa vários recursos em sequência
 * rápida; recarregar a MESMA tela uma vez por aviso é desperdício. Aqui os avisos de uma rajada
 * viram UMA notificação por recurso (`["*"]` continua avisando todos). O caminho LOCAL
 * (`avisarMudancaLocal`) segue SÍNCRONO — ele é o contrato testado em `realtime.test.ts`.
 */
const JANELA_DE_AGRUPAMENTO_MS = 150;
let agrupados: Set<string> | null = null;
let agendamento: number | undefined;

function descarregarAgrupados(): void {
  const recursos = agrupados;
  agrupados = null;
  agendamento = undefined;
  if (recursos) notificar([...recursos]);
}

function notificarAgrupado(resources: string[] | undefined): void {
  const lista = resources && resources.length > 0 ? resources : ['*'];
  if (!agrupados) agrupados = new Set<string>();
  lista.forEach((recurso) => agrupados?.add(recurso));
  if (agendamento === undefined) {
    agendamento = window.setTimeout(descarregarAgrupados, JANELA_DE_AGRUPAMENTO_MS);
  }
}
// 🔄 [FIM: SERVIÇO - REALTIME - AGRUPAR AVISOS]
// 🔄 [INÍCIO: SERVIÇO - REALTIME - AVISAR MUDANCA LOCAL]
export function avisarMudancaLocal(resources: string[]): void {
  notificar(resources);
}

/**
 * URL do canal, derivada da mesma base da API.
 *
 * `VITE_API_URL` aponta para a API (`https://.../api`); o endpoint do canal é `/api/ws`. Sem a
 * variável, usa a própria origem (o proxy do Vite em desenvolvimento). A base vem de
 * `apiBaseUrl()`, que trata valor vazio e barra no fim — antes um `?`/`??` deixava passar
 * `''` e o canal apontava para a origem do site.
 */
// 🔄 [FIM: SERVIÇO - REALTIME - AVISAR MUDANCA LOCAL]
// 🔄 [INÍCIO: SERVIÇO - REALTIME - URL DO TEMPO REAL]
export function urlDoTempoReal(): string {
  const base = apiBaseUrl();
  const absoluta = base.startsWith('http') ? base : `${window.location.origin}${base}`;
  const url = new URL(`${absoluta.replace(/\/+$/, '')}/ws`);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';

  const token = getAuthToken();
  if (token) url.searchParams.set('token', token);
  return url.toString();
}

/** Abre o canal e devolve a função que o fecha. Reconecta sozinho até ser fechado. */
// 🔄 [FIM: SERVIÇO - REALTIME - URL DO TEMPO REAL]
// 🔄 [INÍCIO: SERVIÇO - REALTIME - CONECTAR TEMPO REAL]
export function conectarTempoReal(): () => void {
  let socket: WebSocket | null = null;
  let tentativa = 0;
  let encerrado = false;
  let reconexao: number | undefined;
  let ping: number | undefined;

  const pararPing = (): void => window.clearInterval(ping);

  const abrir = (): void => {
    if (encerrado) return;

    socket = new WebSocket(urlDoTempoReal());

    socket.onopen = () => {
      tentativa = 0;
      pararPing();
      ping = window.setInterval(() => socket?.send('ping'), INTERVALO_DO_PING);
    };

    socket.onmessage = (mensagem) => {
      try {
        const evento = JSON.parse(mensagem.data as string) as EventoTempoReal;
        // Sessão inválida: o backend recusa DEPOIS do accept. Não adianta reconectar — quem
        // resolve é o login (o portão de sessão remonta o app com o token novo).
        if (evento?.type === 'auth.error') {
          encerrado = true;
          console.warn('[FinControl] canal de tempo real recusado:', evento.detail);
          return;
        }
        if (ehMudancaDeDados(evento)) notificarAgrupado(evento.resources);
      } catch {
        /* mensagem inesperada: ignora, o canal é só um aviso */
      }
    };

    socket.onerror = () => socket?.close();

    socket.onclose = () => {
      pararPing();
      if (encerrado) return;
      const espera = ESPERAS[Math.min(tentativa, ESPERAS.length - 1)];
      tentativa += 1;
      reconexao = window.setTimeout(abrir, espera);
    };
  };

  abrir();

  return () => {
    encerrado = true;
    window.clearTimeout(reconexao);
    pararPing();
    socket?.close();
  };
}
// 🔄 [FIM: SERVIÇO - REALTIME - CONECTAR TEMPO REAL]
// 🔄 [FIM: SERVIÇO - REALTIME]
