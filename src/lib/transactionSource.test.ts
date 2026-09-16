import { describe, expect, it } from 'vitest';
import {
  categoriaDeSistema,
  categoriaNaoSobrescrivivel,
  isImported,
  sourceFromFormat,
  sourceLabel,
  categorySourceLabel,
} from './transactionSource.ts';

describe('origem do lançamento (§46)', () => {
  it('traduz o formato do lote para a origem', () => {
    expect(sourceFromFormat('OFX')).toBe('ofx');
    expect(sourceFromFormat('CSV')).toBe('csv');
    expect(sourceFromFormat('Excel')).toBe('xlsx');
    expect(sourceFromFormat('PDF')).toBe('pdf');
    expect(sourceFromFormat('Open Finance')).toBe('openfinance');
    expect(sourceFromFormat('Mercado Pago')).toBe('mercadopago');
  });

  it('rotula a origem com um nome legível', () => {
    expect(sourceLabel('mercadopago')).toBe('Mercado Pago');
    expect(sourceLabel('openfinance')).toBe('Open Finance');
    expect(sourceLabel(undefined)).toBe('Manual');
  });

  it('considera importado só o que veio de fora', () => {
    expect(isImported({ source: 'mercadopago', tags: [] })).toBe(true);
    expect(isImported({ source: 'ofx', tags: [] })).toBe(true);
    expect(isImported({ source: 'manual', tags: [] })).toBe(false);
    expect(isImported({ source: 'recurrence', tags: [] })).toBe(false);
    // Gerado pelo recebimento de uma Conta a Receber (§49) — não é importação.
    expect(isImported({ source: 'receivable', tags: [] })).toBe(false);
    // Gerado pelo registro de uma Distribuição de Lucros (§49) — também não.
    expect(isImported({ source: 'profit', tags: [] })).toBe(false);
    // Calculados pelo PRÓPRIO app a partir de um cadastro (§54 estoque / §55 folha): também não
    // são importação — por isso NÃO caem na trava de fatos do §50 e continuam editáveis.
    expect(isImported({ source: 'stock', tags: [] })).toBe(false);
    expect(isImported({ source: 'payroll', tags: [] })).toBe(false);
  });

  it('usa a tag legada quando a origem ainda não existe (registro antigo)', () => {
    expect(isImported({ tags: ['importado'] })).toBe(true);
    expect(isImported({ tags: [] })).toBe(false);
  });

  it('rotula como a categoria foi decidida', () => {
    expect(categorySourceLabel('rule')).toBe('Regra permanente');
    expect(categorySourceLabel('provider')).toBe('Categoria do banco');
    expect(categorySourceLabel('manual')).toBe('Definida por você');
    expect(categorySourceLabel('system')).toBe('Decisão do sistema');
    expect(categorySourceLabel('')).toBe('Automática');
    expect(categorySourceLabel(undefined)).toBe('Automática');
  });

  it('reconhece a decisão NÃO sobrescrevível (manual e sistema) — §M9/D4', () => {
    expect(categoriaNaoSobrescrivivel('manual')).toBe(true);
    expect(categoriaNaoSobrescrivivel('system')).toBe(true);
    expect(categoriaNaoSobrescrivivel('rule')).toBe(false);
    expect(categoriaNaoSobrescrivivel('')).toBe(false);
    expect(categoriaNaoSobrescrivivel(undefined)).toBe(false);
    // Só o sistema é estrutural (não se restaura); manual é restaurável por definição.
    expect(categoriaDeSistema('system')).toBe(true);
    expect(categoriaDeSistema('manual')).toBe(false);
  });
});
