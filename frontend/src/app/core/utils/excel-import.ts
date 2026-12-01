import { type CurrencyCode, toMinorUnits } from '../models/finance.models';

export interface RawSheetData {
  name: string;
  rows: unknown[][];
  /** Color RGB hex (ej. 'FFFF00', 'FF9900', '00FF00') por fila/columna cuando está disponible. */
  cellColors?: (string | null)[][];
}

export interface ParsedExcelTransaction {
  sheetName: string;
  date: string; // YYYY-MM-DD
  type: 'in' | 'out';
  description: string;
  categoryName: string;
  originName: string;
  currency: CurrencyCode;
  amountMinorUnits: number;
  isCarryOver: boolean;
}

export interface ParsedExcelFixedRow {
  sheetName: string;
  year: number;
  name: string;
  currency: CurrencyCode;
  monthlyAmounts: { month: number; amountMinorUnits: number }[];
}

export type FixedImportPaidMode = 'through_current' | 'before_current' | 'all_pending';

export function resolveImportedFixedEntryStatus(
  entryYear: number,
  entryMonth: number,
  currYear: number,
  currMonth: number,
  mode: FixedImportPaidMode = 'through_current',
): 'paid' | 'pending' {
  if (mode === 'all_pending') return 'pending';
  if (mode === 'before_current') {
    return entryYear < currYear || (entryYear === currYear && entryMonth < currMonth)
      ? 'paid'
      : 'pending';
  }
  return entryYear < currYear || (entryYear === currYear && entryMonth <= currMonth)
    ? 'paid'
    : 'pending';
}

export type CardColorHint = 'mercadopago' | 'bbva' | 'paid_history' | 'other';

export interface ParsedExcelCardPurchase {
  key: string;
  sheetName: string;
  description: string;
  currency: CurrencyCode;
  firstStatementYear: number;
  firstStatementMonth: number;
  totalAmountMinorUnits: number;
  rowColorHex: string | null;
  colorHint: CardColorHint;
  installments: {
    year: number;
    month: number;
    amountMinorUnits: number;
    isPaidByColor: boolean;
  }[];
}

export interface ExcelWorkbookAnalysis {
  kind: 'registro_gastos' | 'deudas_tarjeta' | 'mixed' | 'unknown';
  monthlySheets: { name: string; year: number; month: number; txCount: number }[];
  fixedSheets: { name: string; year: number; itemCount: number }[];
  cardSheets: { name: string; currency: CurrencyCode; purchaseCount: number; recommended: boolean }[];
  transactions: ParsedExcelTransaction[];
  fixedRows: ParsedExcelFixedRow[];
  cardPurchases: ParsedExcelCardPurchase[];
  detectedCategories: string[];
  detectedOrigins: string[];
  detectedCardColors: { hex: string; label: string; hint: CardColorHint; count: number }[];
}

const SPANISH_MONTHS: Record<string, number> = {
  enero: 1,
  ene: 1,
  febrero: 2,
  feb: 2,
  marzo: 3,
  mar: 3,
  abril: 4,
  abr: 4,
  mayo: 5,
  may: 5,
  junio: 6,
  jun: 6,
  julio: 7,
  jul: 7,
  agosto: 8,
  ago: 8,
  septiembre: 9,
  setiembre: 9,
  sep: 9,
  octubre: 10,
  oct: 10,
  noviembre: 11,
  nov: 11,
  diciembre: 12,
  dic: 12,
};

const CARRY_OVER_PATTERNS = [
  /^restante\b/i,
  /^resto\b/i,
  /^sobrante\b/i,
  /^saldo\s+(inicial|anterior)/i,
  /^arrastre\b/i,
];

const USD_BALANCE_LABEL_PATTERNS = [
  /^d[oó]lares?\s+banco\b/i,
  /^d[oó]lares?\s+(restante|anterior|disponible|en\s+cuenta)/i,
];

const IGNORE_ROW_NAMES = [
  /^total\b/i,
  /^subtotal\b/i,
  /^variaci[oó]n/i,
  /^aumentos?\b/i,
  /^resumen\b/i,
  /^d[oó]lar\b/i,
  /^precio\s+d[oó]lar/i,
  /^valor\s+pesificado/i,
  /^cotizaci[oó]n/i,
  /^producto\s*\/\s*mes/i,
  /^cosa$/i,
  /^servicios$/i,
  /^impuestos$/i,
  /^tarjeta$/i,
];

