// 🧪 [INÍCIO: TESTE - REGRA PERMANENTE SALDO]
import { describe, expect, it } from 'vitest';

/**
 * TRAVA ANTI-REGRESSÃO (§F1 / §47) — a REGRA PERMANENTE recarrega as CONTAS.
 *
 * Aplicar uma regra (`applyNow`) pode CONVERTER lançamentos em transferência e reacertar o EFEITO
 * NO SALDO das contas (origem/destino) no SERVIDOR. Se o caminho de escrita não recarregar as
 * CONTAS (`accounts.refresh()`), a tela continua exibindo o saldo ANTIGO — o usuário vê a regra
 * "aplicada" e o número da conta parado, quando o dinheiro já mudou de conta no banco. Foi assim
 * que a regra "Saldo Mercado Pago" (destino = Economias → destino = Mercado Pago) parecia não pegar.
 *
 * O teste lê o `AppContext.tsx` como TEXTO (`?raw`) — o mesmo padrão das travas que comparam
 * arquivo cru — e olha só o bloco `APPCONTEXT - CATEGORY RULE`, delimitado pelos marcadores (que a
 * regra da casa mantém estáveis). Não depende de montar o Provider nem de rede.
 */
const CONTEXTO = Object.values(
  import.meta.glob('../context/AppContext.tsx', { query: '?raw', import: 'default', eager: true }),
) as string[];

// 🧪 [INÍCIO: TESTE - REGRA PERMANENTE SALDO - BLOCO MARCADO]
/** Recorta o trecho entre `[INÍCIO: nome]` e `[FIM: nome]` — os marcadores da Bússola. */
function blocoMarcado(texto: string, nome: string): string {
  const inicio = texto.indexOf(`[INÍCIO: ${nome}]`);
  expect(inicio, `marcador de início ausente: ${nome}`).toBeGreaterThan(-1);
  const fim = texto.indexOf(`[FIM: ${nome}]`, inicio);
  expect(fim, `marcador de fim ausente: ${nome}`).toBeGreaterThan(inicio);
  return texto.slice(inicio, fim);
}
// 🧪 [FIM: TESTE - REGRA PERMANENTE SALDO - BLOCO MARCADO]

describe('regra permanente reacerta o saldo na TELA (§F1/§47)', () => {
  it('o caminho de escrita da regra recarrega as CONTAS', () => {
    const texto = CONTEXTO[0] ?? '';
    const bloco = blocoMarcado(texto, 'APPCONTEXT - CATEGORY RULE');
    expect(bloco).toContain('accounts.refresh()');
  });

  it('o bloco marcado contém o caminho de escrita da regra', () => {
    const texto = CONTEXTO[0] ?? '';
    const bloco = blocoMarcado(texto, 'APPCONTEXT - CATEGORY RULE');
    expect(bloco).toContain('addCategoryRule');
    expect(bloco).toContain('createCategoryRule');
  });
});
// 🧪 [FIM: TESTE - REGRA PERMANENTE SALDO]
