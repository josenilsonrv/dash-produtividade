// ⚙️ [INÍCIO: LIB - SYSTEMCATEGORIES]
import { describe, expect, it } from 'vitest';
import {
  CHAVE_ESTOQUE,
  CHAVE_FOLHA,
  CHAVE_SALDO_INICIAL,
  DEFINICAO_ESTOQUE,
  DEFINICAO_FOLHA,
  DEFINICAO_SALDO_INICIAL,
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

  /*
   * SALDO INICIAL (§Saldo): o campo saiu do cadastro de contas e virou um lançamento de RECEITA.
   * A definição aqui tem de casar com `backend/app/domain/system_categories.py` — o teste do
   * backend cobre o outro lado (`test_system_categories.py::test_saldo_inicial_e_receita_de_sistema`).
   */
  it('Saldo inicial é RECEITA e tem chave própria', () => {
    expect(CHAVE_SALDO_INICIAL).toBe('saldo-inicial');
    expect(DEFINICAO_SALDO_INICIAL.chave).toBe(CHAVE_SALDO_INICIAL);
    expect(DEFINICAO_SALDO_INICIAL.nome).toBe('Saldo inicial');
    expect(DEFINICAO_SALDO_INICIAL.type).toBe('income');

    const nova = novaCategoriaDeSistema(DEFINICAO_SALDO_INICIAL);
    expect(nova.type).toBe('income');
    expect(nova.icon).toBe('wallet');
    expect(nova.categoryKey).toBe(CHAVE_SALDO_INICIAL);
  });
});
// ⚙️ [FIM: LIB - SYSTEMCATEGORIES]