export function normalizeText(val: unknown): string {
  if (val == null) return '';
  return String(val).trim();
}

export function normalizeHexColor(rgb: string | null | undefined): string | null {
  if (!rgb) return null;
  let clean = rgb.trim().toUpperCase().replace(/^#/, '');
  // ARGB (8 chars) -> RGB (6 chars)
  if (clean.length === 8) clean = clean.slice(2);
  if (!/^[0-9A-F]{6}$/.test(clean)) return null;
  if (clean === 'FFFFFF' || clean === '000000') return null;
  return clean;
}

export function classifyCardRowColor(hex: string | null): { hint: CardColorHint; label: string } {
  if (!hex) return { hint: 'other', label: 'Sin color' };
  if (hex === 'FFFF00' || hex === 'FFF2CC' || hex === 'FFE599') {
    return { hint: 'mercadopago', label: 'Amarillo (MercadoPago)' };
  }
  if (hex === 'FF9900' || hex === 'F6B26B' || hex === 'E69138') {
    return { hint: 'bbva', label: 'Naranja (BBVA)' };
  }
  if (hex === '00FF00' || hex === '93C47D' || hex === 'B6D7A8') {
    return { hint: 'paid_history', label: 'Verde (Histórico pagado)' };
  }
  return { hint: 'other', label: `Color #${hex}` };
}

export function excelSerialToIso(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 20000 || serial > 90000) return null;
  const utcMs = Date.UTC(1899, 11, 30) + Math.floor(serial) * 86_400_000;
  const d = new Date(utcMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseCellDateIso(val: unknown, fallbackYear?: number, fallbackMonth?: number): string | null {
  if (val == null) return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return `${val.getUTCFullYear()}-${String(val.getUTCMonth() + 1).padStart(2, '0')}-${String(val.getUTCDate()).padStart(2, '0')}`;
  }
  if (typeof val === 'number') {
    if (val >= 1 && val <= 31 && fallbackYear && fallbackMonth) {
      return `${fallbackYear}-${String(fallbackMonth).padStart(2, '0')}-${String(Math.floor(val)).padStart(2, '0')}`;
    }
    return excelSerialToIso(val);
  }
  const str = String(val).trim();
  if (!str) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const dmy = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    let year = Number(dmy[3]);
    if (year < 100) year += 2000;
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  const num = Number(str);
  if (Number.isFinite(num)) return excelSerialToIso(num);
  return null;
}

export function parseMonthYearHeader(val: unknown): { year: number; month: number } | null {
  if (val == null) return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return { year: val.getUTCFullYear(), month: val.getUTCMonth() + 1 };
  }
  if (typeof val === 'number') {
    const iso = excelSerialToIso(val);
    if (!iso) return null;
    const [y, m] = iso.split('-').map(Number);
    return { year: y, month: m };
  }
  const str = String(val).trim().toLowerCase();
  if (!str) return null;
  if (/^\d{5}(\.\d+)?$/.test(str)) {
    const iso = excelSerialToIso(Number(str));
    if (!iso) return null;
    const [y, m] = iso.split('-').map(Number);
    return { year: y, month: m };
  }
  const match = str.match(/([a-záéíóúñ]+)\s*[-/]?\s*(20\d{2})/);
  if (match) {
    const month = SPANISH_MONTHS[match[1]];
    if (month) return { year: Number(match[2]), month };
  }
  return null;
}

export function parseAmountNumber(val: unknown): number {
  if (val == null || val === '') return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  let str = String(val).trim();
  if (!str) return 0;
  str = str.replace(/[$\sUSusd]/g, '');
  if (str.includes(',') && str.includes('.')) {
    if (str.lastIndexOf(',') > str.lastIndexOf('.')) {
      str = str.replace(/\./g, '').replace(',', '.');
    } else {
      str = str.replace(/,/g, '');
    }
  } else if (str.includes(',')) {
    str = str.replace(',', '.');
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(str)) {
    str = str.replace(/\./g, '');
  }
  const n = Number(str);
  return Number.isFinite(n) ? n : 0;
}

const FIXED_CREDENTIAL_OR_NOTE_PATTERNS = [
  /\S+@\S+\.\S+/,
  /^https?:\/\//i,
  /^(cuenta|usuario|user|clave|contrase[ñn]a|pass(word)?|nis|link|web)\b/i,
  /^n[°º]?\s*(de\s+)?(cliente|cuenta|servicio|medidor)\b/i,
];

