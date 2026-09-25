// 🎨 [INÍCIO: PÁGINA - LOGIN]
import { useState } from 'react';
import { motion } from 'framer-motion';
import { useAuth } from '../context/AuthContext.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { BrandMark } from '../components/ui/BrandMark.tsx';
import { AppleMark, GoogleMark } from '../components/ui/ProviderMarks.tsx';
import { Icon } from '../lib/icons.tsx';

/**
 * Tela de entrada: Google, Apple e e-mail/senha.
 *
 * Os três métodos são independentes de propósito: se o acesso ao Google falhar, a senha
 * continua funcionando (e vice-versa). Não há formulário de cadastro nesta fase — quem
 * cria a conta é o próprio provedor no primeiro login (Google/Apple) ou o painel do
 * Supabase (e-mail/senha). O acervo de recuperação de acesso está na documentação.
 */
export const LoginPage: React.FC = () => {
  const { configured, signInWithPassword, signInWithProvider, sendPasswordReset } = useAuth();
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<'senha' | 'google' | 'apple' | 'reset' | null>(null);

  const entrar = async (evento: React.FormEvent): Promise<void> => {
    evento.preventDefault();
    setErro(null);
    setAviso(null);
    setOcupado('senha');
    try {
      await signInWithPassword(email, senha);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : String(falha));
    } finally {
      setOcupado(null);
    }
  };

  const entrarComProvider = async (provider: 'google' | 'apple'): Promise<void> => {
    setErro(null);
    setAviso(null);
    setOcupado(provider);
    try {
      await signInWithProvider(provider);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : String(falha));
      setOcupado(null);
    }
  };

  const esqueciASenha = async (): Promise<void> => {
    if (!email.trim()) {
      setAviso(null);
      setErro('Informe seu e-mail para receber o link de recuperação.');
      return;
    }
    setErro(null);
    setOcupado('reset');
    try {
      await sendPasswordReset(email);
      setAviso('Enviamos um link de recuperação para o seu e-mail.');
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : String(falha));
    } finally {
      setOcupado(null);
    }
  };

  if (!configured) {
    return (
      <div className="min-h-screen bg-app flex items-center justify-center p-4">
        <Card className="p-8 w-full max-w-md text-center space-y-3">
          <Icon name="shieldAlert" size={28} className="mx-auto text-amber-500" />
          <h1 className="text-lg font-semibold text-gray-900 dark:text-white">Login não configurado</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Faltam <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_ANON_KEY</code> neste
            build. Sem elas não há como autenticar.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-app flex items-center justify-center p-4">
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 mb-4">
            <BrandMark className="w-12 h-12" />
            <h1 className="text-3xl font-bold text-gray-900 dark:text-white">FINCONTROL</h1>
          </div>
          <p className="text-gray-500 dark:text-gray-400">Gestão financeira inteligente</p>
        </div>

        <Card className="p-8">
          <h2 className="text-xl font-semibold text-gray-900 dark:text-white mb-6">Entrar</h2>

          <form className="space-y-4" onSubmit={entrar}>
            <div>
              <label htmlFor="login-email" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">E-mail</label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                placeholder="seu@email.com"
              />
            </div>
            <div>
              <label htmlFor="login-senha" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Senha</label>
              <input
                id="login-senha"
                type="password"
                autoComplete="current-password"
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                placeholder="••••••••"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={esqueciASenha}
                disabled={ocupado !== null}
                className="text-sm text-indigo-600 hover:text-indigo-700 font-medium disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {ocupado === 'reset' ? 'Enviando…' : 'Esqueci minha senha'}
              </button>
            </div>

            {erro && (
              <p role="alert" className="flex items-start gap-2 text-sm text-red-600 dark:text-red-400">
                <Icon name="circleAlert" size={16} className="mt-0.5 shrink-0" />
                <span>{erro}</span>
              </p>
            )}
            {aviso && (
              <p className="flex items-start gap-2 text-sm text-emerald-600 dark:text-emerald-400">
                <Icon name="check" size={16} className="mt-0.5 shrink-0" />
                <span>{aviso}</span>
              </p>
            )}

            <Button className="w-full" size="lg" type="submit" disabled={ocupado !== null}>
              {ocupado === 'senha' ? 'Entrando…' : 'Entrar'}
            </Button>

            <div className="relative my-4">
              <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-gray-200 dark:border-gray-700" /></div>
              <div className="relative flex justify-center"><span className="px-3 text-sm text-gray-500 bg-white dark:bg-gray-800">ou</span></div>
            </div>

            <div className="grid gap-3">
              <button
                type="button"
                onClick={() => { void entrarComProvider('google'); }}
                disabled={ocupado !== null}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-200 text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <GoogleMark />
                {ocupado === 'google' ? 'Abrindo o Google…' : 'Continuar com Google'}
              </button>
              <button
                type="button"
                onClick={() => { void entrarComProvider('apple'); }}
                disabled={ocupado !== null}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-200 text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <AppleMark />
                {ocupado === 'apple' ? 'Abrindo a Apple…' : 'Continuar com Apple'}
              </button>
            </div>
          </form>

          <p className="text-center text-xs text-gray-400 mt-6">
            Acesso restrito. Sem cadastro: a conta é criada pelo provedor no primeiro login
            ou pelo painel do Supabase (e-mail e senha).
          </p>
        </Card>
      </motion.div>
    </div>
  );
};
// 🎨 [FIM: PÁGINA - LOGIN]
