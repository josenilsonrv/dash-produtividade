// 🔄 [INÍCIO: SERVIÇO - API]
/**
 * Cliente HTTP do backend Python (FastAPI + Supabase).
 *
 * O token do Supabase Auth (quando houver sessao) e injetado no header Authorization.
 * Em desenvolvimento o Vite faz proxy de `/api` para `http://127.0.0.1:8000`.
 */

/**
 * Base da API, normalizada.
 *
 * `||` (e não `??`) de propósito: uma variável **definida e vazia** (`.env` com
 * `VITE_API_URL=`) passava pelo `??`, virava `''` e mandava TODA requisição para a origem do
 * site — o app mostrava "sem conexão" com o backend no ar e o `dist/` saía com a base vazia
 * sem ninguém perceber. O `vite.config.ts` agora barra o build de produção sem esta variável.
 */
const baseBruta = (import.meta.env.VITE_API_URL as string | undefined)?.trim();

/** Base da API **sem** barra no fim (`/api/` e `/api` são a mesma coisa). */
// 🔄 [INÍCIO: SERVIÇO - API - API BASE URL]
export function apiBaseUrl(): string {
  return (baseBruta && baseBruta.length > 0 ? baseBruta : '/api').replace(/\/+$/, '');
}

/**
 * Teto por requisição.
 *
 * Sem ele, uma conexão que nunca responde deixa o app preso em "Sincronizando…" para sempre
 * (o contador de requisições em voo nunca volta a zero) e a hidratação não conclui. O valor
 * é maior que o cold start do Render justamente para não abortar quem só está acordando.
 */
const TIMEOUT_MS = 60_000;

/**
 * Teto das operações em LOTE (ex.: `POST /api/imports` com o extrato inteiro).
 *
 * A deduplicação do lote compara cada linha do arquivo com o histórico do workspace, então o
 * tempo cresce junto com o tamanho da base (medido: ~3 s com 500 lançamentos, ~10 s com 2.000 e
 * ~27 s com 5.000, **em SQLite local** — num Postgres remoto cada consulta custa mais). Com o
 * teto de 60 s, uma base grande abortava a importação no meio: o servidor seguia trabalhando e o
 * usuário via só "não foi possível importar o lote". O teto continua existindo, apenas maior para
 * estas chamadas — nunca infinito.
 *
 * POR QUE CONTINUA 300 s (P3/F2): este teto serve SÓ ao caminho SÍNCRONO. Acima do orçamento de
 * ingestão (`ORCAMENTO_DE_INGESTAO` = 6 milhões, em `src/lib/importWindow.ts`) o lote vai para a
 * FILA (`POST /api/imports/upload`) e não passa por aqui. E o orçamento de 6 milhões é,
 * justamente, o que corresponde aos 300 s medidos: baixar o teto SEM baixar o limiar criaria uma
 * faixa de lotes que ainda decide síncrono e estouraria o tempo. Os dois só mudam juntos.
 */
const TIMEOUT_LOTE_MS = 300_000;
// 🔄 [FIM: SERVIÇO - API - API BASE URL]


// 🔄 [INÍCIO: SERVIÇO - API - API ERROR]
export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

let authToken: string | null = null;

/**
 * Define o JWT do Supabase Auth usado nas próximas requisições.
 *
 * Ainda NÃO é chamado: é o ponto de integração do login (Fase F). Até lá o app roda
 * com `AUTH_ENABLED=false` no backend e sem token.
 */
export const setAuthToken = (token: string | null): void => {
  authToken = token;
};

/**
 * Token atual do Supabase Auth.
 *
 * Existe para o canal de tempo real: o navegador nao permite definir o header `Authorization`
 * em `new WebSocket`, entao o token vai na query string (a validacao no backend e a mesma).
 */
export const getAuthToken = (): string | null => authToken;
// 🔄 [FIM: SERVIÇO - API - API ERROR]

// 🔄 [INÍCIO: SERVIÇO - API - REQUEST]
async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  isForm = false,
  timeoutMs: number = TIMEOUT_MS,
): Promise<T> {
  const headers: Record<string, string> = {};
  // Em `multipart/form-data` o `Content-Type` fica por conta do navegador, que inclui o
  // boundary — definir à mão quebraria o upload.
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
  if (authToken) headers.Authorization = `Bearer ${authToken}`;

  const controlador = new AbortController();
  const relogio = setTimeout(() => controlador.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl()}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
      signal: controlador.signal,
    });
  } catch (erro) {
    // `AbortError` = estouro do nosso teto. Vale repetir (pode ser cold start), e a mensagem
    // diz o que aconteceu em vez de um "Failed to fetch" genérico.
    if (controlador.signal.aborted) {
      throw new Error(`Tempo esgotado: o servidor não respondeu em ${timeoutMs / 1000} s.`);
    }
    throw erro;
  } finally {
    clearTimeout(relogio);
  }

  const text = await response.text();
  const data: unknown = text ? JSON.parse(text) : null;

  if (!response.ok) {
    const detail =
      data && typeof data === 'object' && 'detail' in data
        ? String((data as { detail: unknown }).detail)
        : response.statusText;
    throw new ApiError(response.status, detail);
  }

  return data as T;
}

export const api = {
  get: <T>(path: string): Promise<T> => request<T>('GET', path),
  post: <T>(path: string, body?: unknown): Promise<T> => request<T>('POST', path, body),
  /**
   * `POST` de operação em LOTE (importação de arquivo inteiro). Mesma rota, teto maior: ver
   * `TIMEOUT_LOTE_MS` — o trabalho do servidor cresce com o tamanho do HISTÓRICO do workspace.
   */
  postLote: <T>(path: string, body?: unknown): Promise<T> =>
    request<T>('POST', path, body, false, TIMEOUT_LOTE_MS),
  /**
   * Envia `multipart/form-data` (upload de arquivo — ex.: extrato em PDF). O `Content-Type`
   * é definido pelo navegador, que inclui o *boundary*.
   */
  postForm: <T>(path: string, form: FormData): Promise<T> =>
    request<T>('POST', path, form, true),
  put: <T>(path: string, body?: unknown): Promise<T> => request<T>('PUT', path, body),
  patch: <T>(path: string, body?: unknown): Promise<T> => request<T>('PATCH', path, body),
  delete: <T>(path: string): Promise<T> => request<T>('DELETE', path),
};
// 🔄 [FIM: SERVIÇO - API - REQUEST]
// 🔄 [FIM: SERVIÇO - API]