function isIgnoredRowLabel(name: string): boolean {
  const clean = name.trim();
  if (!clean) return true;
  return IGNORE_ROW_NAMES.some((re) => re.test(clean));
}

function isLikelyCredentialOrNoteRow(name: string): boolean {
  const clean = name.trim();
  if (FIXED_CREDENTIAL_OR_NOTE_PATTERNS.some((re) => re.test(clean))) return true;
  if (
    !/\s/.test(clean) &&
    clean.length >= 8 &&
    /[a-z]/.test(clean) &&
    /[A-Z]/.test(clean) &&
    /\d/.test(clean)
  ) {
    return true;
  }
  return false;
}

function isCarryOverDescription(desc: string): boolean {
  const clean = desc.trim();
  return CARRY_OVER_PATTERNS.some((re) => re.test(clean));
}

function isUsdBalanceLabel(desc: string): boolean {
  const clean = desc.trim();
  return USD_BALANCE_LABEL_PATTERNS.some((re) => re.test(clean));
}

/**
 * Analiza todas las hojas de un workbook (.xlsx) y detecta automáticamente:
 * - Hojas mensuales de movimientos (ARS + USD) con detección exacta de arrastres
 * - Hojas de Fijos Mensuales (Cosa | Ene..Dic)
 * - Hojas de Deudas Tarjeta (Producto / Mes | mes año...) con detección de colores por tarjeta
 */
export function analyzeExcelWorkbook(sheets: RawSheetData[]): ExcelWorkbookAnalysis {
  const monthlySheets: ExcelWorkbookAnalysis['monthlySheets'] = [];
  const fixedSheets: ExcelWorkbookAnalysis['fixedSheets'] = [];
  const cardSheets: ExcelWorkbookAnalysis['cardSheets'] = [];
  const transactions: ParsedExcelTransaction[] = [];
  const fixedRows: ParsedExcelFixedRow[] = [];
  const cardPurchases: ParsedExcelCardPurchase[] = [];

  const categoriesSet = new Set<string>();
  const originsSet = new Set<string>();

  const rawMonthly: { sheet: RawSheetData; year: number; month: number }[] = [];

  for (const sheet of sheets) {
    const lowerName = sheet.name.toLowerCase();
    const headerRow0 = sheet.rows[0] ?? [];

    const fixedMatch = lowerName.match(/fijos?.*(20\d{2})/);
    if (fixedMatch) {
      const year = Number(fixedMatch[1]);
      const parsed = parseFixedSheet(sheet, year);
      if (parsed.length > 0) {
        fixedSheets.push({ name: sheet.name, year, itemCount: parsed.length });
        fixedRows.push(...parsed);
      }
      continue;
    }

    const monthYear = parseMonthYearHeader(sheet.name);
    const hasTxHeader =
      normalizeText(headerRow0[0]).toLowerCase() === 'dia' &&
      normalizeText(headerRow0[1]).toLowerCase() === 'nombre';
    if (monthYear && hasTxHeader) {
      rawMonthly.push({ sheet, year: monthYear.year, month: monthYear.month });
      continue;
    }

    const parsedCards = parseCardSheet(sheet);
    if (parsedCards.purchases.length > 0) {
      cardSheets.push({
        name: sheet.name,
        currency: parsedCards.currency,
        purchaseCount: parsedCards.purchases.length,
        recommended: false,
      });
      cardPurchases.push(...parsedCards.purchases);
    }
  }

  // Ordenar hojas mensuales de más antigua a más nueva para detectar arrastres con precisión
  rawMonthly.sort((a, b) => a.year - b.year || a.month - b.month);
  let hasSeenUsdSheet = false;
  let runningUsdMinor = 0;

  rawMonthly.forEach(({ sheet, year, month }, idx) => {
    const isEarliestArsMonth = idx === 0;
    const txs = parseMonthlySheet(
      sheet,
      year,
      month,
      isEarliestArsMonth,
      hasSeenUsdSheet,
      runningUsdMinor,
    );

    const monthUsdTxs = txs.filter((t) => t.currency === 'USD');
    if (monthUsdTxs.length > 0) {
      hasSeenUsdSheet = true;
      for (const utx of monthUsdTxs) {
        if (utx.isCarryOver) continue;
        runningUsdMinor += utx.type === 'in' ? utx.amountMinorUnits : -utx.amountMinorUnits;
      }
    }

    monthlySheets.push({ name: sheet.name, year, month, txCount: txs.length });
    for (const tx of txs) {
      if (tx.categoryName) categoriesSet.add(tx.categoryName);
      if (tx.originName) originsSet.add(tx.originName);
    }
    transactions.push(...txs);
  });

  // Recomendar la hoja más completa por moneda en Deudas Tarjeta
  for (const curr of ['ARS', 'USD'] as CurrencyCode[]) {
    const candidates = cardSheets.filter((s) => s.currency === curr);
    if (candidates.length > 0) {
      const best = candidates.reduce((a, b) => (b.purchaseCount > a.purchaseCount ? b : a));
      best.recommended = true;
    }
  }

  // Agrupar colores detectados en compras de tarjeta
  const colorCounts = new Map<string, { hex: string; label: string; hint: CardColorHint; count: number }>();
  for (const p of cardPurchases) {
    const key = p.rowColorHex ?? 'NONE';
    const existing = colorCounts.get(key);
    if (existing) {
      existing.count++;
    } else {
      const info = classifyCardRowColor(p.rowColorHex);
      colorCounts.set(key, {
        hex: key,
        label: info.label,
        hint: info.hint,
        count: 1,
      });
    }
  }

  const hasRegistro = monthlySheets.length > 0 || fixedSheets.length > 0;
  const hasCards = cardSheets.length > 0;
  const kind =
    hasRegistro && hasCards
      ? 'mixed'
      : hasRegistro
        ? 'registro_gastos'
        : hasCards
          ? 'deudas_tarjeta'
          : 'unknown';

  return {
    kind,
    monthlySheets,
    fixedSheets,
    cardSheets,
    transactions,
    fixedRows,
    cardPurchases,
    detectedCategories: [...categoriesSet].sort((a, b) => a.localeCompare(b)),
    detectedOrigins: [...originsSet].sort((a, b) => a.localeCompare(b)),
    detectedCardColors: [...colorCounts.values()].sort((a, b) => b.count - a.count),
  };
}

