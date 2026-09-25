// ⚙️ [INÍCIO: LIB - SYSTEMCATEGORIES]
import { describe, expect, it } from 'vitest';
import {
  CHAVE_ESTOQUE,
  CHAVE_FOLHA,
  DEFINICAO_ESTOQUE,
  DEFINICAO_FOLHA,
  categoriaDeSistema,
  novaCategoriaDeSistema,
} from './systemCategories.ts';
import type { Category } from '../types/index.ts';

const categoria = (overrides: Partial<Category> = {}): Category => ({
  id: 'cat1',
  name: 'Categoria',
  icon: 'folder',
  color: '#6366f1',
  type: 'expense',
  categoryKey: '',
  subcategories: [],
  ...overrides,
});

describe('categorias de sistema no modo local (§R1)', () => {
  it('reconhece a categoria pela CHAVE estável, não pelo nome', () => {
    const lista = [
      categoria({ id: 'doUsuario', name: 'Estoque', categoryKey: '' }),
      categoria({ id: 'sistema', name: 'Estoque', categoryKey: CHAVE_ESTOQUE }),
    ];

    expect(categoriaDeSistema(lista, CHAVE_ESTOQUE)?.id).toBe('sistema');
    // Nome parecido (ou igual) sem a chave não confunde.
    expect(categoriaDeSistema([categoria({ name: 'Estoque' })], CHAVE_ESTOQUE)).toBeUndefined();
  });

  it('monta a categoria para criar com a chave e o tipo certos', () => {
    const nova = novaCategoriaDeSistema(DEFINICAO_ESTOQUE);

    expect(nova).toEqual({
      name: 'Estoque',
      type: 'expense',
      icon: 'basket',
      color: '#f97316',
      categoryKey: CHAVE_ESTOQUE,
      subcategories: [],
    });
    expect('id' in nova).toBe(false);
  });

  it('Estoque e Folha têm chaves próprias e não colidem', () => {
    expect(CHAVE_ESTOQUE).not.toBe(CHAVE_FOLHA);
    expect(DEFINICAO_FOLHA.chave).toBe(CHAVE_FOLHA);
    expect(DEFINICAO_FOLHA.nome).toBe('Folha de pagamento');
    expect(novaCategoriaDeSistema(DEFINICAO_FOLHA).icon).toBe('users');
  });
});
// ⚙️ [FIM: LIB - SYSTEMCATEGORIES]
