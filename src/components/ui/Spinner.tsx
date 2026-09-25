// 🎨 [INÍCIO: COMPONENTE - SPINNER]
import { Icon } from '../../lib/icons.tsx';

export interface SpinnerProps {
  className?: string;
  size?: number;
}

export const Spinner: React.FC<SpinnerProps> = ({ className = '', size = 18 }) => (
  <Icon name="loader" size={size} className={`animate-spin ${className}`} />
);
// 🎨 [FIM: COMPONENTE - SPINNER]
