// ⚙️ [INÍCIO: LIB - CATEGORYFORM]
import type { Category } from '../types/index.ts';

/**
 * Tipo que a criação/edição de categoria vai SALVAR.
 *
 * Quando a tela TRAVA o tipo (`tipoTravado`, ex.: gerenciar as despesas de um contexto), ele vence.
 * Fora disso, a escolha do usuário é o que vale — inclusive trocar uma categoria de Despesa para
 * **Transferência** ou Receita. Era aqui que a reclassificação se perdia: o formulário sempre
 * mandava o tipo da TELA e a escolha do seletor nunca chegava ao backend (o botão "não fazia nada").
 */
export const tipoEscolhido = (
  tipoDoFormulario: Category['type'],
  tipoTravado?: Category['type'],
): Category['type'] => tipoTravado ?? tipoDoFormulario;
// ⚙️ [FIM: LIB - CATEGORYFORM]
