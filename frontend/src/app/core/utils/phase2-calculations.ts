import {
  type CardInstallment,
  type CardPurchase,
  type CreditCard,
  type FixedEntry,
  type FixedExpense,
} from '../models/finance.models';

export interface YearMonth {
  year: number;
  month: number; // 1..12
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
}

export interface CardStatementSummary {
  card: CreditCard;
  year: number;
  month: number;
  installments: StatementInstallmentLine[];
  fixedItems: StatementFixedLine[];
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
 * Obtiene el último monto conocido de un gasto fijo (para prellenar el mes actual o proyectar).
 * Busca la entrada más reciente (anterior o igual al mes objetivo) que tenga monto, o usa defaultAmountMinorUnits.
 */
export function getSuggestedFixedAmount(
  fixed: FixedExpense,
  entries: FixedEntry[],
  beforeYear?: number,
  beforeMonth?: number,
): number {
  const matching = entries
    .filter(
      (e) =>
        !e.deletedAtUtc &&
        e.fixedExpenseId === fixed.id &&
        e.amountMinorUnits != null &&
        e.amountMinorUnits > 0 &&
        e.status !== 'na',
    )
    .filter((e) => {
      if (beforeYear == null || beforeMonth == null) return true;
      return compareYearMonth({ year: e.year, month: e.month }, { year: beforeYear, month: beforeMonth }) <= 0;
    })
    .sort((a, b) => b.year - a.year || b.month - a.month);

  if (matching.length > 0 && matching[0].amountMinorUnits != null) {
    return matching[0].amountMinorUnits;
  }
  return fixed.defaultAmountMinorUnits ?? 0;
}

/**
 * Calcula el resumen completo de una tarjeta para un (año, mes) determinado,
 * combinando cuotas de CardInstallment + gastos fijos mensuales con débito en tarjeta.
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

  const fixedLines: StatementFixedLine[] = [];
  if (includeRecurringFixed) {
    for (const fixed of fixedExpenses) {
      if (fixed.deletedAtUtc) continue;
      if (fixed.paymentMode !== 'credit_card' || fixed.creditCardId !== card.id) continue;
      if (fixed.frequency !== 'monthly') continue;

      const entry = entryByFixedId.get(fixed.id) ?? null;
      if (entry?.status === 'na') continue;
      // Si el fijo fue dado de baja y no tiene entrada registrada en este mes, no ensuciar el resumen.
      if (!fixed.active && !entry) continue;

      const hasExactAmount = entry?.amountMinorUnits != null && entry.amountMinorUnits > 0;
      const effectiveAmount = hasExactAmount
        ? entry!.amountMinorUnits!
        : getSuggestedFixedAmount(fixed, fixedEntries, year, month);

      fixedLines.push({
        fixed,
        entry,
        effectiveAmountMinorUnits: effectiveAmount,
        isEstimated: !hasExactAmount,
        status: entry?.status === 'paid' ? 'paid' : 'pending',
      });
    }
    fixedLines.sort((a, b) => a.fixed.name.localeCompare(b.fixed.name));
  }

  let pendingArs = 0;
  let pendingUsd = 0;
  let paidArs = 0;
  let paidUsd = 0;
  let pendingCount = 0;

  for (const line of installmentLines) {
    const isUsd = line.purchase.currency === 'USD';
    const amt = line.installment.amountMinorUnits;
    if (line.installment.status === 'paid') {
      if (isUsd) paidUsd += amt;
      else paidArs += amt;
    } else {
      pendingCount++;
      if (isUsd) pendingUsd += amt;
      else pendingArs += amt;
    }
  }

  for (const line of fixedLines) {
    const isUsd = line.fixed.currency === 'USD';
    const amt = line.effectiveAmountMinorUnits;
    if (line.status === 'paid') {
      if (isUsd) paidUsd += amt;
      else paidArs += amt;
    } else {
      pendingCount++;
      if (isUsd) pendingUsd += amt;
      else pendingArs += amt;
    }
  }

  const totalArs = pendingArs + paidArs;
  const totalUsd = pendingUsd + paidUsd;
  const safeRate = dollarRate > 0 ? dollarRate : 0;
  const pendingPesifiedArs = pendingArs + pesifyUsdMinorUnits(pendingUsd, safeRate);
  const totalPesifiedArs = totalArs + pesifyUsdMinorUnits(totalUsd, safeRate);
  const hasItems = installmentLines.length > 0 || fixedLines.length > 0;
  const isFullyPaid = hasItems && pendingCount === 0;

  return {
    card,
    year,
    month,
    installments: installmentLines,
    fixedItems: fixedLines,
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
 * con soporte de cotización override por mes (key 'YYYY-MM') y toggle de fijos recurrentes.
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
