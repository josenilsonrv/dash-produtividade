// ⚙️ [INÍCIO: LIB - WORKSPACE]
import { describe, expect, it } from 'vitest';
import { escolherWorkspace } from './workspace.ts';
import type { Workspace } from '../types/index.ts';

const pessoal: Workspace = { id: 'w-pessoal', name: 'Maria', type: 'personal' };
const empresa: Workspace = { id: 'w-empresa', name: 'Empresa A', type: 'business' };

describe('escolherWorkspace', () => {
  it('mantém a preferência salva quando ela ainda existe no servidor', () => {
    expect(escolherWorkspace([pessoal, empresa], 'w-empresa')).toEqual(empresa);
  });

  it('cai no primeiro quando a preferência salva não existe mais', () => {
    expect(escolherWorkspace([pessoal, empresa], 'w1')).toEqual(pessoal);
    expect(escolherWorkspace([pessoal, empresa], '')).toEqual(pessoal);
  });

  it('devolve null quando não há nenhum workspace (nada de id inventado)', () => {
    expect(escolherWorkspace([], 'w1')).toBeNull();
    expect(escolherWorkspace([], '')).toBeNull();
  });
});
// ⚙️ [FIM: LIB - WORKSPACE]
