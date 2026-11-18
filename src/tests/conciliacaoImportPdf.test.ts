// 🧪 [INÍCIO: TESTE - CONCILIACAO IMPORT PDF]
import { describe, expect, it } from 'vitest';

/**
 * ETAPA 3: a Conciliação oferece PDF usando o MESMO extrator da Importação.
 *
 * O botão só abre o `ImportFileModal` com `format="PDF"` e destino CONTA (o card PDF Extrato da
 * Importação). Nenhum parser novo nasce na Conciliação.
 */
const PAGINAS = import.meta.glob('../pages/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const pagina = (nome: string): string => PAGINAS[`../pages/${nome}`] ?? '';

describe('Conciliação — importar PDF', () => {
  it('o cabeçalho oferece OFX, CSV, Excel e PDF', () => {
    const conciliacao = pagina('ReconciliationPage.tsx');
    expect(conciliacao).toContain("(['OFX', 'CSV', 'Excel', 'PDF'] as ImportFormat[])");
  });

  it('o PDF abre o modal com destino CONTA (extrato), como na Importação', () => {
    const conciliacao = pagina('ReconciliationPage.tsx');
    expect(conciliacao).toContain('<ImportFileModal');
    expect(conciliacao).toContain('destinoPadrao="account"');
    expect(conciliacao).toContain('format={importFormat}');
  });

  it('a Conciliação não importa parser de PDF (usa o serviço do modal)', () => {
    const conciliacao = pagina('ReconciliationPage.tsx');
    expect(conciliacao).not.toContain('analisarPdf(');
    expect(conciliacao).not.toContain('previewPdf(');
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO IMPORT PDF]