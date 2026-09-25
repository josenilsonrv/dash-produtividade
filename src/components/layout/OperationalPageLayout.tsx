// 🎨 [INÍCIO: COMPONENTE - OPERATIONALPAGELAYOUT]
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '../ui/Button.tsx';
import { Modal } from '../ui/Modal.tsx';
import { Icon } from '../../lib/icons.tsx';

// 🎨 [INÍCIO: COMPONENTE - OPERATIONALPAGELAYOUT - OPERATIONAL PAGE LAYOUT PROPS]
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
  /**
   * Rótulo do botão que abre o `aside` como JANELA no celular (ex.: "Nova conta").
   *
   * No desktop o cadastro já aparece ao lado, então o botão só existe abaixo de `lg`. Sem isto, no
   * celular o formulário empilhava ANTES da lista e empurrava os dados para baixo da dobra — o
   * padrão que o usuário já conhece em Transações é "título → botão → janela".
   */
  mobileEntryLabel?: string;
  /**
   * Modo CONTROLADO do botão/janela do celular. Necessário nas telas que reaproveitam o painel para
   * EDITAR (ex.: Colaboradores): ao tocar em "Editar", a página precisa abrir a janela sozinha.
   * Sem estas props o layout cuida do estado interno (o caso das telas só de cadastro).
   */
  mobileEntryOpen?: boolean;
  onMobileEntryOpenChange?: (open: boolean) => void;
  /** Coluna DIREITA (70%) — indicadores, filtros e registros. */
  children: ReactNode;
}

/**
 * Padrão compacto das páginas operacionais: `FAZER | ACOMPANHAR` (30/70).
 * No desktop as colunas ficam lado a lado; no CELULAR o cadastro vira uma janela aberta por um
 * botão sob o título (`mobileEntryLabel`) — assim os dados ficam na primeira dobra. Sem `aside`, a
 * página usa **uma coluna só** (largura inteira).
 */
// 🎨 [FIM: COMPONENTE - OPERATIONALPAGELAYOUT - OPERATIONAL PAGE LAYOUT PROPS]
// 🎨 [INÍCIO: COMPONENTE - OPERATIONALPAGELAYOUT - OPERATIONAL PAGE LAYOUT]
export const OperationalPageLayout: React.FC<OperationalPageLayoutProps> = ({
  title,
  description,
  actions,
  aside,
  mobileEntryLabel,
  mobileEntryOpen,
  onMobileEntryOpenChange,
  children,
}) => {
  const [abertoInterno, setAbertoInterno] = useState(false);
  const aberto = mobileEntryOpen ?? abertoInterno;
  const temJanelaNoMobile = Boolean(aside && mobileEntryLabel);

  const definirAberto = (valor: boolean) => {
    setAbertoInterno(valor);
    onMobileEntryOpenChange?.(valor);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{title}</h1>
          {description && <p className="text-gray-500 dark:text-gray-400">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>

      {/* CELULAR: o cadastro vive numa janela, aberta por um botão sob o título. */}
      {temJanelaNoMobile && (
        <div className="lg:hidden">
          <Button size="sm" className="w-full sm:w-auto" onClick={() => definirAberto(true)}>
            <Icon name="add" size={16} /> {mobileEntryLabel}
          </Button>
        </div>
      )}

      {aside ? (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(280px,30%)_1fr] gap-6 items-start">
          <div className={temJanelaNoMobile ? 'hidden lg:block lg:sticky lg:top-6' : 'lg:sticky lg:top-6'}>
            {aside}
          </div>
          <div className="min-w-0">{children}</div>
        </div>
      ) : (
        <div className="min-w-0">{children}</div>
      )}

      {/* `lg:hidden`: a janela e so do celular - no desktop o cadastro ja esta ao lado. */}
      {temJanelaNoMobile && (
        <div className="lg:hidden">
          <Modal
            isOpen={aberto}
            onClose={() => definirAberto(false)}
            title={mobileEntryLabel ?? ''}
            size="md"
          >
            {aside}
          </Modal>
        </div>
      )}
    </div>
  );
};
// 🎨 [FIM: COMPONENTE - OPERATIONALPAGELAYOUT - OPERATIONAL PAGE LAYOUT]
// 🎨 [FIM: COMPONENTE - OPERATIONALPAGELAYOUT]
