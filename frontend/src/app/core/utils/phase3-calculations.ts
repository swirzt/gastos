import {
  type CardInstallment,
  type CardPurchase,
  type Category,
  type CurrencyCode,
  type ExpenseGroup,
  type Origin,
  type ReimbursementLink,
  type Transaction,
} from '../models/finance.models';
import { addMonths } from './phase2-calculations';

export type StatsMode = 'gross' | 'net';

export interface GroupCategoryShare {
  categoryId: string | null;
  categoryName: string;
  color: string;
  paidMinorUnits: number;
  weight: number; // 0..1
  proratedReimbursedMinorUnits: number;
  netMinorUnits: number;
}

export interface ExpenseGroupSummary {
  group: ExpenseGroup;
  transactions: Transaction[];
  purchases: CardPurchase[];
  links: ReimbursementLink[];
  totalPaidArs: number;
  totalPaidUsd: number;
  totalReimbursedArs: number;
  totalReimbursedUsd: number;
  netCostArs: number;
  netCostUsd: number;
  pendingToCollectArs: number;
  categorySharesArs: GroupCategoryShare[];
}

export interface OwedToMeItem {
  kind: 'transaction' | 'installment' | 'group';
  id: string;
  title: string;
  subtitle: string;
  date: string;
  currency: CurrencyCode;
  paidMinorUnits: number;
  reimbursedMinorUnits: number;
  pendingMinorUnits: number;
  targetTransactionId?: string;
  targetCardInstallmentId?: string;
  targetGroupId?: string;
}

export interface CategoryBreakdownRow {
  categoryId: string | null;
  categoryName: string;
  color: string;
  grossMinorUnits: number;
  reimbursedMinorUnits: number;
  netMinorUnits: number;
  /** Valor activo según el modo ('gross' o 'net'). */
  activeMinorUnits: number;
  percentage: number;
  transactionsCount: number;
}

export interface CategoryBreakdownResult {
  mode: StatsMode;
  currency: CurrencyCode;
  grossTotal: number;
  reimbursedTotal: number;
  netTotal: number;
  activeTotal: number;
  rows: CategoryBreakdownRow[];
}

export interface MonthlyEvolutionPoint {
  year: number;
  month: number;
  inMinorUnits: number;
  outGrossMinorUnits: number;
  outNetMinorUnits: number;
  outActiveMinorUnits: number;
  balanceMinorUnits: number;
  savingsRatePct: number | null;
}

export interface LiquidityPoint {
  year: number;
  month: number;
  cashArs: number;
  digitalArs: number;
  usdDigital: number;
}

/**
 * Calcula el resumen completo de un Grupo compartido, incluyendo el desglose por categoría
 * y el prorrateo automático de las devoluciones recibidas para el grupo.
 */
