// ⚙️ [INÍCIO: LIB - AUTHMESSAGES]
import { describe, expect, it } from 'vitest';
import { describeAuthError } from './authMessages.ts';

describe('describeAuthError', () => {
  it('traduz credencial inválida', () => {
    expect(describeAuthError({ message: 'Invalid login credentials' })).toBe(
      'E-mail ou senha incorretos.',
    );
  });

  it('reconhece a mensagem sem diferenciar maiúsculas', () => {
    expect(describeAuthError('invalid LOGIN credentials')).toBe('E-mail ou senha incorretos.');
  });

  it('avisa sobre e-mail não confirmado', () => {
    expect(describeAuthError({ message: 'Email not confirmed' })).toBe(
      'Confirme seu e-mail antes de entrar.',
    );
  });

  it('explica o limite de tentativas', () => {
    expect(describeAuthError({ message: 'Email rate limit exceeded' })).toContain('Muitas tentativas');
  });

  it('avisa quando o provedor não está habilitado', () => {
    expect(describeAuthError({ message: 'Unsupported provider: provider is not enabled' })).toBe(
      'Este método de login ainda não está habilitado no Supabase (falta configurar o provedor).',
    );
  });

  it('avisa quando o cadastro está desligado no projeto', () => {
    expect(describeAuthError({ message: 'Signups not allowed for this instance' })).toBe(
      'O cadastro de novas contas está desligado neste projeto do Supabase.',
    );
  });

  it('detecta falha de rede', () => {
    expect(describeAuthError(new Error('Failed to fetch'))).toContain('Sem conexão');
  });

  it('mantém a mensagem desconhecida, sem inventar texto', () => {
    expect(describeAuthError({ message: 'Algum erro novo do Supabase' })).toBe(
      'Algum erro novo do Supabase',
    );
  });

  it('tem resposta para erro sem mensagem', () => {
    expect(describeAuthError(null)).toBe('Não foi possível entrar. Tente novamente.');
    expect(describeAuthError({})).toBe('Não foi possível entrar. Tente novamente.');
  });
});
// ⚙️ [FIM: LIB - AUTHMESSAGES]
