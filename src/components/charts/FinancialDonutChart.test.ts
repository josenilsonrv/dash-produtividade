// 🧪 [INÍCIO: TESTE - FINANCIALDONUTCHART]
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FinancialDonutChart, OUTROS_COLOR, visibleDonutData } from './FinancialDonutChart.tsx';
import type { DonutDatum } from './FinancialDonutChart.tsx';

/**
 * ROSCA POR CATEGORIA (§P2 — D / decisão 6A) — sem DOM: `renderToString` basta, como no
 * `EstruturadorExtrato.test.tsx`.
 *
 * O que este teste protege: o corte silencioso em 8 itens. Antes, tudo além da 8ª categoria
 * DESAPARECIA da rosca e da legenda, então a composição exibida não somava o total. Agora o
 * excedente vira "Outros" (cor neutra) e a soma continua fechando com o total de entrada.
 */

const datum = (name: string, value: number, color?: string): DonutDatum => ({ name, value, color });

const soma = (itens: DonutDatum[]): number => itens.reduce((total, item) => total + item.value, 0);

// 🧪 [INÍCIO: TESTE - VISIBLE DONUT DATA]
describe('visibleDonutData — "Outros" preserva a soma (§6A)', () => {
  it('com itens de sobra dentro do limite não cria "Outros" (nem mexe nos valores)', () => {
    const data = [datum('Mercado', 60, '#f59e0b'), datum('Transporte', 40, '#3b82f6')];

    const shown = visibleDonutData(data, 8);

    expect(shown.map((d) => d.name)).toEqual(['Mercado', 'Transporte']);
    expect(soma(shown)).toBe(100);
  });

  it('acima do limite agrupa o excedente em "Outros", com a cor neutra e nada somindo', () => {
    const data = [datum('A', 50), datum('B', 30), datum('C', 15), datum('D', 5)];

    const shown = visibleDonutData(data, 2);

    expect(shown.map((d) => d.name)).toEqual(['A', 'B', 'Outros']);
    expect(shown[2].value).toBe(20);
    expect(shown[2].color).toBe(OUTROS_COLOR);
    expect(soma(shown)).toBe(soma(data)); // a soma das fatias exibidas é a soma de entrada
  });

  it('ignora valores não positivos (não inventa fatia nem "Outros" negativo)', () => {
    const data = [datum('A', 100), datum('Zerada', 0), datum('Negativa', -50)];

    const shown = visibleDonutData(data, 8);

    expect(shown.map((d) => d.name)).toEqual(['A']);
    expect(soma(shown)).toBe(100);
  });

  it('com legendLimit 0 (ou sem item positivo) não quebra: ou tudo vira "Outros", ou a rosca fica vazia', () => {
    expect(visibleDonutData([datum('A', 10), datum('B', 5)], 0)).toEqual([
      { name: 'Outros', value: 15, color: OUTROS_COLOR },
    ]);
    expect(visibleDonutData([], 8)).toEqual([]);
  });
});
// 🧪 [FIM: TESTE - VISIBLE DONUT DATA]

// 🧪 [INÍCIO: TESTE - FINANCIAL DONUT CHART LEGENDA COM A COR DA C]
describe('FinancialDonutChart — legenda com a cor da categoria (§5A)', () => {
  it('desenha cada item com a SUA cor e agrupa o excedente em "Outros" com a cor neutra', () => {
    const html = renderToString(
      createElement(FinancialDonutChart, {
        title: 'Despesas por Categoria',
        data: [
          datum('Mercado', 50, '#f59e0b'),
          datum('Transporte', 30, '#3b82f6'),
          datum('Lazer', 20, '#ec4899'),
        ],
        legendLimit: 2,
        // Formatação previsível: o número vai cru para o HTML.
        formatValue: (value: number) => `valor:${value}`,
      }),
    );

    expect(html).toContain('Mercado');
    expect(html).toContain('Transporte');
    expect(html).toContain('Outros');
    // A 3ª categoria não some da COMPOSIÇÃO: o valor dela está dentro de "Outros" (20 = Lazer).
    expect(html).not.toContain('>Lazer<');
    expect(html).toContain('valor:20');
    // A cor da fatia é a COR DA CATEGORIA (não a posição na paleta) + a neutra no agrupamento.
    expect(html).toContain('background-color:#f59e0b');
    expect(html).toContain('background-color:#3b82f6');
    expect(html).toContain(`background-color:${OUTROS_COLOR}`);
  });

  it('categoria sem cor cai na paleta (fallback) em vez de sair sem cor', () => {
    const html = renderToString(
      createElement(FinancialDonutChart, {
        data: [datum('Sem cor', 10)],
        legendLimit: 8,
      }),
    );

    // Primeira cor da paleta de distribuição — o fallback documentado (§5A).
    expect(html).toContain('background-color:#6366f1');
  });
});
// 🧪 [FIM: TESTE - FINANCIAL DONUT CHART LEGENDA COM A COR DA C]
// 🧪 [FIM: TESTE - FINANCIALDONUTCHART]
