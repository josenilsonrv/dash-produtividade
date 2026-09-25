// ⚙️ [INÍCIO: LIB - MONEY]
/**
 * MÁSCARA DE DINHEIRO (pt-BR) — a regra num só lugar.
 *
 * Todo campo de valor em reais mostra sempre `10,00` (duas casas, vírgula). A regra é PURA (sem
 * React/DOM) para poder ser testada, e o componente que a usa vive em `components/ui/Field.tsx`.
 *
 * Duas operações, de propósito separadas:
 * - `mascararCentavos` — o que o usuário DIGITA: cada dígito empurra o valor para a direita
 *   (`1` -> `0,01`, `100` -> `1,00`, `1000` -> `10,00`);
 * - `formatarMoeda` — normaliza QUALQUER valor vindo de fora (número, `"10"`, `"50.5"`, `"10,00"`)
 *   para a mesma máscara, para a edição abrir já formatada.
 *
 * Nada de separador de milhar (`1000,00`, não `1.000,00`): mantém as conversões numéricas que já
 * existem no app (`Number(valor.replace(',', '.'))`) funcionando sem surpresa.
 */

/** Só os dígitos do texto — a base da máscara. */
// ⚙️ [INÍCIO: LIB - MONEY - SO DIGITOS]
export function soDigitos(texto: string): string {
  return String(texto ?? '').replace(/\D/g, '');
}

/** O texto veio com sinal negativo? (só o saldo usa: pode ser negativo.) */
const negativo = (texto: string): boolean => String(texto ?? '').trim().startsWith('-');

/** Teto de dígitos para não estourar a precisão do `number`. */
const MAX_DIGITOS = 15;

/**
 * Máscara de CENTAVOS: o que o usuário digita vira reais.
 * `"1000"` -> `"10,00"`; vazio/`"0"` -> `"0,00"`; sinal negativo preservado.
 */
// ⚙️ [FIM: LIB - MONEY - SO DIGITOS]
// ⚙️ [INÍCIO: LIB - MONEY - MASCARAR CENTAVOS]
export function mascararCentavos(texto: string): string {
  const digitos = soDigitos(texto).slice(0, MAX_DIGITOS) || '0';
  const centavos = Number.parseInt(digitos, 10) || 0;
  const formatado = `${Math.floor(centavos / 100)},${String(centavos % 100).padStart(2, '0')}`;
  return negativo(texto) && centavos > 0 ? `-${formatado}` : formatado;
}

/**
 * Normaliza para a máscara um valor QUALQUER (número, `"10"`, `"50.5"`, `"10,00"`, `"-50.5"`).
 * Vazio -> `"0,00"` (o padrão do app).
 *
 * Como decidir: se já tem vírgula, está mascarado (os dígitos são centavos); se não tem, é um
 * número em reais (vem de um lançamento existente) — a máscara SEMPRE devolve com vírgula.
 */
// ⚙️ [FIM: LIB - MONEY - MASCARAR CENTAVOS]
// ⚙️ [INÍCIO: LIB - MONEY - FORMATAR MOEDA]
export function formatarMoeda(valor: string | number): string {
  if (valor === '' || valor === null || valor === undefined) return '0,00';
  if (typeof valor === 'number') {
    return Number.isFinite(valor) ? mascararCentavos(String(Math.round(valor * 100))) : '0,00';
  }
  const texto = String(valor).trim();
  if (!texto) return '0,00';
  if (texto.includes(',')) return mascararCentavos(texto);
  const numero = Number(texto);
  if (Number.isFinite(numero)) return mascararCentavos(String(Math.round(numero * 100)));
  return mascararCentavos(texto);
}

/**
 * Lê um valor em reais de um texto (`"10,00"`, `"1.234,56"`, `"1234.56"`, `"-50,00"`).
 * Tolerante ao formato: usa a mesma regra do parser de extratos (`lib/csv.ts::parseAmount`).
 */
// ⚙️ [FIM: LIB - MONEY - FORMATAR MOEDA]
// ⚙️ [INÍCIO: LIB - MONEY - VALOR DA MOEDA]
export function valorDaMoeda(texto: string): number {
  const limpo = String(texto ?? '').replace(/[^\d,.-]/g, '').trim();
  if (!limpo) return 0;
  let normalizado = limpo;
  if (limpo.includes(',') && limpo.includes('.')) {
    normalizado =
      limpo.lastIndexOf(',') > limpo.lastIndexOf('.')
        ? limpo.replace(/\./g, '').replace(',', '.')
        : limpo.replace(/,/g, '');
  } else if (limpo.includes(',')) {
    normalizado = limpo.replace(',', '.');
  }
  const valor = Number(normalizado);
  return Number.isFinite(valor) ? valor : 0;
}
// ⚙️ [FIM: LIB - MONEY - VALOR DA MOEDA]
// ⚙️ [FIM: LIB - MONEY]
