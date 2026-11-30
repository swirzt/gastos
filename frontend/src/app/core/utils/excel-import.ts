import { type CurrencyCode, toMinorUnits } from '../models/finance.models';

export interface RawSheetData {
  name: string;
  rows: unknown[][];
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

export interface ParsedExcelCardPurchase {
  sheetName: string;
  description: string;
  currency: CurrencyCode;
  firstStatementYear: number;
  firstStatementMonth: number;
  totalAmountMinorUnits: number;
  installments: { year: number; month: number; amountMinorUnits: number }[];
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
  /^restante\s+(efectivo|digital|usd|dolares)/i,
  /^saldo\s+inicial/i,
  /^arrastre/i,
];

const IGNORE_ROW_NAMES = [
  /^total\b/i,
  /^subtotal\b/i,
  /^variaci[oó]n/i,
  /^aumentos?\b/i,
  /^resumen\b/i,
  /^d[oó]lar\b/i,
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

export function excelSerialToIso(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 20000 || serial > 90000) return null;
  // Excel epoch: 1899-12-30 UTC (compensando bug bisiesto 1900)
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
  // Serial string like "45444.0"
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
  // Formato argentino "1.234,56" -> "1234.56"
  if (str.includes(',') && str.includes('.')) {
    if (str.lastIndexOf(',') > str.lastIndexOf('.')) {
      str = str.replace(/\./g, '').replace(',', '.');
    } else {
      str = str.replace(/,/g, '');
    }
  } else if (str.includes(',')) {
    str = str.replace(',', '.');
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(str)) {
    // Separador de miles argentino sin decimales (ej: "5.600" o "1.250.000")
    str = str.replace(/\./g, '');
  }
  const n = Number(str);
  return Number.isFinite(n) ? n : 0;
}

function isIgnoredRowLabel(name: string): boolean {
  const clean = name.trim();
  if (!clean) return true;
  return IGNORE_ROW_NAMES.some((re) => re.test(clean));
}

function isCarryOverDescription(desc: string): boolean {
  const clean = desc.trim();
  return CARRY_OVER_PATTERNS.some((re) => re.test(clean));
}

/**
 * Analiza todas las hojas de un workbook (.xlsx) y detecta automáticamente:
 * - Hojas mensuales de movimientos (ARS + USD)
 * - Hojas de Fijos Mensuales (Cosa | Ene..Dic)
 * - Hojas de Deudas Tarjeta (Producto / Mes | mes año...)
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

  // 1. Primero detectamos hojas mensuales y las ordenamos cronológicamente
  const rawMonthly: { sheet: RawSheetData; year: number; month: number }[] = [];

  for (const sheet of sheets) {
    const lowerName = sheet.name.toLowerCase();
    const headerRow0 = sheet.rows[0] ?? [];

    // Caso A: Hoja de Fijos Mensuales (ej: "Fijos Mensuales 2026")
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

    // Caso B: Hoja de Movimientos Mensuales (ej: "Noviembre 2026")
    const monthYear = parseMonthYearHeader(sheet.name);
    const hasTxHeader =
      normalizeText(headerRow0[0]).toLowerCase() === 'dia' &&
      normalizeText(headerRow0[1]).toLowerCase() === 'nombre';
    if (monthYear && hasTxHeader) {
      rawMonthly.push({ sheet, year: monthYear.year, month: monthYear.month });
      continue;
    }

    // Caso C: Hoja de Deudas Tarjeta ("Producto / Mes")
    const parsedCards = parseCardSheet(sheet);
    if (parsedCards.purchases.length > 0) {
      cardSheets.push({
        name: sheet.name,
        currency: parsedCards.currency,
        purchaseCount: parsedCards.purchases.length,
        recommended: false, // se calcula abajo
      });
      cardPurchases.push(...parsedCards.purchases);
    }
  }

  // Ordenar hojas mensuales de más antigua a más nueva para detectar el primer mes
  rawMonthly.sort((a, b) => a.year - b.year || a.month - b.month);
  rawMonthly.forEach(({ sheet, year, month }, idx) => {
    const isEarliestMonth = idx === 0;
    const txs = parseMonthlySheet(sheet, year, month, isEarliestMonth);
    monthlySheets.push({ name: sheet.name, year, month, txCount: txs.length });
    for (const tx of txs) {
      if (tx.categoryName) categoriesSet.add(tx.categoryName);
      if (tx.originName) originsSet.add(tx.originName);
    }
    transactions.push(...txs);
  });

  // Recomendar la hoja más completa por moneda en Deudas Tarjeta (evita duplicar sub-tablas)
  for (const curr of ['ARS', 'USD'] as CurrencyCode[]) {
    const candidates = cardSheets.filter((s) => s.currency === curr);
    if (candidates.length > 0) {
      const best = candidates.reduce((a, b) => (b.purchaseCount > a.purchaseCount ? b : a));
      best.recommended = true;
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
  };
}

function parseMonthlySheet(
  sheet: RawSheetData,
  year: number,
  month: number,
  isEarliestMonth: boolean,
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
  for (let r = 1; r < sheet.rows.length; r++) {
    const row = sheet.rows[r];
    if (!row) continue;

    for (const block of blocks) {
      const c = block.startCol;
      const dateIso = parseCellDateIso(row[c], year, month);
      const description = normalizeText(row[c + 1]);
      const categoryName = normalizeText(row[c + 2]);
      const debe = parseAmountNumber(row[c + 3]); // Entrada
      const haber = parseAmountNumber(row[c + 4]); // Salida
      const originName = normalizeText(row[c + 5]);

      if (!dateIso || !description) continue;
      if (debe <= 0 && haber <= 0) continue;

      const type: 'in' | 'out' = debe > 0 ? 'in' : 'out';
      const amount = debe > 0 ? debe : haber;
      const carryOver = !isEarliestMonth && isCarryOverDescription(description);

      out.push({
        sheetName: sheet.name,
        date: dateIso,
        type,
        description,
        categoryName,
        originName: originName || (block.currency === 'USD' ? 'BBVA' : 'MercadoPago'),
        currency: block.currency,
        amountMinorUnits: toMinorUnits(amount),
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
    if (isIgnoredRowLabel(name)) continue;

    const monthlyAmounts: { month: number; amountMinorUnits: number }[] = [];
    for (const mc of monthCols) {
      const amount = parseAmountNumber(row[mc.col]);
      if (amount > 0) {
        monthlyAmounts.push({ month: mc.month, amountMinorUnits: toMinorUnits(amount) });
      }
    }

    if (monthlyAmounts.length === 0) continue;
    const lowerName = name.toLowerCase();
    const isLikelyUsd = lowerName.includes('claude') || lowerName.includes('chatgpt') || lowerName.includes('usd');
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

  // Buscar fila cabecera que contenga "Producto / Mes" o varias columnas mes/año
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

    const installments: { year: number; month: number; amountMinorUnits: number }[] = [];
    for (const mc of monthCols) {
      const amount = parseAmountNumber(row[mc.col]);
      if (amount > 0) {
        installments.push({
          year: mc.year,
          month: mc.month,
          amountMinorUnits: toMinorUnits(amount),
        });
      }
    }

    if (installments.length === 0) continue;
    const total = installments.reduce((sum, i) => sum + i.amountMinorUnits, 0);
    purchases.push({
      sheetName: sheet.name,
      description,
      currency,
      firstStatementYear: installments[0].year,
      firstStatementMonth: installments[0].month,
      totalAmountMinorUnits: total,
      installments,
    });
  }

  return { currency, purchases };
}
