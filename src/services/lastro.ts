// 🔄 [INÍCIO: SERVIÇO - LASTRO]
/**
 * Ajuste de lastro (§61): o app cria o lançamento de **"Ajuste de saldo"** das contas `app` que
 * ficaram com saldo NEGATIVO — o dinheiro que já existia nelas antes da janela importada.
 *
 * Quem SINALIZA é o sync do provedor (`saldoSemPontoDePartida`); quem CRIA é esta chamada, feita
 * logo depois da sincronização. A separação é de propósito: a janela importada pode não ser a
 * final (o usuário ainda pode registrar o "Saldo inicial" dele) e o ajuste durante o sync faria os
 * dois **somarem**. O endpoint avisa o tempo real (`transactions`/`accounts`), então o ajuste
 * aparece na tela de Transações na hora.
 */
import { api } from './api.ts';

/** Uma conta corrigida: o valor do ajuste e os lançamentos criados. */
export interface AjusteDeLastro {
  accountId: string;
  valor: number;
  lancamentos: string[];
  /** `true` quando o ajuste foi o PAR (receita na conta corrente + transferência, §59). */
  par: boolean;
}

export interface ResultadoDoLastro {
  ajustados: number;
  detalhes: AjusteDeLastro[];
}

/** "Ajustar lastro": dá lastro às contas `app` com saldo negativo do workspace (idempotente). */
export function ajustarLastro(workspaceId: string): Promise<ResultadoDoLastro> {
  return api.post<ResultadoDoLastro>('/lastro/ajustar', { workspaceId });
}
// 🔄 [FIM: SERVIÇO - LASTRO]
