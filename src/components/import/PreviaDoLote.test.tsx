import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PreviaDoLote, rotuloDoMotivo } from './PreviaDoLote.tsx';
import type { LinhaDaPreviaVisivel } from './PreviaDoLote.tsx';

/**
 * Render da PRÉVIA (§T2/§T5) — sem DOM: `renderToString` basta para travar a apresentação,
 * como no `EstruturadorExtrato.test.tsx`.
 *
 * O que este teste protege (foi queixa de uso): a tabela cortava em 50 linhas e os números dos
 * cartões não correspondiam ao que aparecia — não dava para conferir se TODAS as movimentações
 * foram lidas.
 */
const linhas = (quantidade: number): LinhaDaPreviaVisivel[] =>
  Array.from({ length: quantidade }, (_, indice) => ({
    date: '2026-08-15',
    description: `MOVIMENTACAO ${indice + 1}`,
    amount: 10 + indice,
    type: indice % 2 === 0 ? 'expense' : 'income',
  }));

const render = (
  props: Partial<React.ComponentProps<typeof PreviaDoLote>> = {},
): string =>
  renderToString(
    <PreviaDoLote
      linhas={linhas(60)}
      duplicadas={4}
      foraDaTabela={0}
      naoReconhecidas={0}
      motivos={{}}
      ignorados={[]}
      formatCurrency={(valor) => valor.toFixed(2)}
      {...props}
    />,
  );

describe('PreviaDoLote (§T2/§T5)', () => {
  it('renderiza TODAS as linhas lidas (sem o corte de 50)', () => {
    const html = render();

    expect(html.match(/MOVIMENTACAO /g)).toHaveLength(60);
    expect(html).toContain('MOVIMENTACAO 60');
    expect(html).not.toContain('MOVIMENTACAO 61');
    // Lista curta: nada de "Mostrar mais".
    expect(html).not.toContain('Mostrar mais');
  });

  it('não trava com MILHARES de linhas: desenha um lote e deixa o resto a um clique', () => {
    const html = render({ linhas: linhas(5000) });

    // Desenha o primeiro lote (a janela não trava com 5.000 linhas)…
    expect(html.match(/MOVIMENTACAO /g)).toHaveLength(200);
    // …e diz quantas existem (5000), com o atalho para o resto: nada escondido em silêncio.
    expect(html).toContain('linhas lidas');
    expect(html).toContain('5000');
    expect(html).toContain('Mostrar mais');
  });

  it('mostra as três origens separadas e a conta do que será importado', () => {
    const html = render({ linhas: linhas(131), duplicadas: 10, foraDaTabela: 141 });

    expect(html).toContain('Movimentações lidas');
    expect(html).toContain('Fora da tabela (resumo/rodapé)');
    expect(html).toContain('Não reconhecidas (sem data/valor)');
    expect(html).toContain('>141<');
    expect(html).toContain('Serão importadas');
    // 131 lidas - 10 duplicadas.
    expect(html).toContain('>121<');
  });

  it('não junta "fora da tabela" com "não reconhecida" numa frase só', () => {
    const html = render({ linhas: linhas(5), foraDaTabela: 3, naoReconhecidas: 2 });

    expect(html).toContain('linha(s) não entraram');
    expect(html).toContain('fora da tabela (resumo, cabeçalho');
    expect(html).toContain('sem data ou valor reconhecível');
    expect(html).not.toContain('linha(s) ficaram fora (resumo, cabeçalho ou rodapé)');
  });

  it('oferece o detalhamento do que ficou de fora quando o servidor manda os motivos', () => {
    const html = render({
      foraDaTabela: 2,
      ignorados: [
        { raw: 'Página 2 de 5', reason: 'SUMMARY_OR_FOOTER' },
        { raw: 'R$ 950,00', reason: 'IGNORED/BALANCE' },
      ],
      onConfigurarEstrutura: () => undefined,
    });

    expect(html).toContain('Ver o que ficou de fora');
    expect(html).toContain('Escolher colunas');
  });

  it('avisa, de forma sutil, que dá para escolher as colunas ignoradas (§UX)', () => {
    // Mesmo SEM nenhuma linha descartada: a opção precisa estar visível, porque é ela que evita
    // o saldo e o ID da operação serem lidos como movimentação.
    const html = render({ onConfigurarEstrutura: () => undefined });

    expect(html).toContain('quais colunas devem ser ignoradas');
    expect(html).toContain('saldo, ID da operação');
    expect(html).toContain('escolher colunas');
    // Sem a opção (arquivos que não são PDF de extrato), o aviso não aparece.
    expect(render()).not.toContain('quais colunas devem ser ignoradas');
  });

  it('traduz o motivo técnico do servidor', () => {
    expect(rotuloDoMotivo('REPEATED_HEADER')).toBe('Cabeçalho repetido de outra página');
    expect(rotuloDoMotivo('IGNORED/BALANCE')).toBe('Coluna ignorada na extração (balance)');
    expect(rotuloDoMotivo('')).toBe('Motivo não informado');
  });
});
