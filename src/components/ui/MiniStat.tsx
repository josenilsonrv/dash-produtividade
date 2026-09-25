// 🎨 [INÍCIO: COMPONENTE - MINISTAT]
/**
 * Estatística compacta (rótulo + valor) usada em painéis de cartão e de meta.
 *
 * Mora em `ui/` por ser genérica: antes ficava em `components/cards/statementParts.tsx` e
 * era importada por um componente de METAS — dependência cruzada entre features que não
 * fazia sentido manter.
 */
export const MiniStat: React.FC<{ label: string; value: string; tone?: 'default' | 'positive' | 'negative' }> = ({
  label,
  value,
  tone = 'default',
}) => (
  <div className="rounded-inner border border-gray-200/80 dark:border-gray-700/70 px-3 py-2">
    <p className="text-xs text-gray-500 dark:text-gray-400">{label}</p>
    <p
      className={`text-sm font-semibold mt-0.5 ${
        tone === 'positive'
          ? 'text-green-600 dark:text-green-400'
          : tone === 'negative'
            ? 'text-red-500'
            : 'text-gray-900 dark:text-white'
      }`}
    >
      {value}
    </p>
  </div>
);
// 🎨 [FIM: COMPONENTE - MINISTAT]
