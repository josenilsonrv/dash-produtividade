// 🎨 [INÍCIO: COMPONENTE - DATALISTPANEL]
import type { ReactNode } from 'react';
import { Card } from '../ui/Card.tsx';

// 🎨 [INÍCIO: COMPONENTE - DATALISTPANEL - DATA LIST PANEL PROPS]
export interface DataListPanelProps {
  /** Faixa de indicadores (normalmente `PageMetrics`). */
  metrics?: ReactNode;
  /** Barra de filtros/busca/abas. */
  filters?: ReactNode;
  /**
   * Tabela/lista de registros. **Opcional**: telas cujo conteúdo são vários cards (a cascata da
   * Conciliação) usam o painel só para as faixas de indicadores + filtros e desenham o resto fora.
   */
  children?: ReactNode;
  className?: string;
}

/**
 * Coluna DIREITA (`ACOMPANHAR`): indicadores + filtros + registros.
 * O conteúdo (tabela) fica por conta de quem usa, para reaproveitar o markup existente.
 */
// 🎨 [FIM: COMPONENTE - DATALISTPANEL - DATA LIST PANEL PROPS]
// 🎨 [INÍCIO: COMPONENTE - DATALISTPANEL - DATA LIST PANEL]
export const DataListPanel: React.FC<DataListPanelProps> = ({ metrics, filters, children, className = '' }) => (
  <Card className={className}>
    {metrics && <div className="border-b border-gray-200/80 dark:border-gray-700/70">{metrics}</div>}
    {filters && <div className="p-4 border-b border-gray-200/80 dark:border-gray-700/70">{filters}</div>}
    {children && <div className="p-4">{children}</div>}
  </Card>
);
// 🎨 [FIM: COMPONENTE - DATALISTPANEL - DATA LIST PANEL]
// 🎨 [FIM: COMPONENTE - DATALISTPANEL]
