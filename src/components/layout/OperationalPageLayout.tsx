import type { ReactNode } from 'react';

export interface OperationalPageLayoutProps {
  title: string;
  description?: string;
  /** Ações do cabeçalho (ex.: botões de exportar/novo). */
  actions?: ReactNode;
  /**
   * Coluna ESQUERDA (30%) — cadastro rápido. **Opcional**: sem ela a página usa a largura
   * inteira (é o caso do Orçamento, que passou a abrir o cadastro INLINE — conceito dos Relatórios).
   */
  aside?: ReactNode;
  /** Coluna DIREITA (70%) — indicadores, filtros e registros. */
  children: ReactNode;
}

/**
 * Padrão compacto das páginas operacionais: `FAZER | ACOMPANHAR` (30/70).
 * No mobile as colunas deixam de ser espremidas e passam a empilhar (§55).
 * Sem `aside`, a página usa **uma coluna só** (largura inteira).
 */
export const OperationalPageLayout: React.FC<OperationalPageLayoutProps> = ({
  title,
  description,
  actions,
  aside,
  children,
}) => (
  <div className="space-y-6">
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{title}</h1>
        {description && <p className="text-gray-500 dark:text-gray-400">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>

    {aside ? (
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(280px,30%)_1fr] gap-6 items-start">
        <div className="lg:sticky lg:top-6">{aside}</div>
        <div className="min-w-0">{children}</div>
      </div>
    ) : (
      <div className="min-w-0">{children}</div>
    )}
  </div>
);
