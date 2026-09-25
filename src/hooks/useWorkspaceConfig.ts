// 🔄 [INÍCIO: HOOK - USEWORKSPACECONFIG]
import { useMemo } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { getWorkspaceConfig } from '../lib/financeConfig.ts';
import type { WorkspaceConfig } from '../lib/financeConfig.ts';

/**
 * Configuração do ambiente ativo (Pessoal x Empresa), memoizada por tipo.
 * Os componentes leem daqui em vez de repetir `if (isBusiness)`.
 */
export function useWorkspaceConfig(): WorkspaceConfig {
  const { currentWorkspace } = useApp();
  return useMemo(() => getWorkspaceConfig(currentWorkspace.type), [currentWorkspace.type]);
}
// 🔄 [FIM: HOOK - USEWORKSPACECONFIG]
