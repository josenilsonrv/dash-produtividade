// ⚙️ [INÍCIO: LIB - OFX]
export interface OfxEntry {
  date: string;
  amount: number;
  description: string;
  type: 'income' | 'expense';
  /** Identificador único do lançamento no OFX — usado na deduplicação (§43). */
  fitid?: string;
}

// ⚙️ [INÍCIO: LIB - OFX - READ TAG]
function readTag(body: string, name: string): string {
  const match = new RegExp(`<${name}>([^<\\r\\n]*)`, 'i').exec(body);
  return match ? match[1].trim() : '';
}

/** OFX usa `YYYYMMDDHHMMSS[-3:BRT]`; retorna `YYYY-MM-DD`. */
// ⚙️ [FIM: LIB - OFX - READ TAG]
// ⚙️ [INÍCIO: LIB - OFX - TO ISO DATE]
function toIsoDate(raw: string): string {
  const digits = raw.replace(/[^\d]/g, '');
  if (digits.length < 8) return '';
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
}

/** Extrai os lançamentos (`<STMTTRN>`) de um arquivo OFX. */
// ⚙️ [FIM: LIB - OFX - TO ISO DATE]
// ⚙️ [INÍCIO: LIB - OFX - PARSE OFX]
export function parseOfx(text: string): OfxEntry[] {
  const entries: OfxEntry[] = [];
  const blocks = text.split(/<STMTTRN>/i).slice(1);

  blocks.forEach((block) => {
    const body = block.split(/<\/STMTTRN>/i)[0] ?? '';
    const amountRaw = readTag(body, 'TRNAMT');
    const dateRaw = readTag(body, 'DTPOSTED');
    if (!amountRaw || !dateRaw) return;

    const amount = Number(amountRaw.replace(',', '.'));
    if (!Number.isFinite(amount)) return;

    const description = readTag(body, 'MEMO') || readTag(body, 'NAME') || 'Lançamento OFX';
    const fitid = readTag(body, 'FITID');
    entries.push({
      date: toIsoDate(dateRaw),
      amount: Math.abs(amount),
      description,
      type: amount >= 0 ? 'income' : 'expense',
      fitid: fitid || undefined,
    });
  });

  return entries;
}
// ⚙️ [FIM: LIB - OFX - PARSE OFX]
// ⚙️ [FIM: LIB - OFX]
