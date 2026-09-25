// 🎨 [INÍCIO: COMPONENTE - ICONPICKER]
import React, { useMemo, useState } from 'react';
import { Icon, iconOptions } from '../../lib/icons.tsx';
import type { IconName } from '../../lib/icons.tsx';

// 🎨 [INÍCIO: COMPONENTE - ICONPICKER - ICON PICKER PROPS]
export interface IconPickerProps {
  value: IconName;
  onChange: (name: IconName) => void;
}

const normalizar = (valor: string): string =>
  valor.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/**
 * Seletor de ícone com busca e rolagem.
 *
 * O catálogo cresceu para ~120 opções (despesas E receitas): sem busca e sem altura máxima, o
 * modal ficaria enorme. A busca casa com o rótulo em pt-BR (ignorando acentos) e também com o
 * nome técnico do ícone.
 */
// 🎨 [FIM: COMPONENTE - ICONPICKER - ICON PICKER PROPS]
// 🎨 [INÍCIO: COMPONENTE - ICONPICKER - ICON PICKER]
export const IconPicker: React.FC<IconPickerProps> = ({ value, onChange }) => {
  const [busca, setBusca] = useState('');

  const opcoes = useMemo(() => {
    const termo = normalizar(busca.trim());
    if (!termo) return iconOptions;
    return iconOptions.filter(
      (option) =>
        normalizar(option.label).includes(termo) ||
        option.name.toLowerCase().includes(termo),
    );
  }, [busca]);

  return (
    <div className="space-y-2">
      <input
        type="text"
        value={busca}
        onChange={(evento) => setBusca(evento.target.value)}
        placeholder="Buscar ícone (ex: farmácia, academia, salário)"
        className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm"
      />
      <div className="max-h-40 overflow-y-auto pr-1">
        <div className="flex flex-wrap gap-2">
          {opcoes.map((option) => (
            <button
              key={option.name}
              type="button"
              title={option.label}
              aria-label={option.label}
              onClick={() => onChange(option.name)}
              className={`w-9 h-9 rounded-xl flex items-center justify-center border transition-colors ${
                value === option.name
                  ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-300'
                  : 'border-gray-200 dark:border-gray-600 text-gray-500 hover:border-gray-300'
              }`}
            >
              <Icon name={option.name} size={18} />
            </button>
          ))}
        </div>
        {opcoes.length === 0 && (
          <p className="text-xs text-gray-400 py-2">Nenhum ícone encontrado para “{busca}”.</p>
        )}
      </div>
    </div>
  );
};
// 🎨 [FIM: COMPONENTE - ICONPICKER - ICON PICKER]
// 🎨 [FIM: COMPONENTE - ICONPICKER]
