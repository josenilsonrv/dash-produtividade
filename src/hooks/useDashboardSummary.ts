// 🔄 [INÍCIO: HOOK - USEDASHBOARDSUMMARY]
import { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { fetchDashboardSummary } from '../services/analytics.ts';
import type { DashboardSummary } from '../services/analytics.ts';

/**
 * Resumo do Dashboard vindo do SERVIDOR (C3) — o backend calcula e organiza; a tela só exibe.
 *
 * - **UMA** requisição por `(workspace, mês)` — nunca uma por card;
 * - o último payload fica em CACHE (por `(workspace, mês)`), então trocar de mês (ou voltar à
 *   tela) mostra na hora o número oficial já conhecido — e, com a rede fora, é ELE que a tela
 *   exibe (D7: nada de recálculo inventado);
 * - **invalidação**: o `refresh()` das coleções troca a identidade das listas `transactions` /
 *   `accounts` (o `useCollection` faz `setItems(collection.all())`), então o hook refaz a busca
 *   depois de cada escrita — de graça, sem polling, usando o mesmo `refresh()` que o fluxo de
 *   escrita já chama.
 *
 * Devolve `null` enquanto não houver payload (primeira carga offline): aí a tela exibe o que
 * tinha antes (fallback local), nunca um número vazio.
 */
const cache = new Map<string, DashboardSummary>();

export function useDashboardSummary(month: string): DashboardSummary | null {
  const { currentWorkspace, transactions, accounts } = useApp();
  const chave = `${currentWorkspace.id}|${month}`;
  const [resumo, setResumo] = useState<DashboardSummary | null>(() => cache.get(chave) ?? null);

  useEffect(() => {
    let cancelado = false;
    setResumo(cache.get(chave) ?? null);
    fetchDashboardSummary(currentWorkspace.id, month)
      .then((payload) => {
        // O payload é daquele mês: guardar no cache vale mesmo se a tela já mudou de mês.
        cache.set(chave, payload);
        if (!cancelado) setResumo(payload);
      })
      .catch(() => {
        // Sem rede/erro: fica o último payload conhecido (ou `null` → fallback local da tela).
      });
    return () => {
      cancelado = true;
    };
  }, [chave, currentWorkspace.id, month, transactions, accounts]);

  return resumo;
}
// 🔄 [FIM: HOOK - USEDASHBOARDSUMMARY]
