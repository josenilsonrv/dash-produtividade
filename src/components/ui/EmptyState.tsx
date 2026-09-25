// 🎨 [INÍCIO: COMPONENTE - EMPTYSTATE]
import type { ReactNode } from 'react';
import { Icon } from '../../lib/icons.tsx';
import type { IconName } from '../../lib/icons.tsx';

// 🎨 [INÍCIO: COMPONENTE - EMPTYSTATE - EMPTY STATE PROPS]
export interface EmptyStateProps {
  icon?: IconName;
  title: string;
  description?: string;
  action?: ReactNode;
}
// 🎨 [FIM: COMPONENTE - EMPTYSTATE - EMPTY STATE PROPS]

// 🎨 [INÍCIO: COMPONENTE - EMPTYSTATE - EMPTY STATE]
export const EmptyState: React.FC<EmptyStateProps> = ({ icon = 'folder', title, description, action }) => (
  <div className="flex flex-col items-center justify-center text-center py-12">
    <div className="w-14 h-14 rounded-2xl bg-gray-100 dark:bg-gray-700/50 text-gray-400 flex items-center justify-center mb-3">
      <Icon name={icon} size={26} />
    </div>
    <p className="font-medium text-gray-900 dark:text-white">{title}</p>
    {description && <p className="text-sm text-gray-500 mt-1 max-w-sm">{description}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);
// 🎨 [FIM: COMPONENTE - EMPTYSTATE - EMPTY STATE]
// 🎨 [FIM: COMPONENTE - EMPTYSTATE]
