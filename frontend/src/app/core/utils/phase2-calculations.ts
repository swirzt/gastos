import {
  type CardInstallment,
  type CardPurchase,
  type CardStatementAdjustment,
  type CreditCard,
  type FixedEntry,
  type FixedExpense,
  formatShortMonthYear,
  getCardArsTaxRatePct,
  getCardDatesForMonth,
} from '../models/finance.models';

export interface YearMonth {
  year: number;
  month: number; // 1..12
}

export interface CalendarDate {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  iso: string; // YYYY-MM-DD
  shortLabel: string; // DD/MM
}

export interface StatementBillingWindow {
  /** Último cierre anterior (exclusivo). */
  startExclusive: CalendarDate;
  /** Primer día incluido en el resumen (startExclusive + 1 día). */
  startInclusive: CalendarDate;
  /** Fecha de cierre de este resumen (inclusivo). */
  endInclusive: CalendarDate;
}

export interface StatementInstallmentLine {
  installment: CardInstallment;
  purchase: CardPurchase;
}

export interface StatementFixedLine {
  fixed: FixedExpense;
  entry: FixedEntry | null;
  effectiveAmountMinorUnits: number;
  isEstimated: boolean;
  status: 'paid' | 'pending';
  /** Cantidad de cobros que caen en la ventana de cierre de este resumen (1 normal, 2 si cayó doble). */
  chargeCount: number;
  /** Fechas de cobro (DD/MM) que impactan en este resumen cuando el fijo tiene día de cobro configurado. */
  chargeDateLabels: string[];
}

export interface SkippedStatementFixedLine {
  fixed: FixedExpense;
  chargeDay: number | null;
  nextStatement: YearMonth;
  reason: 'closing_window' | 'deferred';
  entry: FixedEntry | null;
}

export interface CardStatementSummary {
  card: CreditCard;
  year: number;
  month: number;
  billingWindow: StatementBillingWindow;
  installments: StatementInstallmentLine[];
  fixedItems: StatementFixedLine[];
  /** Fijos con débito en esta tarjeta que quedaron fuera de este resumen (por cierre o diferidos manualmente). */
  skippedFixedItems: SkippedStatementFixedLine[];
  /** Ajustes registrados explícitamente en este resumen (sellos, percepción USD, reintegros, gastos menores). */
  adjustments: CardStatementAdjustment[];
  /** Consumos ARS pendientes (cuotas + fijos TC, antes de impuestos y ajustes). */
  pendingConsumptionsArs: number;
  /** Suma con signo de ajustes pendientes en ARS. */
  pendingAdjustmentsArs: number;
  /** Impuesto ARS estimado automáticamente (ej. 1%) cuando todavía no se registró un impuesto real. */
  estimatedArsTaxMinorUnits: number;
  /** Alícuota configurada en la tarjeta (%). */
  arsTaxRatePct: number;
  hasExplicitTaxAdjustment: boolean;
  pendingArs: number;
  pendingUsd: number;
  paidArs: number;
  paidUsd: number;
  totalArs: number;
  totalUsd: number;
  dollarRateUsed: number;
  pendingPesifiedArs: number;
  totalPesifiedArs: number;
  hasItems: boolean;
  isFullyPaid: boolean;
  pendingCount: number;
}

export interface MonthlyProjectionRow {
  year: number;
  month: number;
  key: string;
  dollarRateUsed: number;
  isOverrideRate: boolean;
  totalArs: number;
  totalUsd: number;
  totalPesifiedArs: number;
  pendingArs: number;
  pendingUsd: number;
  pendingPesifiedArs: number;
  isFullyPaid: boolean;
  hasItems: boolean;
  byCard: {
    cardId: string;
    cardName: string;
    color: string;
    totalArs: number;
    totalUsd: number;
    totalPesifiedArs: number;
    pendingPesifiedArs: number;
    isFullyPaid: boolean;
  }[];
}

export function yearMonthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function addMonths(year: number, month: number, offset: number): YearMonth {
  const zeroBased = year * 12 + (month - 1) + offset;
  const nextYear = Math.floor(zeroBased / 12);
  const nextMonth = ((zeroBased % 12) + 12) % 12 + 1;
  return { year: nextYear, month: nextMonth };
}

export function compareYearMonth(a: YearMonth, b: YearMonth): number {
  if (a.year !== b.year) return a.year - b.year;
  return a.month - b.month;
}

