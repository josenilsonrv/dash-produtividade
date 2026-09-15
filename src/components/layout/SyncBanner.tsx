import React, { useCallback, useEffect, useState } from 'react';
import { Icon } from '../../lib/icons.tsx';
import { Spinner } from '../ui/Spinner.tsx';
import { hydrateDb } from '../../services/db.ts';
import {
  clearSyncError,
  escritasPendentes,
  subscribeSyncStatus,
  syncStatusSnapshot,
  type SyncStatus,
} from '../../services/collection.ts';

/**
 * Faixa de estado da sincronização com o backend.
 *
 * Existe porque, sem ela, uma falha de rede ficava invisível: o app mostrava a alteração
 * (escrita otimista) e o usuário não tinha como saber que ela não chegou ao servidor.
 *
 * - **Acordando**: o backend gratuito hiberna por inatividade; enquanto insistimos, avisamos
 *   que é espera e não falha (sem isso o usuário veria erro na primeira visita do dia).
 * - Com erro: faixa vermelha explicando que as alterações podem não ter sido salvas, com
 *   botão para tentar de novo (re-hidrata tudo).
 * - Sincronizando: aviso discreto enquanto há requisições em voo.
 */
export const SyncBanner: React.FC = () => {
  const [status, setStatus] = useState<SyncStatus>(() => syncStatusSnapshot());
  const [retrying, setRetrying] = useState(false);

  useEffect(() => subscribeSyncStatus(setStatus), []);

  const retry = useCallback(async () => {
    setRetrying(true);
    clearSyncError();
    try {
      await hydrateDb();
    } finally {
      setRetrying(false);
    }
  }, []);

  if (status.waking) {
    return (
      <div className="flex items-center gap-2 border-b border-indigo-200 bg-indigo-50 px-4 py-2 text-sm text-indigo-700 dark:border-indigo-900/40 dark:bg-indigo-900/20 dark:text-indigo-300">
        <Spinner size={14} />
        <span className="flex-1">
          Acordando o servidor… a primeira conexão depois de um tempo parado pode demorar.
        </span>
      </div>
    );
  }

  if (status.error) {
    // O que ainda não subiu continua GUARDADO (fila durável) e é reenviado sozinho. Dizer o
    // número de alterações pendentes é o que evita a leitura errada de "perdi meu trabalho".
    const pendentes = escritasPendentes();
    return (
      <div
        role="alert"
        className="flex items-center gap-3 border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-900/20 dark:text-red-300"
      >
        <Icon name="alert" size={16} />
        <span className="flex-1">
          {pendentes > 0
            ? `Sem conexão com o servidor — ${pendentes} alteração(ões) sua(s) ainda não foram salvas. ` +
              'Elas estão guardadas neste dispositivo e são enviadas assim que a conexão voltar.'
            : 'Sem conexão com o servidor — as últimas alterações podem não ter sido salvas.'}
        </span>
        {retrying && <Spinner size={14} />}
        <button
          type="button"
          onClick={() => void retry()}
          disabled={retrying}
          className="rounded-lg px-2 py-1 font-medium underline-offset-2 hover:underline disabled:opacity-60"
        >
          {retrying ? 'Tentando…' : 'Tentar de novo'}
        </button>
      </div>
    );
  }

  if (status.pending > 0) {
    return (
      <div className="flex items-center gap-2 border-b border-gray-200 bg-gray-50 px-4 py-1.5 text-xs text-gray-500 dark:border-gray-700 dark:bg-gray-800/60 dark:text-gray-400">
        <Spinner size={12} />
        <span>
          {status.pending > 1
            ? `Sincronizando ${status.pending} alterações…`
            : 'Sincronizando…'}
        </span>
      </div>
    );
  }

  return null;
};
