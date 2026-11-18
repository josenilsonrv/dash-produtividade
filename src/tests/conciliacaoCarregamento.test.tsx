// 🧪 [INÍCIO: TESTE - CONCILIACAOCARREGAMENTO]
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Skeleton } from '../components/ui/Skeleton.tsx';

/**
 * CARREGAMENTO HONESTO da Conciliação (§44/UX).
 *
 * O defeito que estas travas guardam: a tela buscava a fila no servidor e, enquanto esperava (ou
 * quando a busca falhava), renderizava os grupos VAZIOS — "Tudo triado", "Nenhuma transferência
 * aguardando as pontas". O usuário via uma tela vazia, sem sinal de carregamento, e concluía que o
 * app tinha travado.
 *
 * A regra passou a ter dono único em `lib/conciliacao.ts::estadoDaFila` (testada no arquivo dela);
 * aqui garantimos que a TELA usa a régua: esqueleto enquanto carrega, cartão de erro com
 * "Tentar de novo", e o vazio só dentro do estado `pronto`.
 */
const PAGE = (): string => {
  const arquivos = import.meta.glob('../pages/**/*.tsx', {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>;
  return arquivos['../pages/ReconciliationPage.tsx'] ?? '';
};

// 🧪 [INÍCIO: TESTE - CONCILIACAO CARREGANDO]
describe('Conciliação — carregando, erro e vazio honesto', () => {
  it('a tela decide o estado pela régua única (`estadoDaFila`)', () => {
    const pagina = PAGE();
    expect(pagina).toContain('estadoDaFila');
    expect(pagina).toContain('estadoDaFila({ dados: fila, erro })');
  });

  it('mostra ESQUELETO enquanto carrega, em vez de uma tela vazia', () => {
    const pagina = PAGE();
    expect(pagina).toContain("estado === 'carregando'");
    expect(pagina).toContain('Carregando a conciliação');
    expect(pagina).toContain('Skeleton');
    expect(pagina).toContain('INÍCIO: PÁGINA - RECONCILIATION - CARREGANDO');
  });

  it('em erro mostra o cartão com "Tentar de novo" (e guarda o motivo)', () => {
    const pagina = PAGE();
    expect(pagina).toContain("estado === 'erro'");
    expect(pagina).toContain('Não foi possível carregar a conciliação');
    expect(pagina).toContain('Tentar de novo');
    expect(pagina).toContain('setErro(mensagem)');
    expect(pagina).toContain('INÍCIO: PÁGINA - RECONCILIATION - ERRO');
  });

  it('o VAZIO ("Tudo triado") só existe depois do estado `pronto`', () => {
    const pagina = PAGE();
    // O guard do CONTEÚDO (`{estado === 'pronto' && (`) — não o aviso de "Atualizando…".
    const guardaDoConteudo = pagina.indexOf("{estado === 'pronto' && (");
    // O texto que a tela imprime no vazio da triagem (ignora o comentário que cita a frase).
    const textoVazio = pagina.indexOf("'Tudo triado'}");
    expect(guardaDoConteudo).toBeGreaterThan(0);
    expect(textoVazio).toBeGreaterThan(guardaDoConteudo);
  });

  it('a leitura não escapa do estado: nada de `then(setFila)` cru', () => {
    const pagina = PAGE();
    expect(pagina).not.toContain('.then(setFila)');
    // O sucesso trata o dado E zera as tentativas automáticas.
    expect(pagina).toContain('setFila(dados);');
    expect(pagina).toContain('setTentativas(0);');
  });

  it('revalidação com dados na tela avisa "Atualizando…" sem esconder a fila', () => {
    const pagina = PAGE();
    expect(pagina).toContain('Atualizando…');
    expect(pagina).toContain("carregando && estado === 'pronto'");
  });

  it('garante o `workspaceId` antes de ler a fila (o do provider chega num efeito do PAI)', () => {
    const pagina = PAGE();
    // Sem esta linha o primeiro GET podia sair sem `workspaceId` → 422 ("field required").
    expect(pagina).toContain('definirWorkspaceDaConsulta(currentWorkspace.id)');
    expect(pagina.match(/definirWorkspaceDaConsulta\(/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });

  it('o cartão de erro NÃO fica "grudado": tenta de novo sozinho, em silêncio', () => {
    const pagina = PAGE();
    expect(pagina).toContain('TENTATIVAS_AUTOMATICAS');
    expect(pagina).toContain('carregar({ silencioso: true })');
    expect(pagina).toContain('Tentando de novo…');
    expect(pagina).toContain('if (!opcoes.silencioso) setErro(null)');
    expect(pagina).toContain('tentativas >= TENTATIVAS_AUTOMATICAS');
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO CARREGANDO]

// 🧪 [INÍCIO: TESTE - CONCILIACAO SKELETON]
describe('Skeleton — esqueleto de espera', () => {
  it('renderiza a quantidade de linhas pedida e fica fora da acessibilidade', () => {
    const html = renderToString(<Skeleton linhas={3} className="w-2/3" />);
    expect(html.match(/animate-pulse/g)?.length).toBe(3);
    expect(html).toContain('w-2/3');
    expect(html).toContain('aria-hidden="true"');
  });

  it('sem `linhas`, sempre desenha ao menos uma', () => {
    const html = renderToString(<Skeleton linhas={0} />);
    expect(html.match(/animate-pulse/g)?.length).toBe(1);
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO SKELETON]
// 🧪 [FIM: TESTE - CONCILIACAOCARREGAMENTO]