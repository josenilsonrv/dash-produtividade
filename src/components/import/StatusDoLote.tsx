// 🎨 [INÍCIO: COMPONENTE - STATUSDOLOTE]
import { Spinner } from '../ui/Spinner.tsx';
import { etapaDoStatus, progressoDoLote } from '../../lib/importStatus.ts';
import type { ImportJobStatusResposta } from '../../types/index.ts';

/**
 * Faixa de estado do lote assíncrono (F2).
 *
 * Componente APRESENTACIONAL: recebe o estado já pronto e só desenha. Foi extraído do
 * `ImportFileModal` para o smoke (`scripts/smoke-render.tsx`) conseguir renderizar o estado
 * "Processando" com um `jobId` MOCKADO — sem backend, sem modal e sem efeitos colaterais.
 *
 * Não usa contexto nem `useEffect` de propósito: assim renderiza em Node (SSR) sem stub algum.
 */
// 🎨 [INÍCIO: COMPONENTE - STATUSDOLOTE - STATUS DO LOTE PROPS]
export interface StatusDoLoteProps {
  /** Envio do lote ao servidor em andamento. */
  enviando: boolean;
  /** O lote foi para a FILA (senão o envio é síncrono e não mostra acompanhamento). */
  vaiParaAFila: boolean;
  /** Última leitura de `GET /api/imports/{jobId}/status`; `null` = arquivo ainda subindo. */
  processando: ImportJobStatusResposta | null;
}
// 🎨 [FIM: COMPONENTE - STATUSDOLOTE - STATUS DO LOTE PROPS]

// 🎨 [INÍCIO: COMPONENTE - STATUSDOLOTE - STATUS DO LOTE]
export function StatusDoLote({ enviando, vaiParaAFila, processando }: StatusDoLoteProps) {
  if (!enviando || !vaiParaAFila) return null;

  const percentual = processando ? progressoDoLote(processando) : 0;
  const etapa = processando ? etapaDoStatus(processando.stage) : 'Enviando o arquivo';
  const temTotal = Boolean(processando && processando.total > 0);

  return (
    <div className="space-y-2 p-3 rounded-xl bg-indigo-50 dark:bg-indigo-900/20 text-indigo-700 dark:text-indigo-300 text-sm">
      <div className="flex items-center gap-2">
        <Spinner size={16} />
        <span className="flex-1">{etapa}…</span>
        {temTotal && processando && (
          <span className="tabular-nums text-xs">
            {`${processando.processed} de ${processando.total} (${percentual}%)`}
          </span>
        )}
      </div>
      {/* Barra de progresso: só aparece quando já dá para medir (total > 0). Na fila, fica em 0 —
          o texto da etapa ("Na fila") explica que ainda não começou. */}
      {temTotal && (
        <div className="w-full h-1.5 rounded-full bg-indigo-100 dark:bg-indigo-900/40 overflow-hidden">
          <div
            className="h-full rounded-full bg-indigo-600 transition-all duration-300"
            style={{ width: `${percentual}%` }}
          />
        </div>
      )}
    </div>
  );
}
// 🎨 [FIM: COMPONENTE - STATUSDOLOTE - STATUS DO LOTE]
// 🎨 [FIM: COMPONENTE - STATUSDOLOTE]