export function computeGroupSummary(
  group: ExpenseGroup,
  transactions: Transaction[],
  purchases: CardPurchase[],
  links: ReimbursementLink[],
  categoriesMap: Map<string, Category>,
): ExpenseGroupSummary {
  const txMap = new Map(transactions.filter((t) => !t.deletedAtUtc).map((t) => [t.id, t]));
  const groupTxs = transactions
    .filter((t) => !t.deletedAtUtc && t.groupId === group.id && t.type === 'out')
    .sort((a, b) => b.date.localeCompare(a.date));
  const groupTxIds = new Set(groupTxs.map((t) => t.id));

  const groupPurchases = purchases.filter((p) => !p.deletedAtUtc && p.groupId === group.id);

  let totalPaidArs = 0;
  let totalPaidUsd = 0;
  const paidByCatArs = new Map<string, number>();

  for (const tx of groupTxs) {
    if (tx.currency === 'USD') {
      totalPaidUsd += tx.amountMinorUnits;
    } else {
      totalPaidArs += tx.amountMinorUnits;
      const key = tx.categoryId ?? '__none';
      paidByCatArs.set(key, (paidByCatArs.get(key) ?? 0) + tx.amountMinorUnits);
    }
  }
  for (const p of groupPurchases) {
    if (p.currency === 'USD') {
      totalPaidUsd += p.totalAmountMinorUnits;
    } else {
      totalPaidArs += p.totalAmountMinorUnits;
      const key = p.categoryId ?? '__none';
      paidByCatArs.set(key, (paidByCatArs.get(key) ?? 0) + p.totalAmountMinorUnits);
    }
  }

  const groupLinks = links.filter(
    (l) =>
      !l.deletedAtUtc &&
      (l.targetGroupId === group.id ||
        (l.targetTransactionId != null && groupTxIds.has(l.targetTransactionId))),
  );

  let totalReimbursedArs = 0;
  let totalReimbursedUsd = 0;
  let groupLevelReimbursedArs = 0;
  const directReimbursedByCatArs = new Map<string, number>();

  for (const link of groupLinks) {
    const srcTx = txMap.get(link.reimbursementTransactionId);
    const currency: CurrencyCode = srcTx?.currency ?? 'ARS';
    if (currency === 'USD') {
      totalReimbursedUsd += link.allocatedAmountMinorUnits;
    } else {
      totalReimbursedArs += link.allocatedAmountMinorUnits;
      if (link.targetTransactionId && groupTxIds.has(link.targetTransactionId)) {
        const targetTx = txMap.get(link.targetTransactionId);
        const key = targetTx?.categoryId ?? '__none';
        directReimbursedByCatArs.set(
          key,
          (directReimbursedByCatArs.get(key) ?? 0) + link.allocatedAmountMinorUnits,
        );
      } else {
        groupLevelReimbursedArs += link.allocatedAmountMinorUnits;
      }
    }
  }

  const categorySharesArs: GroupCategoryShare[] = [...paidByCatArs.entries()]
    .map(([key, paid]) => {
      const catId = key === '__none' ? null : key;
      const cat = catId ? categoriesMap.get(catId) : undefined;
      const weight = totalPaidArs > 0 ? paid / totalPaidArs : 0;
      const directReimb = directReimbursedByCatArs.get(key) ?? 0;
      const proratedReimb = Math.round(groupLevelReimbursedArs * weight) + directReimb;
      return {
        categoryId: catId,
        categoryName: cat?.name ?? 'Sin categoría',
        color: cat?.color ?? '#4E6E75',
        paidMinorUnits: paid,
        weight,
        proratedReimbursedMinorUnits: proratedReimb,
        netMinorUnits: Math.max(0, paid - proratedReimb),
      };
    })
    .sort((a, b) => b.paidMinorUnits - a.paidMinorUnits);

  const pendingToCollectArs =
    group.status === 'open' &&
    group.expectedReimbursementMinorUnits != null &&
    group.expectedReimbursementMinorUnits > 0
      ? Math.max(0, group.expectedReimbursementMinorUnits - totalReimbursedArs)
      : 0;

  return {
    group,
    transactions: groupTxs,
    purchases: groupPurchases,
    links: groupLinks,
    totalPaidArs,
    totalPaidUsd,
    totalReimbursedArs,
    totalReimbursedUsd,
    netCostArs: totalPaidArs - totalReimbursedArs,
    netCostUsd: totalPaidUsd - totalReimbursedUsd,
    pendingToCollectArs,
    categorySharesArs,
  };
}

export interface PartitionedExpenseGroupSummaries {
  open: ExpenseGroupSummary[];
  settled: ExpenseGroupSummary[];
}

/**
 * Separa los resúmenes de grupos compartidos en abiertos y saldados,
 * ordenando cada lista de más reciente a más antigua.
 */
export function partitionExpenseGroupSummaries(
  summaries: ExpenseGroupSummary[],
): PartitionedExpenseGroupSummaries {
  const open: ExpenseGroupSummary[] = [];
  const settled: ExpenseGroupSummary[] = [];

  for (const summary of summaries) {
    if (summary.group.status === 'settled') {
      settled.push(summary);
    } else {
      open.push(summary);
    }
  }

  open.sort(
    (a, b) =>
      b.group.date.localeCompare(a.group.date) ||
      b.group.createdAtUtc.localeCompare(a.group.createdAtUtc),
  );
  settled.sort(
    (a, b) =>
      b.group.date.localeCompare(a.group.date) ||
      b.group.updatedAtUtc.localeCompare(a.group.updatedAtUtc),
  );

  return { open, settled };
}

/**
 * Construye la lista unificada "Me deben": gastos esperando devolución, cuotas reembolsables
 * y grupos abiertos con reembolso esperado pendiente.
 */
