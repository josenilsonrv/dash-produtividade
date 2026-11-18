// 🧪 [INÍCIO: TESTE - IMPORTACAO EXTRATORES UNICOS]
import { describe, expect, it } from 'vitest';

/**
 * CERTIFICAÇÃO (Etapa 0): a Conciliação NÃO tem extrator próprio.
 *
 * Ela abre o MESMO `ImportFileModal` da Importação — e é lá (e só lá) que `parseOfx`, `parseCsv`,
 * `readXlsxFile`, `analisarPdf` e `previewPdf` são chamados. O lote cai no MESMO histórico
 * (`importJobs`) da página de Importações.
 */
const PAGINAS = import.meta.glob('../pages/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const MODAL = import.meta.glob('../components/import/ImportFileModal.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const CONTEXTO = import.meta.glob('../context/AppContext.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const pagina = (nome: string): string => PAGINAS[`../pages/${nome}`] ?? '';
const modal = Object.values(MODAL)[0] ?? '';
const contexto = Object.values(CONTEXTO)[0] ?? '';
const EXTRATORES = ['parseOfx(', 'parseCsv(', 'readXlsxFile(', 'previewPdf(', 'analisarPdf('];

describe('Importação — um caminho só de extração', () => {
  it('Importação e Conciliação renderizam o MESMO ImportFileModal', () => {
    expect(pagina('ImportPage.tsx')).toContain("from '../components/import/ImportFileModal.tsx'");
    expect(pagina('ReconciliationPage.tsx')).toContain(
      "from '../components/import/ImportFileModal.tsx'",
    );
    expect(pagina('ImportPage.tsx')).toContain('<ImportFileModal');
    expect(pagina('ReconciliationPage.tsx')).toContain('<ImportFileModal');
  });

  it('a Conciliação NÃO chama extrator nenhum diretamente', () => {
    const conciliacao = pagina('ReconciliationPage.tsx');
    for (const extrator of EXTRATORES) {
      expect(conciliacao).not.toContain(extrator);
    }
  });

  it('os extratores são chamados dentro do modal (o dono do formato)', () => {
    for (const extrator of EXTRATORES) {
      expect(modal).toContain(extrator);
    }
  });

  it('o lote usa o fluxo do AppContext e entra no histórico de importações', () => {
    expect(modal).toContain('importTransactions(');
    expect(modal).toContain('importarLoteAssincrono(');
    expect(contexto).toContain('importJobs.refresh()');
  });
});
// 🧪 [FIM: TESTE - IMPORTACAO EXTRATORES UNICOS]