/**
 * Determina si un gasto fijo aplica para un período `(year, month)` según su vigencia opcional
 * `startYear/startMonth` ("desde", inclusivo) y `endYear/endMonth` ("hasta", inclusivo).
 * - Para gastos mensuales (`month` 1..12): compara `(year, month)` contra `(startYear, startMonth ?? 1)`
 *   y `(endYear, endMonth ?? 12)`.
 * - Para gastos anuales (`frequency === 'annual'` o `month === 0`): compara `year` contra `startYear` y `endYear`.
 */
export function isFixedExpenseInPeriod(
  fixed: Pick<FixedExpense, 'frequency' | 'startYear' | 'startMonth' | 'endYear' | 'endMonth'>,
  year: number,
  month: number,
): boolean {
  if (fixed.frequency === 'annual' || month === 0) {
    if (fixed.startYear != null && year < fixed.startYear) return false;
    if (fixed.endYear != null && year > fixed.endYear) return false;
    return true;
  }

  const target: YearMonth = { year, month };
  if (fixed.startYear != null) {
    const start: YearMonth = {
      year: fixed.startYear,
      month:
        fixed.startMonth != null && fixed.startMonth >= 1 && fixed.startMonth <= 12
          ? fixed.startMonth
          : 1,
    };
    if (compareYearMonth(target, start) < 0) return false;
  }
  if (fixed.endYear != null) {
    const end: YearMonth = {
      year: fixed.endYear,
      month:
        fixed.endMonth != null && fixed.endMonth >= 1 && fixed.endMonth <= 12
          ? fixed.endMonth
          : 12,
    };
    if (compareYearMonth(target, end) > 0) return false;
  }
  return true;
}

/**
 * Determina si un gasto fijo se superpone con al menos un mes de un año calendario.
 */
export function isFixedExpenseInYear(
  fixed: Pick<FixedExpense, 'frequency' | 'startYear' | 'startMonth' | 'endYear' | 'endMonth'>,
  year: number,
): boolean {
  if (fixed.startYear != null && year < fixed.startYear) return false;
  if (fixed.endYear != null && year > fixed.endYear) return false;
  return true;
}

/**
 * Formatea una etiqueta corta de vigencia para mostrar en listas/subtítulos
 * (ej. "Desde Ene 27", "Ene 27 – Jun 27", "Hasta Dic 27", "Desde 2027").
 */
export function formatFixedValidityLabel(
  fixed: Pick<FixedExpense, 'frequency' | 'startYear' | 'startMonth' | 'endYear' | 'endMonth'>,
): string | null {
  const hasStart = fixed.startYear != null;
  const hasEnd = fixed.endYear != null;
  if (!hasStart && !hasEnd) return null;

  if (fixed.frequency === 'annual') {
    if (hasStart && hasEnd) {
      return fixed.startYear === fixed.endYear
        ? `Solo ${fixed.startYear}`
        : `${fixed.startYear} – ${fixed.endYear}`;
    }
    if (hasStart) return `Desde ${fixed.startYear}`;
    return `Hasta ${fixed.endYear}`;
  }

  const startLabel = hasStart
    ? formatShortMonthYear(fixed.startYear!, fixed.startMonth ?? 1)
    : null;
  const endLabel = hasEnd ? formatShortMonthYear(fixed.endYear!, fixed.endMonth ?? 12) : null;

  if (startLabel && endLabel) {
    return startLabel === endLabel ? `Solo ${startLabel}` : `${startLabel} – ${endLabel}`;
  }
  if (startLabel) return `Desde ${startLabel}`;
  return `Hasta ${endLabel}`;
}

