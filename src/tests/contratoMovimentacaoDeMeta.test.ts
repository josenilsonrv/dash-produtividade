// 🧪 [INÍCIO: TESTE - CONTRATO MOVIMENTACAO DE META]
import { describe, expect, it } from 'vitest';

/**
 * CONTRATO da MOVIMENTAÇÃO DE META/COFRINHO (§18/§22).
 *
 * A movimentação tem DUAS metades, na MESMA operação do servidor: o acumulado da meta e o
 * LANCAMENTO VINCULADO em Transações. O elo entre as duas é `GoalMovement.transactionId` — é por
 * ele que se desfaz a movimentação revertendo também o saldo. O campo nasce no servidor
 * (`backend/app/models.py`, coluna `transactionId`) e volta no payload, então o TIPO do front
 * (`src/types/index.ts`, interface `GoalMovement`) precisa declará-lo.
 *
 * O teste lê os arquivos como TEXTO (`?raw`), o MESMO padrão de `contratoFatos.test.ts`: é o jeito
 * de comparar o contrato entre os dois lados sem importar Python no Node.
 */
const MODELS = Object.values(
  import.meta.glob('../../backend/app/models.py', { query: '?raw', import: 'default', eager: true }),
) as string[];
const TIPOS = Object.values(
  import.meta.glob('../types/index.ts', { query: '?raw', import: 'default', eager: true }),
) as string[];

/** Trecho do arquivo entre duas âncoras (inclusive o INÍCIO, exclusive o FIM). */
function trecho(texto: string, inicio: string, fim: string): string {
  const de = texto.indexOf(inicio);
  expect(de, `ancora nao encontrada: ${inicio}`).toBeGreaterThan(-1);
  const ate = texto.indexOf(fim, de + inicio.length);
  expect(ate, `ancora nao encontrada: ${fim}`).toBeGreaterThan(de);
  return texto.slice(de, ate);
}

describe('contrato — GoalMovement.transactionId (§22)', () => {
  it('o servidor guarda o lançamento vinculado na movimentação', () => {
    const modelo = trecho(
      MODELS[0] ?? '',
      '[INÍCIO: BACKEND - MODELS - GOAL MOVEMENT]',
      '[FIM: BACKEND - MODELS - GOAL MOVEMENT]',
    );
    expect(modelo).toContain('transactionId');
  });

  it('o TIPO do front declara o mesmo vínculo (senão a tela perde o caminho de volta)', () => {
    const tipo = trecho(
      TIPOS[0] ?? '',
      '[INÍCIO: TIPOS - INDEX - GOAL MOVEMENT]',
      '[FIM: TIPOS - INDEX - GOAL MOVEMENT]',
    );
    expect(tipo).toContain('transactionId');
  });
});
// 🧪 [FIM: TESTE - CONTRATO MOVIMENTACAO DE META]
