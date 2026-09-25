// 🚀 [INÍCIO: APP - APP]
import React from 'react';
import { AppProvider } from './context/AppContext.tsx';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { MainLayout } from './components/layout/MainLayout.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { Icon } from './lib/icons.tsx';

// ============ APP ============

/** Tela de espera enquanto a sessão é restaurada (não dá para presumir "sem login"). */
const BootSplash: React.FC<{ mensagem: string }> = ({ mensagem }) => (
  <div className="min-h-screen bg-app flex flex-col items-center justify-center gap-3">
    <Icon name="loader" size={28} className="animate-spin text-indigo-500" />
    <p className="text-sm text-gray-500 dark:text-gray-400">{mensagem}</p>
  </div>
);

/**
 * Portão de sessão — fica **acima** do `AppProvider` de propósito.
 *
 * O `AppProvider` dispara as 27 sincronizações na montagem; se ele montasse antes de
 * existir token, tudo sairia sem `Authorization` e as telas viriam vazias com erro.
 * São três estados porque "ainda verificando" não é o mesmo que "sem sessão": ao voltar
 * do Google a sessão chega pela URL, e sem essa distinção a tela de login piscaria.
 */
const AuthGate: React.FC = () => {
  const { state } = useAuth();

  if (state === 'checking') return <BootSplash mensagem="Verificando sua sessão…" />;
  if (state === 'signedOut') return <LoginPage />;

  return (
    <AppProvider>
      <MainLayout />
    </AppProvider>
  );
};

const App: React.FC = () => (
  <AuthProvider>
    <AuthGate />
  </AuthProvider>
);

export default App;
// 🚀 [FIM: APP - APP]