export function getDaysInMonth(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

export function clampDay(year: number, month1To12: number, day: number): number {
  const safe = Math.max(1, Math.floor(day));
  return Math.min(safe, getDaysInMonth(year, month1To12));
}

function makeCalendarDate(year: number, month: number, day: number): CalendarDate {
  const clamped = clampDay(year, month, day);
  const mm = String(month).padStart(2, '0');
  const dd = String(clamped).padStart(2, '0');
  return {
    year,
    month,
    day: clamped,
    iso: `${year}-${mm}-${dd}`,
    shortLabel: `${dd}/${mm}`,
  };
}

function addDaysToCalendarDate(date: CalendarDate, deltaDays: number): CalendarDate {
  const utc = new Date(Date.UTC(date.year, date.month - 1, date.day + deltaDays));
  return makeCalendarDate(utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate());
}

/**
 * Calcula la fecha real de cierre de un resumen `(statementYear, statementMonth)`.
 * - Si `closingDay > dueDay` (ej. cierre día 28, vence día 7): el resumen de ese mes cerró en el mes calendario anterior.
 * - Si `closingDay <= dueDay` (ej. cierre día 5, vence día 10): cerró en el mismo mes calendario del resumen.
 */
export function getStatementClosingDate(
  card: CreditCard,
  statementYear: number,
  statementMonth: number,
): CalendarDate {
  const { closingDay, dueDay } = getCardDatesForMonth(card, statementYear, statementMonth);
  if (closingDay > dueDay) {
    const prev = addMonths(statementYear, statementMonth, -1);
    return makeCalendarDate(prev.year, prev.month, closingDay);
  }
  return makeCalendarDate(statementYear, statementMonth, closingDay);
}

/**
 * Devuelve la ventana de consumos `(prevClosingDate, currClosingDate]` que entran en un resumen.
 */
export function getStatementBillingWindow(
  card: CreditCard,
  statementYear: number,
  statementMonth: number,
): StatementBillingWindow {
  const endInclusive = getStatementClosingDate(card, statementYear, statementMonth);
  const prevYm = addMonths(statementYear, statementMonth, -1);
  const startExclusive = getStatementClosingDate(card, prevYm.year, prevYm.month);
  const startInclusive = addDaysToCalendarDate(startExclusive, 1);
  return { startExclusive, startInclusive, endInclusive };
}

/**
 * Determina qué fechas de cobro mensual (día `chargeDay`) caen dentro de la ventana de cierre
 * del resumen `(statementYear, statementMonth)`.
 * Puede devolver 0 (si la tarjeta cerró antes del cobro), 1 (habitual) o 2+ (si un cobro previo
 * se desplazó y cayó junto con el siguiente en el mismo resumen).
 */
export function getFixedChargeDatesInStatement(
  card: CreditCard,
  statementYear: number,
  statementMonth: number,
  chargeDay: number,
): CalendarDate[] {
  if (!Number.isFinite(chargeDay) || chargeDay < 1 || chargeDay > 31) return [];
  const { startExclusive, endInclusive } = getStatementBillingWindow(
    card,
    statementYear,
    statementMonth,
  );
  if (startExclusive.iso >= endInclusive.iso) return [];

  const hits: CalendarDate[] = [];
  let cursor: YearMonth = { year: startExclusive.year, month: startExclusive.month };
  const endYm: YearMonth = { year: endInclusive.year, month: endInclusive.month };

  for (let guard = 0; guard < 6 && compareYearMonth(cursor, endYm) <= 0; guard++) {
    const candidate = makeCalendarDate(cursor.year, cursor.month, chargeDay);
    if (candidate.iso > startExclusive.iso && candidate.iso <= endInclusive.iso) {
      hits.push(candidate);
    }
    cursor = addMonths(cursor.year, cursor.month, 1);
  }

  return hits;
}

/**
 * Dado un cobro mensual realizado el día `chargeDay` de `(chargeYear, chargeMonth)`,
 * devuelve en qué resumen `(year, month)` de la tarjeta impacta según sus fechas de cierre.
 */
export function getStatementForChargeDate(
  card: CreditCard,
  chargeYear: number,
  chargeMonth: number,
  chargeDay: number,
): YearMonth {
  const target = makeCalendarDate(chargeYear, chargeMonth, chargeDay);
  for (let offset = -1; offset <= 3; offset++) {
    const stmtYm = addMonths(chargeYear, chargeMonth, offset);
    const hits = getFixedChargeDatesInStatement(card, stmtYm.year, stmtYm.month, chargeDay);
    if (hits.some((h) => h.iso === target.iso)) {
      return stmtYm;
    }
  }
  return { year: chargeYear, month: chargeMonth };
}

/**
 * Sugiere el primer mes de resumen de una compra según el día de cierre de la tarjeta.
 * Si el día de compra supera el cierre, cae en el resumen del mes siguiente.
 */
export function suggestFirstStatementMonth(purchaseDateIso: string, closingDay: number): YearMonth {
  const [yStr, mStr, dStr] = purchaseDateIso.split('-');
  const year = Number(yStr) || new Date().getFullYear();
  const month = Number(mStr) || new Date().getMonth() + 1;
  const day = Number(dStr) || 1;
  if (day > closingDay) {
    return addMonths(year, month, 1);
  }
  return { year, month };
}

/**
 * Divide un total en centavos en `count` cuotas exactas cuya suma es idéntica al total.
 * Cualquier centavo de resto se asigna a las primeras cuotas (comportamiento estándar bancario).
 */
export function buildInstallmentAmounts(totalMinorUnits: number, count: number): number[] {
  const safeCount = Math.max(1, Math.floor(count));
  const safeTotal = Math.max(0, Math.round(totalMinorUnits));
  const base = Math.floor(safeTotal / safeCount);
  const remainder = safeTotal - base * safeCount;
  const amounts: number[] = [];
  for (let i = 0; i < safeCount; i++) {
    amounts.push(base + (i < remainder ? 1 : 0));
  }
  return amounts;
}

export function pesifyUsdMinorUnits(usdMinorUnits: number, sellRate: number): number {
  if (!usdMinorUnits || !sellRate || sellRate <= 0) return 0;
  return Math.round(usdMinorUnits * sellRate);
}

/**
 * Devuelve los meses inmediatamente anteriores en los que un gasto fijo fue diferido manualmente
 * (`status === 'deferred'`) porque no entró en el cierre de la tarjeta y se arrastra a este mes.
 */
export function getDeferredFixedCarryoverMonths(
  fixedExpenseId: string,
  year: number,
  month: number,
  entries: FixedEntry[],
): YearMonth[] {
  const deferredKeys = new Set<string>();
  for (const e of entries) {
    if (!e.deletedAtUtc && e.fixedExpenseId === fixedExpenseId && e.status === 'deferred') {
      deferredKeys.add(yearMonthKey(e.year, e.month));
    }
  }
  if (deferredKeys.size === 0) return [];

  const carried: YearMonth[] = [];
  for (let back = 1; back <= 3; back++) {
    const prev = addMonths(year, month, -back);
    if (deferredKeys.has(yearMonthKey(prev.year, prev.month))) {
      carried.push(prev);
    } else {
      break;
    }
  }
  return carried.reverse();
}

/**
 * Obtiene el último monto unitario conocido de un gasto fijo (para prellenar el mes actual o proyectar).
 * Busca la entrada más reciente (anterior o igual al mes objetivo) que tenga monto, o usa defaultAmountMinorUnits.
 * Si se pasa `card` y el fijo es de tarjeta, normaliza meses donde cayeron 2+ cobros (por cierre o diferimiento) al monto unitario.
 */
export function getSuggestedFixedAmount(
  fixed: FixedExpense,
  entries: FixedEntry[],
  beforeYear?: number,
  beforeMonth?: number,
  card?: CreditCard | null,
): number {
  const matching = entries
    .filter(
      (e) =>
        !e.deletedAtUtc &&
        e.fixedExpenseId === fixed.id &&
        e.amountMinorUnits != null &&
        e.amountMinorUnits > 0 &&
        e.status !== 'na' &&
        e.status !== 'deferred',
    )
    .filter((e) => {
      if (beforeYear == null || beforeMonth == null) return true;
      return compareYearMonth({ year: e.year, month: e.month }, { year: beforeYear, month: beforeMonth }) <= 0;
    })
    .sort((a, b) => b.year - a.year || b.month - a.month);

  if (matching.length > 0 && matching[0].amountMinorUnits != null) {
    const latest = matching[0];
    if (fixed.paymentMode === 'credit_card') {
      const hasChargeDay =
        card != null && fixed.dueDay != null && fixed.dueDay >= 1 && fixed.dueDay <= 31;
      const windowCharges = hasChargeDay
        ? getFixedChargeDatesInStatement(card!, latest.year, latest.month, fixed.dueDay!).length
        : 1;
      const deferredCarry = getDeferredFixedCarryoverMonths(
        fixed.id,
        latest.year,
        latest.month,
        entries,
      ).length;
      const totalCharges = windowCharges + deferredCarry;
      if (totalCharges > 1) {
        return Math.round(latest.amountMinorUnits! / totalCharges);
      }
    }
    return latest.amountMinorUnits!;
  }
  return fixed.defaultAmountMinorUnits ?? 0;
}

const ADJUSTMENT_KIND_ORDER: Record<CardStatementAdjustment['kind'], number> = {
  tax: 1,
  usd_tax_refundable: 2,
  minor_untracked: 3,
  credit: 4,
};

/**
 * Calcula el resumen completo de una tarjeta para un (año, mes) determinado,
 * combinando cuotas de CardInstallment + gastos fijos mensuales con débito en tarjeta +
 * ajustes del resumen (sellos, percepción USD, reintegros, gastos menores) + impuesto ARS estimado.
 */
export function computeCardStatement(
  card: CreditCard,
  year: number,
  month: number,
  purchases: CardPurchase[],
  installments: CardInstallment[],
  fixedExpenses: FixedExpense[],
  fixedEntries: FixedEntry[],
  dollarRate: number,
  includeRecurringFixed = true,
  adjustments: CardStatementAdjustment[] = [],
): CardStatementSummary {
  const purchaseMap = new Map<string, CardPurchase>();
  for (const p of purchases) {
    if (!p.deletedAtUtc && p.creditCardId === card.id) {
      purchaseMap.set(p.id, p);
    }
  }

  const installmentLines: StatementInstallmentLine[] = [];
  for (const inst of installments) {
    if (inst.deletedAtUtc) continue;
    if (inst.statementYear !== year || inst.statementMonth !== month) continue;
    const purchase = purchaseMap.get(inst.purchaseId);
    if (!purchase) continue;
    installmentLines.push({ installment: inst, purchase });
  }
  installmentLines.sort((a, b) =>
    a.purchase.description.localeCompare(b.purchase.description) ||
    a.installment.installmentNumber - b.installment.installmentNumber,
  );

  const entryByFixedId = new Map<string, FixedEntry>();
  for (const entry of fixedEntries) {
    if (!entry.deletedAtUtc && entry.year === year && entry.month === month) {
      entryByFixedId.set(entry.fixedExpenseId, entry);
    }
  }

  const billingWindow = getStatementBillingWindow(card, year, month);
  const fixedLines: StatementFixedLine[] = [];
  const skippedFixedItems: SkippedStatementFixedLine[] = [];

  if (includeRecurringFixed) {
    for (const fixed of fixedExpenses) {
      if (fixed.deletedAtUtc) continue;
      if (fixed.paymentMode !== 'credit_card' || fixed.creditCardId !== card.id) continue;
      if (fixed.frequency !== 'monthly') continue;

      const entry = entryByFixedId.get(fixed.id) ?? null;
      if (entry?.status === 'na') continue;
      if (entry?.status === 'deferred') {
        skippedFixedItems.push({
          fixed,
          chargeDay: fixed.dueDay ?? null,
          nextStatement: addMonths(year, month, 1),
          reason: 'deferred',
          entry,
        });
        continue;
      }
      // Si el fijo fue dado de baja y no tiene entrada registrada en este mes, no ensuciar el resumen.
      if (!fixed.active && !entry) continue;

      const inPeriod = isFixedExpenseInPeriod(fixed, year, month);
      const deferredCarry = getDeferredFixedCarryoverMonths(fixed.id, year, month, fixedEntries);

      // Si el fijo no está vigente en este mes y no tiene entrada explícita ni arrastre diferido, omitir.
      if (!inPeriod && !entry && deferredCarry.length === 0) continue;

      const hasChargeDay = fixed.dueDay != null && fixed.dueDay >= 1 && fixed.dueDay <= 31;
      const chargesInWindow =
        inPeriod && hasChargeDay
          ? getFixedChargeDatesInStatement(card, year, month, fixed.dueDay!)
          : [];
      const baseChargeCount = inPeriod ? (hasChargeDay ? chargesInWindow.length : 1) : 0;
      const chargeCount = baseChargeCount + deferredCarry.length;
      const chargeDateLabels = [
        ...chargesInWindow.map((c) => c.shortLabel),
        ...deferredCarry.map((d) => `dif. ${formatShortMonthYear(d.year, d.month)}`),
      ];

      if (inPeriod && hasChargeDay && chargeCount === 0 && !entry) {
        let nextStatement = addMonths(year, month, 1);
        for (let offset = 1; offset <= 3; offset++) {
          const cand = addMonths(year, month, offset);
          if (getFixedChargeDatesInStatement(card, cand.year, cand.month, fixed.dueDay!).length > 0) {
            nextStatement = cand;
            break;
          }
        }
        skippedFixedItems.push({
          fixed,
          chargeDay: fixed.dueDay!,
          nextStatement,
          reason: 'closing_window',
          entry: null,
        });
        continue;
      }

      const hasExactAmount = entry?.amountMinorUnits != null && entry.amountMinorUnits > 0;
      const unitSuggested = getSuggestedFixedAmount(fixed, fixedEntries, year, month, card);
      const effectiveAmount = hasExactAmount
        ? entry!.amountMinorUnits!
        : unitSuggested * Math.max(chargeCount, 1);

      fixedLines.push({
        fixed,
        entry,
        effectiveAmountMinorUnits: effectiveAmount,
        isEstimated: !hasExactAmount,
        status: entry?.status === 'paid' ? 'paid' : 'pending',
        chargeCount,
        chargeDateLabels,
      });
    }
    fixedLines.sort((a, b) => a.fixed.name.localeCompare(b.fixed.name));
    skippedFixedItems.sort((a, b) => a.fixed.name.localeCompare(b.fixed.name));
  }

  const statementAdjustments = adjustments
    .filter(
      (a) =>
        !a.deletedAtUtc &&
        a.creditCardId === card.id &&
        a.statementYear === year &&
        a.statementMonth === month,
    )
    .sort(
      (a, b) =>
        ADJUSTMENT_KIND_ORDER[a.kind] - ADJUSTMENT_KIND_ORDER[b.kind] ||
        a.description.localeCompare(b.description),
    );

  let pendingConsumptionsArs = 0;
  let pendingUsd = 0;
  let paidConsumptionsArs = 0;
  let paidUsd = 0;
  let pendingCount = 0;

  for (const line of installmentLines) {
    const isUsd = line.purchase.currency === 'USD';
    const amt = line.installment.amountMinorUnits;
    if (line.installment.status === 'paid') {
      if (isUsd) paidUsd += amt;
      else paidConsumptionsArs += amt;
    } else {
      pendingCount++;
      if (isUsd) pendingUsd += amt;
      else pendingConsumptionsArs += amt;
    }
  }

  for (const line of fixedLines) {
    const isUsd = line.fixed.currency === 'USD';
    const amt = line.effectiveAmountMinorUnits;
    if (line.status === 'paid') {
      if (isUsd) paidUsd += amt;
      else paidConsumptionsArs += amt;
    } else {
      pendingCount++;
      if (isUsd) pendingUsd += amt;
      else pendingConsumptionsArs += amt;
    }
  }

  let pendingAdjustmentsArs = 0;
  let paidAdjustmentsArs = 0;
  let hasExplicitTaxAdjustment = false;

  for (const adj of statementAdjustments) {
    if (adj.kind === 'tax') hasExplicitTaxAdjustment = true;
    const isUsd = adj.currency === 'USD';
    if (adj.status === 'paid') {
      if (isUsd) paidUsd += adj.amountMinorUnits;
      else paidAdjustmentsArs += adj.amountMinorUnits;
    } else {
      pendingCount++;
      if (isUsd) pendingUsd += adj.amountMinorUnits;
      else pendingAdjustmentsArs += adj.amountMinorUnits;
    }
  }

  const arsTaxRatePct = getCardArsTaxRatePct(card);
  const estimatedArsTaxMinorUnits =
    !hasExplicitTaxAdjustment && pendingConsumptionsArs > 0 && arsTaxRatePct > 0
      ? Math.round((pendingConsumptionsArs * arsTaxRatePct) / 100)
      : 0;

  const pendingArs = pendingConsumptionsArs + pendingAdjustmentsArs + estimatedArsTaxMinorUnits;
  const paidArs = paidConsumptionsArs + paidAdjustmentsArs;
  const totalArs = pendingArs + paidArs;
  const totalUsd = pendingUsd + paidUsd;
  const safeRate = dollarRate > 0 ? dollarRate : 0;
  const pendingPesifiedArs = pendingArs + pesifyUsdMinorUnits(pendingUsd, safeRate);
  const totalPesifiedArs = totalArs + pesifyUsdMinorUnits(totalUsd, safeRate);
  const hasItems =
    installmentLines.length > 0 || fixedLines.length > 0 || statementAdjustments.length > 0;
  const isFullyPaid = hasItems && pendingCount === 0;

  return {
    card,
    year,
    month,
    billingWindow,
    installments: installmentLines,
    fixedItems: fixedLines,
    skippedFixedItems,
    adjustments: statementAdjustments,
    pendingConsumptionsArs,
    pendingAdjustmentsArs,
    estimatedArsTaxMinorUnits,
    arsTaxRatePct,
    hasExplicitTaxAdjustment,
    pendingArs,
    pendingUsd,
    paidArs,
    paidUsd,
    totalArs,
    totalUsd,
    dollarRateUsed: safeRate,
    pendingPesifiedArs,
    totalPesifiedArs,
    hasItems,
    isFullyPaid,
    pendingCount,
  };
}

/**
 * Genera la tabla de proyección futura mes a mes (estilo Deudas Tarjeta.xlsx)
 * con soporte de cotización override por mes (key 'YYYY-MM'), toggle de fijos recurrentes
 * y ajustes de resumen (sellos estimados/reales, reintegros esperados, etc.).
 */
export function computeMonthlyProjection(
  cards: CreditCard[],
  startYear: number,
  startMonth: number,
  monthsCount: number,
  purchases: CardPurchase[],
  installments: CardInstallment[],
  fixedExpenses: FixedExpense[],
  fixedEntries: FixedEntry[],
  defaultDollarRate: number,
  monthRateOverrides: Record<string, number> = {},
  includeRecurringFixed = true,
  adjustments: CardStatementAdjustment[] = [],
): MonthlyProjectionRow[] {
  const rows: MonthlyProjectionRow[] = [];

  for (let i = 0; i < monthsCount; i++) {
    const { year, month } = addMonths(startYear, startMonth, i);
    const key = yearMonthKey(year, month);
    const override = monthRateOverrides[key];
    const isOverrideRate = typeof override === 'number' && override > 0;
    const rateUsed = isOverrideRate ? override : defaultDollarRate;

    let totalArs = 0;
    let totalUsd = 0;
    let pendingArs = 0;
    let pendingUsd = 0;
    let hasAnyItems = false;
    let allPaid = true;

    const byCard = cards.map((card) => {
      const stmt = computeCardStatement(
        card,
        year,
        month,
        purchases,
        installments,
        fixedExpenses,
        fixedEntries,
        rateUsed,
        includeRecurringFixed,
        adjustments,
      );
      totalArs += stmt.totalArs;
      totalUsd += stmt.totalUsd;
      pendingArs += stmt.pendingArs;
      pendingUsd += stmt.pendingUsd;
      if (stmt.hasItems) {
        hasAnyItems = true;
        if (!stmt.isFullyPaid) allPaid = false;
      }
      return {
        cardId: card.id,
        cardName: card.name,
        color: card.color,
        totalArs: stmt.totalArs,
        totalUsd: stmt.totalUsd,
        totalPesifiedArs: stmt.totalPesifiedArs,
        pendingPesifiedArs: stmt.pendingPesifiedArs,
        isFullyPaid: stmt.isFullyPaid,
      };
    });

    rows.push({
      year,
      month,
      key,
      dollarRateUsed: rateUsed,
      isOverrideRate,
      totalArs,
      totalUsd,
      totalPesifiedArs: totalArs + pesifyUsdMinorUnits(totalUsd, rateUsed),
      pendingArs,
      pendingUsd,
      pendingPesifiedArs: pendingArs + pesifyUsdMinorUnits(pendingUsd, rateUsed),
      isFullyPaid: hasAnyItems && allPaid,
      hasItems: hasAnyItems,
      byCard,
    });
  }

  return rows;
}

/**
 * Ordena los resúmenes de tarjeta de un mes mostrando primero los pendientes (no pagados),
 * luego los que no tienen consumos y por último los ya pagados.
 */
export function sortCardStatements(statements: CardStatementSummary[]): CardStatementSummary[] {
  const rank = (s: CardStatementSummary): number => {
    if (s.pendingCount > 0) return 0;
    if (!s.hasItems) return 1;
    return 2;
  };
  return [...statements].sort((a, b) => rank(a) - rank(b));
}

/**
 * Calcula la variación porcentual mensual entre dos montos (en centavos).
 * Devuelve null si el mes anterior es <= 0 o el actual es null/undefined.
 */
export function computeMonthlyVariationPercent(
  previousMinorUnits: number | null | undefined,
  currentMinorUnits: number | null | undefined,
): number | null {
  if (previousMinorUnits == null || previousMinorUnits <= 0) return null;
  if (currentMinorUnits == null || currentMinorUnits < 0) return null;
  return ((currentMinorUnits - previousMinorUnits) / previousMinorUnits) * 100;
}