function parseMonthlySheet(
  sheet: RawSheetData,
  year: number,
  month: number,
  isEarliestArsMonth: boolean,
  hasSeenUsdSheet: boolean,
  prevMonthEndingUsdMinor: number,
): ParsedExcelTransaction[] {
  const header = sheet.rows[0] ?? [];
  const blocks: { startCol: number; currency: CurrencyCode }[] = [];

  for (let c = 0; c < header.length; c++) {
    const h0 = normalizeText(header[c]).toLowerCase();
    const h1 = normalizeText(header[c + 1]).toLowerCase();
    if (h0 === 'dia' && h1 === 'nombre') {
      blocks.push({ startCol: c, currency: blocks.length === 0 ? 'ARS' : 'USD' });
    }
  }

  const out: ParsedExcelTransaction[] = [];
  let usdCarryOverMatchedInSheet = false;

  for (let r = 1; r < sheet.rows.length; r++) {
    const row = sheet.rows[r];
    if (!row) continue;

    for (const block of blocks) {
      const c = block.startCol;
      const dateIso = parseCellDateIso(row[c], year, month);
      const description = normalizeText(row[c + 1]);
      const categoryName = normalizeText(row[c + 2]);
      const debe = parseAmountNumber(row[c + 3]);
      const haber = parseAmountNumber(row[c + 4]);
      const originName = normalizeText(row[c + 5]);

      if (!dateIso || !description) continue;
      if (debe <= 0 && haber <= 0) continue;

      const type: 'in' | 'out' = debe > 0 ? 'in' : 'out';
      const amountMinor = toMinorUnits(debe > 0 ? debe : haber);

      let carryOver = false;
      if (block.currency === 'ARS') {
        carryOver = !isEarliestArsMonth && type === 'in' && isCarryOverDescription(description);
      } else {
        // USD: detectar arrastres explícitos ("Restante Junio", "Sobrante Dolar")
        // y arrastres implícitos ("Dolares Banco" cuyo monto coincide con el cierre USD del mes previo)
        if (hasSeenUsdSheet && type === 'in') {
          if (isCarryOverDescription(description)) {
            carryOver = true;
          } else if (
            !usdCarryOverMatchedInSheet &&
            prevMonthEndingUsdMinor > 0 &&
            isUsdBalanceLabel(description) &&
            Math.abs(amountMinor - prevMonthEndingUsdMinor) <= 5
          ) {
            carryOver = true;
            usdCarryOverMatchedInSheet = true;
          }
        }
      }

      out.push({
        sheetName: sheet.name,
        date: dateIso,
        type,
        description,
        categoryName,
        originName: originName || (block.currency === 'USD' ? 'BBVA' : 'MercadoPago'),
        currency: block.currency,
        amountMinorUnits: amountMinor,
        isCarryOver: carryOver,
      });
    }
  }
  return out;
}

