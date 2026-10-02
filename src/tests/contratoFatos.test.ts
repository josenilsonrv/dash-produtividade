// 🧪 [INÍCIO: TESTE - CONTRATOFATOS]
import { describe, expect, it } from 'vitest';
import { FACT_FIELDS, isLockedFact } from '../lib/transactionSource.ts';
import type { Transaction } from '../types/index.ts';

/**
 * CONTRATO ÚNICO da regra de FATO (§50 / §F4 do `docs/plano-backend-fonte-unica.md`).
 *
 * A regra "o que é FATO num lançamento importado" existe nos dois lados: aqui (o que a TELA trava)
 * e no servidor (`backend/app/domain/provenance.py::FACT_FIELDS`, o que o `PUT`/`POST` recusam).
 *
 * Os dois conjuntos NÃO são idênticos de propósito — o do servidor é maior, porque inclui o
 * VÍNCULO com a importação (`importJobId`, `externalId`, `fitid`, `originalDescription`) e campos
 * que a tela nem edita. O contrato é a INCLUSÃO: **se a tela trava um campo, o servidor não pode
 * aceitar reescrevê-lo**. Sem esta trava, os dois lados podiam se mover em silêncio.
 *
 * O teste lê o `.py` como TEXTO (`?raw`), o mesmo padrão das travas que comparam arquivo cru —
 * é o jeito de comparar o contrato sem importar Python no Node.
 */
const PROVENANCE = Object.values(
  import.meta.glob('../../backend/app/domain/provenance.py', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
) as string[];

/** Nomes dentro de `FACT_FIELDS = frozenset({ ... })` no arquivo do servidor. */
function camposDoServidor(): Set<string> {
  const texto = PROVENANCE[0] ?? '';
  const inicio = texto.indexOf('FACT_FIELDS = frozenset(');
  expect(inicio, 'FACT_FIELDS nao encontrado em provenance.py').toBeGreaterThan(-1);
  // O fechamento e a linha que tem SOMENTE `)` — comentarios no meio do bloco tem parenteses.
  const fim = texto.indexOf('\n)', inicio);
  expect(fim, 'fechamento de FACT_FIELDS nao encontrado').toBeGreaterThan(inicio);
  return new Set([...texto.slice(inicio, fim).matchAll(/"([A-Za-z]+)"/g)].map((m) => m[1]));
}

describe('contrato de FATOS — o que a tela trava o servidor também trava (§50)', () => {
  it('todo campo travado na tela É fato no servidor (front ⊂ back)', () => {
    const servidor = camposDoServidor();
    const faltando = FACT_FIELDS.filter((campo) => !servidor.has(campo));
    expect(faltando).toEqual([]);
  });

  it('o VÍNCULO com a importação é fato nos dois lados', () => {
    const servidor = camposDoServidor();
    for (const campo of ['importJobId', 'externalId', 'fitid', 'originalDescription']) {
      expect(servidor.has(campo), `fato ausente no servidor: ${campo}`).toBe(true);
    }
  });

  it('a SITUAÇÃO (`status`) não é fato — o dono do dado corrige quando quiser', () => {
    expect(camposDoServidor().has('status')).toBe(false);
    expect(FACT_FIELDS).not.toContain('status');
  });

  it('a CONTA de origem NÃO é fato (§47); o valor ORIGINAL dela é', () => {
    const servidor = camposDoServidor();
    expect(servidor.has('accountId')).toBe(false);
    expect(servidor.has('originalAccountId')).toBe(true);
    expect(FACT_FIELDS).not.toContain('accountId');
  });

  it('`isLockedFact` só trava (importado && fato)', () => {
    const importado = { source: 'ofx', tags: [] } as Pick<Transaction, 'source' | 'tags'>;
    const digitado = { source: 'manual', tags: [] } as Pick<Transaction, 'source' | 'tags'>;

    expect(isLockedFact('amount', importado)).toBe(true);
    expect(isLockedFact('date', importado)).toBe(true);
    // Tipo, destino, título, categoria e situação são a ORGANIZAÇÃO do usuário.
    expect(isLockedFact('amount', digitado)).toBe(false);
    expect(isLockedFact('amount', null)).toBe(false);
  });
});
// 🧪 [FIM: TESTE - CONTRATOFATOS]
