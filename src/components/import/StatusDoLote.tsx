// 🎨 [INÍCIO: COMPONENTE - STATUSDOLOTE]
import { Spinner } from '../ui/Spinner.tsx';
import { rotuloDoStatus } from '../../lib/importStatus.ts';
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

  return (
    <div className="flex items-center gap-2 p-3 rounded-xl bg-indigo-50 dark:bg-indigo-900/20 text-indigo-700 dark:text-indigo-300 text-sm">
      <Spinner size={16} />
      <span>
        {processando
          ? `${rotuloDoStatus(processando.status) ?? ''}: ${processando.imported} importada(s) até agora…`
          : 'Enviando o arquivo…'}
      </span>
    </div>
  );
}
// 🎨 [FIM: COMPONENTE - STATUSDOLOTE - STATUS DO LOTE]
// 🎨 [FIM: COMPONENTE - STATUSDOLOTE]
