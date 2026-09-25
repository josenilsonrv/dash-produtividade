// 🔄 [INÍCIO: SERVIÇO - SUPABASE]
/**
 * Cliente do Supabase usado **apenas** para autenticação (login, sessão, logout).
 *
 * Os dados do app continuam passando pelo backend FastAPI: é ele que guarda a
 * `service_role` e as regras de negócio, e o navegador nunca fala com o banco. A chave
 * usada aqui é a pública (anon/publishable), que é pública por natureza — o que impede
 * leitura indevida é o RLS ligado nas tabelas (migration `25ca75bea7cd`).
 *
 * Sem `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` (desenvolvimento, testes e smoke) o
 * app roda em modo "sem login" e o backend é quem barra o acesso — em produção ele
 * recusa subir com `AUTH_ENABLED=false`.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** `true` quando as duas variáveis foram definidas no build. */
export const supabaseConfigured: boolean = Boolean(url && anonKey);

export const supabase: SupabaseClient | null = supabaseConfigured
  ? createClient(url as string, anonKey as string, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        // Necessário para o retorno do Google (a sessão volta pela URL).
        detectSessionInUrl: true,
      },
    })
  : null;
// 🔄 [FIM: SERVIÇO - SUPABASE]
