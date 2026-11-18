// ⚙️ [INÍCIO: LIB - CSV]
export interface CsvTable {
  headers: string[];
  rows: string[][];
}

/** Detecta o delimitador mais provável na primeira linha. */
// ⚙️ [INÍCIO: LIB - CSV - DETECT DELIMITER]
function detectDelimiter(content: string): string {
  const firstLine = content.split(/\r?\n/)[0] ?? '';
  const counts: Record<string, number> = { ',': 0, ';': 0, '\t': 0 };
  for (const ch of firstLine) {
    if (ch in counts) counts[ch] += 1;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}

/** Parser de CSV tolerante (aspas, escape de aspas, quebra de linha). */
// ⚙️ [FIM: LIB - CSV - DETECT DELIMITER]
// ⚙️ [INÍCIO: LIB - CSV - PARSE CSV]
export function parseCsv(text: string, delimiter?: string): CsvTable {
  const content = text.replace(/^\uFEFF/, '');
  const delim = delimiter ?? detectDelimiter(content);
  const rows: string[][] = [];
  let field = '';
  let row: string[] = [];
  let inQuotes = false;

  for (let i = 0; i < content.length; i += 1) {
    const char = content[i];
    if (inQuotes) {
      if (char === '"') {
        if (content[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === delim) {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (char !== '\r') {
      field += char;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  const nonEmpty = rows.filter((r) => r.some((c) => c.trim() !== ''));
  const headers = nonEmpty.length > 0 ? nonEmpty[0].map((h) => h.trim()) : [];
  return { headers, rows: nonEmpty.slice(1) };
}

/** Converte "R$ 1.234,56" / "1,234.56" / "1234.56" em número. */
// ⚙️ [FIM: LIB - CSV - PARSE CSV]
// ⚙️ [INÍCIO: LIB - CSV - PARSE AMOUNT]
export function parseAmount(raw: string): number {
  if (!raw) return 0;
  let texto = String(raw).trim();
  if (!texto) return 0;

  let negativo = false;
  // Marcador contabil `D`/`C` (D = debito/saida; C = credito/entrada).
  const marcador = /([DC])\s*$/i.exec(texto);
  if (marcador) {
    if (marcador[1].toUpperCase() === 'D') negativo = true;
    texto = texto.slice(0, marcador.index).trim();
  }
  // Negativo entre parenteses: `(2,00)`.
  if (/^\(.*\)$/.test(texto)) {
    negativo = true;
    texto = texto.slice(1, -1).trim();
  }
  // Menos no FIM (`2,00-`): tolerancia de alguns bancos. A EXIBICAO usa o menos a ESQUERDA.
  if (/-$/.test(texto)) {
    negativo = true;
    texto = texto.slice(0, -1).trim();
  }

  const cleaned = texto.replace(/[^\d,.-]/g, '').trim();
  if (!cleaned) return 0;
  let normalized = cleaned;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    normalized = cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')
      ? cleaned.replace(/\./g, '').replace(',', '.')
      : cleaned.replace(/,/g, '');
  } else if (cleaned.includes(',')) {
    normalized = cleaned.replace(',', '.');
  }
  const value = Number(normalized);
  if (!Number.isFinite(value)) return 0;
  return negativo ? -Math.abs(value) : value;
}

/** Normaliza datas em `YYYY-MM-DD` (aceita ISO e dd/mm/aaaa). */
// ⚙️ [FIM: LIB - CSV - PARSE AMOUNT]
// ⚙️ [INÍCIO: LIB - CSV - PARSE DATE]
export function parseDate(raw: string): string {
  if (!raw) return '';
  const value = raw.trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(value);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  const br = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(value);
  if (br) {
    const year = br[3].length === 2 ? `20${br[3]}` : br[3];
    return `${year}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}`;
  }
  return '';
}
// ⚙️ [FIM: LIB - CSV - PARSE DATE]
// ⚙️ [FIM: LIB - CSV]