export function computeOwedToMeItems(
  transactions: Transaction[],
  purchases: CardPurchase[],
  installments: CardInstallment[],
  groups: ExpenseGroup[],
  links: ReimbursementLink[],
  categoriesMap: Map<string, Category>,
): { items: OwedToMeItem[]; totalPendingArs: number; totalPendingUsd: number } {
  const activeLinks = links.filter((l) => !l.deletedAtUtc);
  const reimbByTx = new Map<string, number>();
  const reimbByInst = new Map<string, number>();
  const reimbByGroup = new Map<string, number>();

  for (const l of activeLinks) {
    if (l.targetTransactionId) {
      reimbByTx.set(
        l.targetTransactionId,
        (reimbByTx.get(l.targetTransactionId) ?? 0) + l.allocatedAmountMinorUnits,
      );
    }
    if (l.targetCardInstallmentId) {
      reimbByInst.set(
        l.targetCardInstallmentId,
        (reimbByInst.get(l.targetCardInstallmentId) ?? 0) + l.allocatedAmountMinorUnits,
      );
    }
    if (l.targetGroupId) {
      reimbByGroup.set(
        l.targetGroupId,
        (reimbByGroup.get(l.targetGroupId) ?? 0) + l.allocatedAmountMinorUnits,
      );
    }
  }

  const items: OwedToMeItem[] = [];

  // 1. Gastos puntuales esperando devolución (no agrupados o marcados explícitamente)
  for (const tx of transactions) {
    if (tx.deletedAtUtc || tx.type !== 'out' || !tx.expectingReimbursement) continue;
    const reimbursed = reimbByTx.get(tx.id) ?? 0;
    const pending = tx.amountMinorUnits - reimbursed;
    if (pending <= 0) continue;
    const catName = tx.categoryId ? (categoriesMap.get(tx.categoryId)?.name ?? 'Gasto') : 'Gasto';
    items.push({
      kind: 'transaction',
      id: `tx:${tx.id}`,
      title: tx.description,
      subtitle: `${catName} · ${tx.date}`,
      date: tx.date,
      currency: tx.currency,
      paidMinorUnits: tx.amountMinorUnits,
      reimbursedMinorUnits: reimbursed,
      pendingMinorUnits: pending,
      targetTransactionId: tx.id,
    });
  }

  // 2. Cuotas de compras en tarjeta marcadas como reembolsables
  const purchaseMap = new Map(
    purchases.filter((p) => !p.deletedAtUtc && p.isReimbursable).map((p) => [p.id, p]),
  );
  for (const inst of installments) {
    if (inst.deletedAtUtc) continue;
    const purchase = purchaseMap.get(inst.purchaseId);
    if (!purchase) continue;
    const reimbursed = reimbByInst.get(inst.id) ?? 0;
    const pending = inst.amountMinorUnits - reimbursed;
    if (pending <= 0) continue;
    const isoMonth = `${inst.statementYear}-${String(inst.statementMonth).padStart(2, '0')}-01`;
    items.push({
      kind: 'installment',
      id: `inst:${inst.id}`,
      title: `${purchase.description} (Cuota ${inst.installmentNumber}/${purchase.installmentsCount})`,
      subtitle: `Tarjeta · Resumen ${String(inst.statementMonth).padStart(2, '0')}/${inst.statementYear}`,
      date: isoMonth,
      currency: purchase.currency,
      paidMinorUnits: inst.amountMinorUnits,
      reimbursedMinorUnits: reimbursed,
      pendingMinorUnits: pending,
      targetCardInstallmentId: inst.id,
    });
  }

  // 3. Grupos abiertos con reembolso esperado pendiente
  for (const group of groups) {
    if (group.deletedAtUtc || group.status !== 'open') continue;
    if (!group.expectedReimbursementMinorUnits || group.expectedReimbursementMinorUnits <= 0) {
      continue;
    }
    const reimbursed = reimbByGroup.get(group.id) ?? 0;
    const pending = group.expectedReimbursementMinorUnits - reimbursed;
    if (pending <= 0) continue;
    items.push({
      kind: 'group',
      id: `group:${group.id}`,
      title: group.name,
      subtitle: `Grupo compartido · ${group.date}`,
      date: group.date,
      currency: 'ARS',
      paidMinorUnits: group.expectedReimbursementMinorUnits,
      reimbursedMinorUnits: reimbursed,
      pendingMinorUnits: pending,
      targetGroupId: group.id,
    });
  }

  items.sort((a, b) => b.date.localeCompare(a.date));

  let totalPendingArs = 0;
  let totalPendingUsd = 0;
  for (const item of items) {
    if (item.currency === 'USD') totalPendingUsd += item.pendingMinorUnits;
    else totalPendingArs += item.pendingMinorUnits;
  }

  return { items, totalPendingArs, totalPendingUsd };
}

/**
 * Calcula la distribución de gastos por categoría en un mes y moneda,
 * soportando Modo Bruto y Modo Neto (descontando devoluciones a gastos puntuales
 * y prorrateando devoluciones a Grupos multi-categoría, sin importar el mes en que llegó la devolución).
 */
