// 🔄 [INÍCIO: CONTEXTO - AUTHCONTEXT]
/**
 * Sessão do usuário (Supabase Auth).
 *
 * Ordem importa: o token é aplicado com `setAuthToken()` **antes** de a árvore do app
 * montar, porque o `AppProvider` dispara as 27 sincronizações na montagem. Sem isso, a
 * hidratação sairia sem `Authorization` e todas as telas viriam vazias com erro.
 *
 * O `AuthGate` (em `App.tsx`) fica **acima** do `AppProvider` justamente para garantir
 * essa ordem.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { describeAuthError } from '../lib/authMessages.ts';
import { setAuthToken } from '../services/api.ts';
import { clearLocalData, prepareAccount } from '../services/db.ts';
import { load, save } from '../services/storage.ts';
import { supabase, supabaseConfigured } from '../services/supabase.ts';

// 🔄 [INÍCIO: AUTHCONTEXT - AUTH STATE]
export type AuthState = 'checking' | 'signedOut' | 'signedIn';
// 🔄 [FIM: AUTHCONTEXT - AUTH STATE]

// 🔄 [INÍCIO: AUTHCONTEXT - AUTH USER]
export interface AuthUser {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
}
// 🔄 [FIM: AUTHCONTEXT - AUTH USER]

// 🔄 [INÍCIO: AUTHCONTEXT - AUTH CONTEXT VALUE]
export interface AuthContextValue {
  state: AuthState;
  user: AuthUser | null;
  /** `false` quando o build não tem as variáveis do Supabase (modo sem login). */
  configured: boolean;
  signInWithPassword(email: string, password: string): Promise<void>;
  /** Login social (OAuth). `google` e `apple` — o provedor precisa estar habilitado no Supabase. */
  signInWithProvider(provider: 'google' | 'apple'): Promise<void>;
  sendPasswordReset(email: string): Promise<void>;
  signOut(): Promise<void>;
}

/** Guarda de quem é o cache local, para não servir dados de um usuário a outro. */
const CACHE_OWNER_KEY = 'cacheOwnerId';
// 🔄 [FIM: AUTHCONTEXT - AUTH CONTEXT VALUE]

// 🔄 [INÍCIO: AUTHCONTEXT - TO AUTH USER]
function toAuthUser(session: Session): AuthUser {
  const meta = (session.user.user_metadata ?? {}) as Record<string, unknown>;
  const nome = (meta.full_name ?? meta.name ?? '') as string;
  // O Google manda `avatar_url` e `picture`; aceitar os dois evita ficar sem foto se o
  // provedor (ou uma versão do Supabase) mudar qual deles popula.
  const foto = (meta.avatar_url ?? meta.picture ?? '') as string;
  return {
    id: session.user.id,
    email: session.user.email ?? '',
    name: nome || (session.user.email ?? ''),
    avatarUrl: foto || null,
  };
}

const AuthContext = createContext<AuthContextValue | null>(null);
// 🔄 [FIM: AUTHCONTEXT - TO AUTH USER]

// 🔄 [INÍCIO: AUTHCONTEXT - AUTH PROVIDER]
export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Sem Supabase configurado (dev, testes e smoke) o app entra direto: quem barra o
  // acesso é o backend, que recusa subir em produção com AUTH_ENABLED=false.
  const [state, setState] = useState<AuthState>(supabaseConfigured ? 'checking' : 'signedIn');
  const [user, setUser] = useState<AuthUser | null>(null);

  useEffect(() => {
    if (!supabase) return;

    let ativo = true;

    /**
     * O bootstrap roda **uma vez por usuário a cada carregamento** — não só no primeiro
     * acesso. Como ele falhava em silêncio antes, uma única falha (ex.: cold start do Render)
     * deixava a conta sem workspace para sempre, e toda escrita levava 403.
     */
    let preparadoPara: string | null = null;

    const aplicar = (session: Session | null): void => {
      if (!ativo) return;

      if (!session) {
        setAuthToken(null);
        clearLocalData();
        save(CACHE_OWNER_KEY, '');
        preparadoPara = null;
        setUser(null);
        setState('signedOut');
        return;
      }

      const donoAnterior = load<string>(CACHE_OWNER_KEY, '');
      const primeiroAcesso = donoAnterior !== session.user.id;
      if (donoAnterior && primeiroAcesso) clearLocalData();
      save(CACHE_OWNER_KEY, session.user.id);

      setAuthToken(session.access_token);
      setUser(toAuthUser(session));

      const concluir = (): void => {
        if (ativo) setState('signedIn');
      };

      // Idempotente no servidor: reivindica o acervo sem dono e garante um workspace.
      // A guarda por usuário evita repetir a chamada a cada renovação de token.
      if (preparadoPara === session.user.id) {
        concluir();
        return;
      }
      preparadoPara = session.user.id;

      // Se isso falhar, o login segue: o app abre e o erro aparece no banner de sync.
      void prepareAccount()
        .catch((erro: unknown) => {
          console.error('[FinControl] preparação da conta falhou:', erro);
        })
        .then(concluir);
    };

    supabase.auth.getSession().then(({ data }) => aplicar(data.session));
    const { data: inscricao } = supabase.auth.onAuthStateChange((_evento, session) =>
      aplicar(session),
    );

    return () => {
      ativo = false;
      inscricao.subscription.unsubscribe();
    };
  }, []);

  const exigirCliente = useCallback((): SupabaseClient => {
    if (!supabase) throw new Error('Login não está configurado neste build.');
    return supabase;
  }, []);

  const signInWithPassword = useCallback(
    async (email: string, password: string) => {
      const { error } = await exigirCliente().auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) throw new Error(describeAuthError(error));
    },
    [exigirCliente],
  );

  const signInWithProvider = useCallback(
    async (provider: 'google' | 'apple') => {
      const { error } = await exigirCliente().auth.signInWithOAuth({
        provider,
        options: { redirectTo: window.location.origin },
      });
      if (error) throw new Error(describeAuthError(error));
    },
    [exigirCliente],
  );

  const sendPasswordReset = useCallback(
    async (email: string) => {
      const { error } = await exigirCliente().auth.resetPasswordForEmail(email.trim(), {
        redirectTo: window.location.origin,
      });
      if (error) throw new Error(describeAuthError(error));
    },
    [exigirCliente],
  );

  const signOut = useCallback(async () => {
    // Sem login configurado não há sessão para encerrar (não mexe no cache local).
    if (!supabase) return;
    await supabase.auth.signOut();
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      state,
      user,
      configured: supabaseConfigured,
      signInWithPassword,
      signInWithProvider,
      sendPasswordReset,
      signOut,
    }),
    [state, user, signInWithPassword, signInWithProvider, sendPasswordReset, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
// 🔄 [FIM: AUTHCONTEXT - AUTH PROVIDER]

// 🔄 [INÍCIO: AUTHCONTEXT - USE AUTH]
export function useAuth(): AuthContextValue {
  const contexto = useContext(AuthContext);
  if (!contexto) throw new Error('useAuth precisa estar dentro de <AuthProvider>.');
  return contexto;
}
// 🔄 [FIM: AUTHCONTEXT - USE AUTH]
// 🔄 [FIM: CONTEXTO - AUTHCONTEXT]
