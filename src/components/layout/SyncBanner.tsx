// 🎨 [INÍCIO: COMPONENTE - SYNCBANNER]
import React, { useCallback, useEffect, useState } from 'react';
import { Icon } from '../../lib/icons.tsx';
import { Spinner } from '../ui/Spinner.tsx';
import { hydrateDb } from '../../services/db.ts';
import { describeSyncError } from '../../lib/syncMessages.ts';
import { progressoDaAtividade, textoDaAtividade } from '../../lib/activities.ts';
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
 * Existe porque, sem ela, uma falha ficava invisível: o app mostrava a alteração
 * (escrita otimista) e o usuário não tinha como saber que ela não chegou ao servidor.
 *
 * - **Acordando**: o backend gratuito hiberna por inatividade; enquanto insistimos, avisamos
 *   que é espera e não falha. Um erro de aplicação (500) não entra aqui.
 * - Com erro: faixa vermelha com o MOTIVO REAL (rede, sessão vencida, acesso negado, erro do
 *   servidor...) e o botão para tentar de novo (re-hidrata tudo). Antes, tudo virava "sem
 *   conexão" — foi assim que um erro de schema passou por queda de rede.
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
    // O motivo REAL vai para a tela: antes TUDO virava "sem conexão", inclusive um 500 de
    // coluna inexistente, um 401 de sessão vencida ou um 403 de permissão. O que ainda não
    // subiu continua GUARDADO (fila durável) e é reenviado sozinho — dizer o número de
    // alterações pendentes é o que evita a leitura errada de "perdi meu trabalho".
    const pendentes = escritasPendentes();
    const info = describeSyncError(status.errorStatus, status.errorResource, status.error);
    return (
      <div
        role="alert"
        className="flex items-center gap-3 border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-900/20 dark:text-red-300"
      >
        <Icon name="alert" size={16} />
        <span className="flex-1">
          <strong className="font-semibold">{info.titulo}</strong>
          {' — '}
          {info.rede
            ? pendentes > 0
              ? `${pendentes} alteração(ões) sua(s) ainda não foram salvas. Elas estão guardadas neste dispositivo e são enviadas assim que a conexão voltar.`
              : 'as últimas alterações podem não ter sido salvas.'
            : info.detalhe}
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

  if (status.activities.length > 0 || status.pending > 0) {
    return (
      <div className="flex items-start gap-2 border-b border-gray-200 bg-gray-50 px-4 py-1.5 text-xs text-gray-500 dark:border-gray-700 dark:bg-gray-800/60 dark:text-gray-400">
        <Spinner size={12} />
        {/*
         * ATIVIDADES nomeadas (a "central de atividades"): quando o app publica o que está fazendo
         * (Desfazer, exclusão em lote, conciliação, sincronização), a faixa diz O QUE e, quando há
         * `total`, mostra a barra "X de Y (%)". Sem atividades, cai na mensagem genérica de sempre.
         */}
        {status.activities.length > 0 ? (
          <div className="flex flex-1 flex-col gap-1">
            {status.activities.map((activity) => {
              const percentual = progressoDaAtividade(activity);
              return (
                <div key={activity.id} className="flex items-center gap-2">
                  <span className="flex-1">{textoDaAtividade(activity)}…</span>
                  {activity.total ? (
                    <>
                      <span className="tabular-nums">
                        {activity.processed ?? 0} de {activity.total} ({percentual}%)
                      </span>
                      <span className="hidden sm:block h-1.5 w-24 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
                        <span
                          className="block h-full rounded-full bg-indigo-600 transition-all duration-300"
                          style={{ width: `${percentual}%` }}
                        />
                      </span>
                    </>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : (
          <span>
            {status.pending > 1 ? `Sincronizando ${status.pending} alterações…` : 'Sincronizando…'}
          </span>
        )}
      </div>
    );
  }

  return null;
};
// 🎨 [FIM: COMPONENTE - SYNCBANNER]
