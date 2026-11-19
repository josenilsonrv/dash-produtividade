// 🧪 [INÍCIO: TESTE - CONCILIACAO SEMELHANTES]
import { describe, expect, it } from 'vitest';

/**
 * Travas da opção "Aplicar estas alterações aos lançamentos de mesmo nome" (§44/§45).
 *
 * A decisão da modal pode ser replicada nos JÁ existentes SEM criar regra permanente. A régua é a
 * mesma da regra (`fatoresDaSelecao`/`textoDaChave`), mas o efeito é do endpoint novo
 * `POST /api/conciliation/apply-similar` — que cobre também a CONTA e o "sem categoria".
 */
const ARQUIVOS = import.meta.glob('../{pages,services,components}/**/*.ts*', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const PAGINA = ARQUIVOS['../pages/ReconciliationPage.tsx'] ?? '';
const MODAL = ARQUIVOS['../components/forms/ConciliationFormModal.tsx'] ?? '';
const SERVICO = ARQUIVOS['../services/conciliation.ts'] ?? '';

// 🧪 [INÍCIO: TESTE - CONCILIACAO SEMELHANTES - MODAL]
describe('Conciliação — replicar nos lançamentos de mesmo nome (modal)', () => {
  it('oferece a opção SEPARADA de "Tornar permanente"', () => {
    expect(MODAL).toContain('Aplicar estas alterações aos lançamentos de mesmo nome');
    expect(MODAL).toContain('Tornar permanente');
    expect(MODAL).toContain('aplicarSemelhantes');
  });

  it('mostra a prévia do alcance por TODOS os tipos (a nomenclatura é o NOME)', () => {
    expect(MODAL).toContain('ALCANCE SEMELHANTES');
    expect(MODAL).toContain('fetchRulePreview(workspaceId, fatorUnico.name');
    expect(MODAL).toContain("'both'");
    expect(MODAL).toContain('alcanceSemelhantes');
  });

  it('não duplica a aplicação: a regra permanente fica só com o futuro', () => {
    expect(MODAL).toContain('aplicarAgora: permanenteAtiva && aplicarAgora && !semelhantesAtivo');
    expect(MODAL).toContain('aplicarSemelhantes: semelhantesAtivo');
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO SEMELHANTES - MODAL]

// 🧪 [INÍCIO: TESTE - CONCILIACAO SEMELHANTES - PAGINA]
describe('Conciliação — replicação pelo servidor (página)', () => {
  it('manda as nomenclaturas da seleção e exclui as referências', () => {
    expect(PAGINA).toContain('aplicarAosSemelhantesRequest');
    expect(PAGINA).toContain('nomenclaturasDaSelecao');
    expect(PAGINA).toContain('referenceIds: itens.map((item) => item.id)');
    expect(PAGINA).toContain('counterpartyId: fator.id');
  });

  it('roda no item único E no lote, dentro da escrita já existente', () => {
    expect(PAGINA).toContain('aplicarAosSemelhantes([item], resolucao, permanencia)');
    expect(PAGINA).toContain('aplicarAosSemelhantes(itensSelecionados, resolucao, permanencia)');
    expect(PAGINA).toContain("'conciliacao-semelhantes'");
  });

  it('informa o que foi atualizado e o que foi respeitado (§50)', () => {
    expect(PAGINA).toContain('resultado.updated');
    expect(PAGINA).toContain('resultado.ignored');
    expect(PAGINA).toContain('porque você já editou');
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO SEMELHANTES - PAGINA]

// 🧪 [INÍCIO: TESTE - CONCILIACAO SEMELHANTES - SERVICO]
describe('Conciliação — serviço do "apply-similar"', () => {
  it('expõe o contrato e a rota do servidor', () => {
    expect(SERVICO).toContain('AplicarSemelhantesResult');
    expect(SERVICO).toContain('aplicarAosSemelhantesRequest');
    expect(SERVICO).toContain('/conciliation/apply-similar');
    expect(SERVICO).toContain('matched');
    expect(SERVICO).toContain('saldosReconciliados');
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO SEMELHANTES - SERVICO]
// 🧪 [FIM: TESTE - CONCILIACAO SEMELHANTES]
