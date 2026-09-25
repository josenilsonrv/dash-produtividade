// ⚙️ [INÍCIO: LIB - DOWNLOAD]
/** Utilitários de exportação de arquivos (download no navegador). */

// ⚙️ [INÍCIO: LIB - DOWNLOAD - DOWNLOAD TEXT]
export function downloadText(filename: string, text: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
// ⚙️ [FIM: LIB - DOWNLOAD - DOWNLOAD TEXT]

// ⚙️ [INÍCIO: LIB - DOWNLOAD - DOWNLOAD JSON]
export function downloadJson(filename: string, data: unknown): void {
  downloadText(filename, JSON.stringify(data, null, 2), 'application/json;charset=utf-8');
}

/** Gera CSV usando `;` (padrão pt-BR) e escapando aspas. */
// ⚙️ [FIM: LIB - DOWNLOAD - DOWNLOAD JSON]
// ⚙️ [INÍCIO: LIB - DOWNLOAD - TO CSV]
export function toCsv(rows: (string | number)[][]): string {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const value = String(cell ?? '');
          return /[";,\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
        })
        .join(';'))
    .join('\r\n');
}

/** Abre uma janela com HTML formatado e dispara a impressão (permite salvar em PDF). */
// ⚙️ [FIM: LIB - DOWNLOAD - TO CSV]
// ⚙️ [INÍCIO: LIB - DOWNLOAD - OPEN PRINTABLE HTML]
export function openPrintableHtml(title: string, bodyHtml: string): void {
  const win = window.open('', '_blank', 'width=900,height=1000');
  if (!win) return;
  win.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${title}</title>
<style>
  body { font-family: Arial, Helvetica, sans-serif; padding: 24px; color: #111827; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  p.sub { color: #6b7280; font-size: 13px; margin: 0 0 16px; }
  table { width: 100%; border-collapse: collapse; margin-top: 16px; }
  th, td { border-bottom: 1px solid #e5e7eb; padding: 8px; text-align: left; font-size: 13px; }
  th { background: #f3f4f6; text-transform: uppercase; font-size: 11px; letter-spacing: .04em; }
  td.num { text-align: right; }
</style></head><body>${bodyHtml}</body></html>`);
  win.document.close();
  win.focus();
  win.print();
}
// ⚙️ [FIM: LIB - DOWNLOAD - OPEN PRINTABLE HTML]
// ⚙️ [FIM: LIB - DOWNLOAD]
