/**
 * Cliente HTTP do backend Python (FastAPI + Supabase).
 *
 * O token do Supabase Auth (quando houver sessao) e injetado no header Authorization.
 * Em desenvolvimento o Vite faz proxy de `/api` para `http://127.0.0.1:8000`.
 */

const BASE_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? '/api';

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

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  isForm = false,
): Promise<T> {
  const headers: Record<string, string> = {};
  // Em `multipart/form-data` o `Content-Type` fica por conta do navegador, que inclui o
  // boundary — definir à mão quebraria o upload.
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
  if (authToken) headers.Authorization = `Bearer ${authToken}`;

  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
  });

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
   * Envia `multipart/form-data` (upload de arquivo — ex.: extrato em PDF). O `Content-Type`
   * é definido pelo navegador, que inclui o *boundary*.
   */
  postForm: <T>(path: string, form: FormData): Promise<T> =>
    request<T>('POST', path, form, true),
  put: <T>(path: string, body?: unknown): Promise<T> => request<T>('PUT', path, body),
  patch: <T>(path: string, body?: unknown): Promise<T> => request<T>('PATCH', path, body),
  delete: <T>(path: string): Promise<T> => request<T>('DELETE', path),
};
