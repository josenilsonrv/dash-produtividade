// 🧪 [INÍCIO: TESTE - CONCILIACAOOTIMISTA]
import { describe, expect, it } from 'vitest';
import {
  aplicarDestinoNaFila,
  etapaDoItemNaFila,
  moverItemDaFila,
  removerItemDaFila,
} from './conciliacao.ts';
import type { EtapaDaConciliacao, FilaDaConciliacao, ItemDaConciliacao } from '../services/conciliation.ts';

/**
 * ATUALIZAÇÃO OTIMISTA da Conciliação (etapa B do carregamento).
 *
 * O defeito guardado aqui: o item só saía do bloco depois de o servidor responder + a fila ser
 * relida (2 a 3 s). Nesse intervalo o usuário clicava de novo, achando que o clique não pegou.
 * A fila passou a mudar NO CLIQUE; estas travas garantem que a conta fecha (item + contadores) e
 * que a função é pura (nada de mutar o estado do React por baixo).
 */
const item = (id: string, etapa: EtapaDaConciliacao): ItemDaConciliacao => ({
  id,
  etapa,
  type: 'expense',
  description: `Lançamento ${id}`,
  amount: 10,
  date: '2026-11-01',
  categoryId: '',
  accountId: 'acc1',
  status: 'paid',
  tags: [],
  isFixed: false,
});

const fila = (): FilaDaConciliacao => ({
  grupos: {
    triagem: [item('a', 'triagem'), item('b', 'triagem')],
    receita: [item('c', 'receita')],
    transferencia: [],
    categoria: [item('d', 'categoria')],
    concluido: [],
  },
  counts: { triagem: 7, receita: 2, transferencia: 0, categoria: 3, concluido: 5 },
});

// 🧪 [INÍCIO: TESTE - CONCILIACAO MOVER]
describe('Conciliação — mover item na fila', () => {
  it('acha a etapa em que o item está', () => {
    expect(etapaDoItemNaFila(fila(), 'a')).toBe('triagem');
    expect(etapaDoItemNaFila(fila(), 'd')).toBe('categoria');
    expect(etapaDoItemNaFila(fila(), 'nao-existe')).toBeUndefined();
  });

  it('move o item de bloco, marca a etapa nova e acerta os CONTADORES', () => {
    const depois = moverItemDaFila(fila(), 'a', 'receita');
    expect(depois.grupos.triagem.map((t) => t.id)).toEqual(['b']);
    expect(depois.grupos.receita[0].id).toBe('a');
    expect(depois.grupos.receita[0].etapa).toBe('receita');
    expect(depois.counts.triagem).toBe(6);
    expect(depois.counts.receita).toBe(3);
    // Os contadores são do CONJUNTO completo: o que não mudou fica igual.
    expect(depois.counts.categoria).toBe(3);
    expect(depois.counts.concluido).toBe(5);
  });

  it('NÃO muta a fila recebida (estado do React continua imutável)', () => {
    const original = fila();
    moverItemDaFila(original, 'a', 'categoria');
    expect(original.grupos.triagem.map((t) => t.id)).toEqual(['a', 'b']);
    expect(original.counts.triagem).toBe(7);
  });

  it('devolve a MESMA referência quando não há o que fazer (evita re-render)', () => {
    const original = fila();
    expect(moverItemDaFila(original, 'a', 'triagem')).toBe(original);
    expect(moverItemDaFila(original, 'nao-existe', 'categoria')).toBe(original);
  });

  it('leva o item até o fim da cascata (concluído)', () => {
    const depois = moverItemDaFila(fila(), 'a', 'concluido');
    expect(depois.grupos.concluido.map((t) => t.id)).toEqual(['a']);
    expect(depois.counts.concluido).toBe(6);
    expect(depois.counts.triagem).toBe(6);
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO MOVER]

// 🧪 [INÍCIO: TESTE - CONCILIACAO REMOVER E DESTINO]
describe('Conciliação — remover item e aplicar destino', () => {
  it('remove o item e desconta um do contador da etapa', () => {
    const depois = removerItemDaFila(fila(), 'a');
    expect(depois.grupos.triagem.map((t) => t.id)).toEqual(['b']);
    expect(depois.counts.triagem).toBe(6);
  });

  it('item inexistente devolve a MESMA fila', () => {
    const original = fila();
    expect(removerItemDaFila(original, 'nao-existe')).toBe(original);
  });

  it('o contador NUNCA fica negativo', () => {
    const zerada: FilaDaConciliacao = {
      grupos: { triagem: [item('a', 'triagem')], receita: [], transferencia: [], categoria: [], concluido: [] },
      counts: { triagem: 0, receita: 0, transferencia: 0, categoria: 0, concluido: 0 },
    };
    expect(removerItemDaFila(zerada, 'a').counts.triagem).toBe(0);
  });

  it("`aplicarDestinoNaFila` cobre mover E remover ('remover' = descartado)", () => {
    expect(aplicarDestinoNaFila(fila(), 'a', 'concluido').grupos.concluido.map((t) => t.id)).toEqual(['a']);
    expect(aplicarDestinoNaFila(fila(), 'a', 'remover').grupos.triagem.map((t) => t.id)).toEqual(['b']);
  });

  it('aplica o MESMO destino a um LOTE de ids (o padrão do lote)', () => {
    const ids = ['a', 'b'];
    const depois = ids.reduce((atual, id) => aplicarDestinoNaFila(atual, id, 'categoria'), fila());
    expect(depois.grupos.triagem).toHaveLength(0);
    expect(depois.grupos.categoria.map((t) => t.id)).toEqual(['b', 'a', 'd']);
    expect(depois.counts.triagem).toBe(5);
    expect(depois.counts.categoria).toBe(5);
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO REMOVER E DESTINO]

// 🧪 [INÍCIO: TESTE - CONCILIACAO OTIMISTA NA TELA]
const PAGE = (): string => {
  const arquivos = import.meta.glob('../pages/**/*.tsx', {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>;
  return arquivos['../pages/ReconciliationPage.tsx'] ?? '';
};

describe('Conciliação — a tela aplica o otimista ANTES de esperar', () => {
  it('pinta a fila no clique (antes da chamada ao servidor)', () => {
    const pagina = PAGE();
    expect(pagina).toContain('aplicarDestinoNaFila');
    expect(pagina.indexOf('setFila(otimista)')).toBeGreaterThan(0);
    expect(pagina.indexOf('setFila(otimista)')).toBeLessThan(
      pagina.indexOf("comAtividade('conciliacao-item'"),
    );
  });

  it('desfaz o otimista quando o servidor recusa', () => {
    const pagina = PAGE();
    expect(pagina).toContain('atual === otimista ? anterior : atual');
  });

  it('o lote aplica o destino a TODOS os ids Selecionados', () => {
    const pagina = PAGE();
    expect(pagina).toContain('ids.reduce((atual, id) => aplicarDestinoNaFila(atual, id, destino), anterior)');
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO OTIMISTA NA TELA]
// 🧪 [FIM: TESTE - CONCILIACAOOTIMISTA]