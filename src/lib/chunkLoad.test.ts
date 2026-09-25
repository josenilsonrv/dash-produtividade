// ⚙️ [INÍCIO: LIB - CHUNKLOAD]
import { describe, expect, it } from 'vitest';
import { pareceChunkDesatualizado } from './chunkLoad.ts';

describe('pareceChunkDesatualizado', () => {
  it('reconhece a falha de chunk após um deploy novo', () => {
    expect(
      pareceChunkDesatualizado(
        new Error(
          'Failed to fetch dynamically imported module: https://site/assets/module-Abc123.js',
        ),
      ),
    ).toBe(true);
  });

  it('reconhece as variações de mensagem dos navegadores', () => {
    expect(pareceChunkDesatualizado(new Error('error loading dynamically imported module'))).toBe(true);
    expect(pareceChunkDesatualizado(new Error('Importing a module script failed.'))).toBe(true);
    expect(pareceChunkDesatualizado(new Error('TypeError: Failed to fetch'))).toBe(true);
    expect(pareceChunkDesatualizado('Failed to fetch')).toBe(true);
  });

  it('NÃO confunde erro de rede comum da API com chunk', () => {
    expect(pareceChunkDesatualizado(new Error('Conta nao autorizada neste servidor.'))).toBe(false);
    expect(pareceChunkDesatualizado(new Error('Token invalido: Not enough segments'))).toBe(false);
    expect(pareceChunkDesatualizado(undefined)).toBe(false);
  });
});
// ⚙️ [FIM: LIB - CHUNKLOAD]