export function computeCategoryBreakdown(
  year: number,
  month: number,
  currency: CurrencyCode,
  mode: StatsMode,
  transactions: Transaction[],
  links: ReimbursementLink[],
  categoriesMap: Map<string, Category>,
): CategoryBreakdownResult {
  const prefix = `${year}-${String(month).padStart(2, '0')}`;
  const activeTxs = transactions.filter((t) => !t.deletedAtUtc);
  const txMap = new Map(activeTxs.map((t) => [t.id, t]));
  const activeLinks = links.filter((l) => !l.deletedAtUtc);

  const monthOuts = activeTxs.filter(
    (t) => t.type === 'out' && t.currency === currency && t.date.startsWith(prefix),
  );

  const grossByCat = new Map<string, number>();
  const countByCat = new Map<string, number>();
  const reimbursedByCat = new Map<string, number>();
  const monthOutIds = new Set<string>();
  const groupIdsInMonth = new Set<string>();

  for (const tx of monthOuts) {
    monthOutIds.add(tx.id);
    if (tx.groupId) groupIdsInMonth.add(tx.groupId);
    const key = tx.categoryId ?? '__none';
    grossByCat.set(key, (grossByCat.get(key) ?? 0) + tx.amountMinorUnits);
    countByCat.set(key, (countByCat.get(key) ?? 0) + 1);
  }

  // 1. Devoluciones linkeadas a gastos puntuales de este mes (aunque la devolución haya llegado en otro mes)
  for (const link of activeLinks) {
    if (!link.targetTransactionId || !monthOutIds.has(link.targetTransactionId)) continue;
    const targetTx = txMap.get(link.targetTransactionId);
    if (!targetTx) continue;
    const key = targetTx.categoryId ?? '__none';
    reimbursedByCat.set(key, (reimbursedByCat.get(key) ?? 0) + link.allocatedAmountMinorUnits);
  }

  // 2. Devoluciones linkeadas a Grupos: prorrateo exacto según el peso de cada categoría en el grupo
  for (const groupId of groupIdsInMonth) {
    const allGroupOuts = activeTxs.filter(
      (t) => t.type === 'out' && t.currency === currency && t.groupId === groupId,
    );
    const groupTotal = allGroupOuts.reduce((sum, t) => sum + t.amountMinorUnits, 0);
    if (groupTotal <= 0) continue;

    const groupLinksTotal = activeLinks
      .filter((l) => l.targetGroupId === groupId)
      .reduce((sum, l) => {
        const src = txMap.get(l.reimbursementTransactionId);
        if (src && src.currency !== currency) return sum;
        return sum + l.allocatedAmountMinorUnits;
      }, 0);

    if (groupLinksTotal <= 0) continue;

    // Por cada gasto del grupo que ocurrió en ESTE mes, prorratear su porción de la devolución del grupo
    for (const tx of allGroupOuts) {
      if (!tx.date.startsWith(prefix)) continue;
      const weight = tx.amountMinorUnits / groupTotal;
      const prorated = Math.round(groupLinksTotal * weight);
      const key = tx.categoryId ?? '__none';
      reimbursedByCat.set(key, (reimbursedByCat.get(key) ?? 0) + prorated);
    }
  }

  let grossTotal = 0;
  let reimbursedTotal = 0;
  let netTotal = 0;

  const rawRows = [...grossByCat.entries()].map(([key, gross]) => {
    const rawReimb = reimbursedByCat.get(key) ?? 0;
    const cappedReimb = Math.min(gross, rawReimb);
    const net = Math.max(0, gross - cappedReimb);
    grossTotal += gross;
    reimbursedTotal += cappedReimb;
    netTotal += net;

    const catId = key === '__none' ? null : key;
    const cat = catId ? categoriesMap.get(catId) : undefined;
    const active = mode === 'net' ? net : gross;

    return {
      categoryId: catId,
      categoryName: cat?.name ?? 'Sin categoría',
      color: cat?.color ?? '#4E6E75',
      grossMinorUnits: gross,
      reimbursedMinorUnits: cappedReimb,
      netMinorUnits: net,
      activeMinorUnits: active,
      percentage: 0,
      transactionsCount: countByCat.get(key) ?? 0,
    };
  });

  const activeTotal = mode === 'net' ? netTotal : grossTotal;
  const rows = rawRows
    .map((r) => ({
      ...r,
      percentage: activeTotal > 0 ? (r.activeMinorUnits / activeTotal) * 100 : 0,
    }))
    .sort((a, b) => b.activeMinorUnits - a.activeMinorUnits || b.grossMinorUnits - a.grossMinorUnits);

  return {
    mode,
    currency,
    grossTotal,
    reimbursedTotal,
    netTotal,
    activeTotal,
    rows,
  };
}

