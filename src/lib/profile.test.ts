// ⚙️ [INÍCIO: LIB - PROFILE]
import { describe, expect, it } from 'vitest';
import { partesDoNome } from './profile.ts';

describe('partesDoNome', () => {
  it('separa nome e sobrenome', () => {
    expect(partesDoNome('José Vasconcelos', 'jose@exemplo.com')).toEqual({
      name: 'José',
      surname: 'Vasconcelos',
      email: 'jose@exemplo.com',
    });
  });

  it('mantém sobrenome composto', () => {
    expect(partesDoNome('José da Silva')).toEqual({
      name: 'José',
      surname: 'da Silva',
      email: '',
    });
  });

  it('aceita nome único', () => {
    expect(partesDoNome('Maria')).toEqual({ name: 'Maria', surname: '', email: '' });
  });

  it('ignora espaços extras', () => {
    expect(partesDoNome('  Ana   Paula  Souza ')).toEqual({
      name: 'Ana',
      surname: 'Paula Souza',
      email: '',
    });
  });

  it('NÃO usa o e-mail como nome', () => {
    expect(partesDoNome('jose@exemplo.com', 'jose@exemplo.com')).toEqual({
      name: '',
      surname: '',
      email: 'jose@exemplo.com',
    });
  });

  it('lida com vazio', () => {
    expect(partesDoNome(undefined)).toEqual({ name: '', surname: '', email: '' });
    expect(partesDoNome('')).toEqual({ name: '', surname: '', email: '' });
    expect(partesDoNome(null, '   ')).toEqual({ name: '', surname: '', email: '' });
  });
});
// ⚙️ [FIM: LIB - PROFILE]