function parseFixedSheet(sheet: RawSheetData, year: number): ParsedExcelFixedRow[] {
  const header = sheet.rows[0] ?? [];
  const monthCols: { col: number; month: number }[] = [];

  for (let c = 1; c < header.length; c++) {
    const label = normalizeText(header[c]).toLowerCase();
    const month = SPANISH_MONTHS[label];
    if (month) {
      monthCols.push({ col: c, month });
    }
  }

  if (monthCols.length === 0) return [];

  const result: ParsedExcelFixedRow[] = [];
  for (let r = 1; r < sheet.rows.length; r++) {
    const row = sheet.rows[r];
    if (!row) continue;
    const name = normalizeText(row[0]);
    if (isIgnoredRowLabel(name) || isLikelyCredentialOrNoteRow(name)) continue;

    const monthlyAmounts: { month: number; amountMinorUnits: number }[] = [];
    for (const mc of monthCols) {
      const amount = parseAmountNumber(row[mc.col]);
      if (amount > 0) {
        monthlyAmounts.push({ month: mc.month, amountMinorUnits: toMinorUnits(amount) });
      }
    }

    if (monthlyAmounts.length === 0) continue;
    const lowerName = name.toLowerCase();
    const isLikelyUsd =
      lowerName.includes('claude') || lowerName.includes('chatgpt') || lowerName.includes('usd');
    result.push({
      sheetName: sheet.name,
      year,
      name,
      currency: isLikelyUsd ? 'USD' : 'ARS',
      monthlyAmounts,
    });
  }

  return result;
}

function parseCardSheet(
  sheet: RawSheetData,
): { currency: CurrencyCode; purchases: ParsedExcelCardPurchase[] } {
  const lowerSheet = sheet.name.toLowerCase();
  const currency: CurrencyCode =
    lowerSheet.includes('dolar') || lowerSheet.includes('usd') ? 'USD' : 'ARS';

  let headerRowIdx = -1;
  let monthCols: { col: number; year: number; month: number }[] = [];

  for (let r = 0; r < Math.min(8, sheet.rows.length); r++) {
    const row = sheet.rows[r] ?? [];
    const cols: { col: number; year: number; month: number }[] = [];
    for (let c = 1; c < row.length; c++) {
      const ym = parseMonthYearHeader(row[c]);
      if (ym) cols.push({ col: c, year: ym.year, month: ym.month });
    }
    if (cols.length >= 3) {
      headerRowIdx = r;
      monthCols = cols;
      break;
    }
  }

  if (headerRowIdx < 0 || monthCols.length === 0) {
    return { currency, purchases: [] };
  }

  const purchases: ParsedExcelCardPurchase[] = [];
  for (let r = headerRowIdx + 1; r < sheet.rows.length; r++) {
    const row = sheet.rows[r];
    if (!row) continue;
    const description = normalizeText(row[0]);
    if (isIgnoredRowLabel(description)) continue;

    const rowColorHex = normalizeHexColor(sheet.cellColors?.[r]?.[0]);
    const colorInfo = classifyCardRowColor(rowColorHex);

    const installments: ParsedExcelCardPurchase['installments'] = [];
    for (const mc of monthCols) {
      const amount = parseAmountNumber(row[mc.col]);
      if (amount > 0) {
        const cellHex = normalizeHexColor(sheet.cellColors?.[r]?.[mc.col]);
        const isPaidByColor = classifyCardRowColor(cellHex).hint === 'paid_history';
        installments.push({
          year: mc.year,
          month: mc.month,
          amountMinorUnits: toMinorUnits(amount),
          isPaidByColor,
        });
      }
    }

    if (installments.length === 0) continue;
    const total = installments.reduce((sum, i) => sum + i.amountMinorUnits, 0);
    purchases.push({
      key: `${sheet.name}:${r}:${description}`,
      sheetName: sheet.name,
      description,
      currency,
      firstStatementYear: installments[0].year,
      firstStatementMonth: installments[0].month,
      totalAmountMinorUnits: total,
      rowColorHex,
      colorHint: colorInfo.hint,
      installments,
    });
  }

  return { currency, purchases };
}