/**
 * Serie mensual de Ingresos, Egresos (Bruto o Neto), Balance y Tasa de Ahorro.
 */
export function computeMonthlyEvolution(
  endYear: number,
  endMonth: number,
  monthsCount: number,
  currency: CurrencyCode,
  mode: StatsMode,
  transactions: Transaction[],
  links: ReimbursementLink[],
  categoriesMap: Map<string, Category>,
): MonthlyEvolutionPoint[] {
  const activeTxs = transactions.filter((t) => !t.deletedAtUtc);
  const points: MonthlyEvolutionPoint[] = [];

  for (let i = monthsCount - 1; i >= 0; i--) {
    const { year, month } = addMonths(endYear, endMonth, -i);
    const prefix = `${year}-${String(month).padStart(2, '0')}`;

    const breakdown = computeCategoryBreakdown(
      year,
      month,
      currency,
      mode,
      activeTxs,
      links,
      categoriesMap,
    );

    // En modo neto, también excluimos de "Ingresos" las entradas que están linkeadas como devoluciones
    // para que Ingresos refleje ingresos genuinos (salario/FCI/etc.) y Egresos refleje consumo neto.
    const linkedReimbIds =
      mode === 'net'
        ? new Set(links.filter((l) => !l.deletedAtUtc).map((l) => l.reimbursementTransactionId))
        : null;

    let inMinorUnits = 0;
    for (const tx of activeTxs) {
      if (tx.type !== 'in' || tx.currency !== currency || !tx.date.startsWith(prefix)) continue;
      if (linkedReimbIds && linkedReimbIds.has(tx.id)) continue;
      inMinorUnits += tx.amountMinorUnits;
    }

    const outActive = breakdown.activeTotal;
    const balance = inMinorUnits - outActive;
    const savingsRatePct = inMinorUnits > 0 ? (balance / inMinorUnits) * 100 : null;

    points.push({
      year,
      month,
      inMinorUnits,
      outGrossMinorUnits: breakdown.grossTotal,
      outNetMinorUnits: breakdown.netTotal,
      outActiveMinorUnits: outActive,
      balanceMinorUnits: balance,
      savingsRatePct,
    });
  }

  return points;
}

/**
 * Evolución histórica de liquidez (Efectivo, Digital Pesos y USD) al cierre de cada mes.
 */
export function computeLiquiditySeries(
  endYear: number,
  endMonth: number,
  monthsCount: number,
  transactions: Transaction[],
  originsMap: Map<string, Origin>,
): LiquidityPoint[] {
  const activeTxs = transactions
    .filter((t) => !t.deletedAtUtc)
    .sort((a, b) => a.date.localeCompare(b.date));

  const points: LiquidityPoint[] = [];

  for (let i = monthsCount - 1; i >= 0; i--) {
    const { year, month } = addMonths(endYear, endMonth, -i);
    const cutoff = `${year}-${String(month).padStart(2, '0')}-31`;

    let cashArs = 0;
    let digitalArs = 0;
    let usdDigital = 0;

    const applyDelta = (originId: string | null, currency: CurrencyCode, delta: number) => {
      if (currency === 'USD') {
        usdDigital += delta;
        return;
      }
      const origin = originId ? originsMap.get(originId) : undefined;
      if (origin?.kind === 'cash') cashArs += delta;
      else digitalArs += delta;
    };

    for (const tx of activeTxs) {
      if (tx.date > cutoff) break;
      if (tx.type === 'in') {
        applyDelta(tx.originId, tx.currency, tx.amountMinorUnits);
      } else if (tx.type === 'out') {
        applyDelta(tx.originId, tx.currency, -tx.amountMinorUnits);
      } else if (tx.type === 'transfer') {
        applyDelta(tx.originId, tx.currency, -tx.amountMinorUnits);
        applyDelta(tx.destinationOriginId ?? tx.originId, tx.currency, tx.amountMinorUnits);
      } else if (tx.type === 'exchange') {
        applyDelta(tx.originId, tx.currency, -tx.amountMinorUnits);
        const destCurr = tx.destinationCurrency ?? (tx.currency === 'ARS' ? 'USD' : 'ARS');
        applyDelta(
          tx.destinationOriginId ?? tx.originId,
          destCurr,
          tx.destinationAmountMinorUnits ?? 0,
        );
      }
    }

    points.push({ year, month, cashArs, digitalArs, usdDigital });
  }

  return points;
}
