// 🎨 [INÍCIO: COMPONENTE - SPINNER]
import { Icon } from '../../lib/icons.tsx';

// 🎨 [INÍCIO: COMPONENTE - SPINNER - SPINNER PROPS]
export interface SpinnerProps {
  className?: string;
  size?: number;
}
// 🎨 [FIM: COMPONENTE - SPINNER - SPINNER PROPS]

// 🎨 [INÍCIO: COMPONENTE - SPINNER - SPINNER]
export const Spinner: React.FC<SpinnerProps> = ({ className = '', size = 18 }) => (
  <Icon name="loader" size={size} className={`animate-spin ${className}`} />
);
// 🎨 [FIM: COMPONENTE - SPINNER - SPINNER]
// 🎨 [FIM: COMPONENTE - SPINNER]
