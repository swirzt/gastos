import { computed, inject, Injectable, signal } from '@angular/core';
import { liveQuery } from 'dexie';
import { db, ensureSeeded } from '../db/gastos-db';
import {
  type AppPreferences,
  type BackupPayload,
  type CardInstallment,
  type CardPurchase,
  type CardStatementAdjustment,
  type CardStatementAdjustmentKind,
  type CardStatementAdjustmentStatus,
  type Category,
  type CategoryFlow,
  type CreditCard,
  type CurrencyCode,
  type ExpenseGroup,
  type ExpenseGroupStatus,
  firstDayOfNextMonth,
  type FixedEntry,
  type FixedEntryStatus,
  type FixedExpense,
  type FixedFrequency,
  type FixedGroup,
  type FixedPaymentMode,
  formatMoney,
  formatMonthLabel,
  formatRate,
  formatShortMonthYear,
  generateId,
  LOCAL_USER_ID,
  type Origin,
  type OriginKind,
  PASTEL_SWATCHES,
  type Reconciliation,
  type ReconciliationItem,
  type ReimbursementLink,
  type SyncEntityType,
  type Transaction,
  type TransactionType,
} from '../models/finance.models';
import {
  type FixedImportPaidMode,
  type ParsedExcelCardPurchase,
  type ParsedExcelFixedRow,
  type ParsedExcelTransaction,
  resolveImportedFixedEntryStatus,
} from '../utils/excel-import';
import {
  addMonths,
  buildInstallmentAmounts,
  computeCardStatement,
  getDeferredFixedCarryoverMonths,
  getFixedChargeDatesInStatement,
  isFixedExpenseInPeriod,
  pesifyUsdMinorUnits,
} from '../utils/phase2-calculations';
import { computeOwedToMeItems } from '../utils/phase3-calculations';
import { ExchangeRateService } from './exchange-rate.service';
import { NumberFormatService } from './number-format.service';

export const LEGACY_CARD_SENTINEL = '__CREATE_LEGACY__';

export interface SaveTransactionInput {
  id?: string;
  date: string;
  type: TransactionType;
  description: string;
  categoryId: string | null;
  originId: string;
  destinationOriginId?: string | null;
  currency: CurrencyCode;
  amountMinorUnits: number;
  destinationCurrency?: CurrencyCode | null;
  destinationAmountMinorUnits?: number | null;
  groupId?: string | null;
  expectingReimbursement?: boolean;
  notes?: string | null;
}

export interface SaveCategoryInput {
  id?: string;
  name: string;
  defaultFlow: CategoryFlow;
  color: string;
  icon?: string;
}

export interface SaveOriginInput {
  id?: string;
  name: string;
  kind: OriginKind;
  supportsArs: boolean;
  supportsUsd: boolean;
  includeInReconciliation: boolean;
  color: string;
}

export interface SaveCreditCardInput {
  id?: string;
  name: string;
  color: string;
  closingDay: number;
  dueDay: number;
  arsTaxRatePct?: number | null;
  supportsArs: boolean;
  supportsUsd: boolean;
}

export interface SaveCardPurchaseInput {
  id?: string;
  creditCardId: string;
  description: string;
  categoryId: string | null;
  currency: CurrencyCode;
  totalAmountMinorUnits: number;
  installmentsCount: number;
  firstStatementYear: number;
  firstStatementMonth: number;
  isReimbursable?: boolean;
  groupId?: string | null;
  notes?: string | null;
}

export interface SaveCardStatementAdjustmentInput {
  id?: string;
  creditCardId: string;
  statementYear: number;
  statementMonth: number;
  kind: CardStatementAdjustmentKind;
  description: string;
  currency: CurrencyCode;
  /** Con signo en centavos: positivo suma al resumen, negativo resta (reintegro / crédito). */
  amountMinorUnits: number;
  status?: CardStatementAdjustmentStatus;
  notes?: string | null;
  /** Si kind === 'usd_tax_refundable', genera automáticamente el reintegro negativo esperado en el resumen del mes siguiente. */
  createNextMonthRefund?: boolean;
}

export interface PayCardStatementInput {
  creditCardId: string;
  year: number;
  month: number;
  paymentDate: string;
  arsOriginId: string;
  usdOriginId: string | null;
  /** Subtotal ARS editable (cuotas + fijos TC ARS incluidos). */
  arsAmountMinorUnits: number;
  /** Impuestos / sellos bancarios definitivos en ARS (reemplaza la estimación automática). */
  bankTaxesArsMinorUnits: number;
  /** Percepción / impuesto USD pagado en ARS que el banco reintegra al cierre siguiente. */
  usdRefundableTaxArsMinorUnits?: number;
  /** Si true (default), crea automáticamente el reintegro esperado en el mes siguiente para usdRefundableTaxArsMinorUnits. */
  createNextMonthUsdTaxRefund?: boolean;
  /** Reintegro / bonificación adicional en ARS (valor positivo; se guarda como crédito negativo). */
  extraCreditArsMinorUnits?: number;
  extraCreditDescription?: string | null;
  /** Diferencia por gastos menores sin detallar (ej. peajes) en ARS (con signo). */
  minorUntrackedArsMinorUnits?: number;
  minorUntrackedDescription?: string | null;
  /** Cuotas pendientes que NO entraron en este cierre y deben pasarse al próximo resumen. */
  excludedInstallmentIds?: string[];
  /** Fijos TC pendientes que NO entraron en este cierre y deben diferirse al próximo resumen. */
  excludedFixedExpenseIds?: string[];
  /** Cómo se pagan los consumos USD del resumen. */
  usdPaymentMode: 'usd_account' | 'pesified' | 'none';
  usdAmountMinorUnits: number;
  /** Cotización aplicada si usdPaymentMode === 'pesified'. */
  usdPesifiedRate: number;
  notes?: string | null;
}

export interface SaveFixedGroupInput {
  id?: string;
  name: string;
  color: string;
}

export interface SaveFixedExpenseInput {
  id?: string;
  name: string;
  groupId: string | null;
  frequency: FixedFrequency;
  currency: CurrencyCode;
  paymentMode: FixedPaymentMode;
  defaultCategoryId?: string | null;
  defaultOriginId?: string | null;
  creditCardId?: string | null;
  dueDay?: number | null;
  defaultAmountMinorUnits?: number | null;
  startYear?: number | null;
  startMonth?: number | null;
  endYear?: number | null;
  endMonth?: number | null;
  notes?: string | null;
  active?: boolean;
}

export interface SaveFixedEntryInput {
  fixedExpenseId: string;
  year: number;
  month: number;
  status: FixedEntryStatus;
  amountMinorUnits: number | null;
  linkedTransactionId?: string | null;
}

export interface PayDirectFixedInput {
  fixedExpenseId: string;
  year: number;
  month: number;
  amountMinorUnits: number;
  createTransaction: boolean;
  transactionDate: string;
  categoryId: string | null;
  originId: string;
  notes?: string | null;
}

export interface SaveExpenseGroupInput {
  id?: string;
  name: string;
  date: string;
  status?: ExpenseGroupStatus;
  expectedReimbursementMinorUnits?: number | null;
  notes?: string | null;
}

export interface CreateReimbursementInput {
  date: string;
  description: string;
  originId: string;
  currency: CurrencyCode;
  amountMinorUnits: number;
  personName?: string | null;
  targetTransactionId?: string | null;
  targetCardInstallmentId?: string | null;
  targetGroupId?: string | null;
  notes?: string | null;
}

export interface LinkExistingReimbursementInput {
  reimbursementTransactionId: string;
  allocatedAmountMinorUnits: number;
  personName?: string | null;
  targetTransactionId?: string | null;
  targetCardInstallmentId?: string | null;
  targetGroupId?: string | null;
}

@Injectable({ providedIn: 'root' })
export class FinanceStoreService {
  private readonly fx = inject(ExchangeRateService);
  private readonly numberFormat = inject(NumberFormatService);

  readonly ready = signal<boolean>(false);
  readonly origins = signal<Origin[]>([]);
  readonly categories = signal<Category[]>([]);
  readonly creditCards = signal<CreditCard[]>([]);
  readonly transactions = signal<Transaction[]>([]);
  readonly reconciliations = signal<Reconciliation[]>([]);
  readonly cardPurchases = signal<CardPurchase[]>([]);
  readonly cardInstallments = signal<CardInstallment[]>([]);
  readonly cardStatementAdjustments = signal<CardStatementAdjustment[]>([]);
  readonly fixedGroups = signal<FixedGroup[]>([]);
  readonly fixedExpenses = signal<FixedExpense[]>([]);
  readonly fixedEntries = signal<FixedEntry[]>([]);
  readonly expenseGroups = signal<ExpenseGroup[]>([]);
  readonly reimbursementLinks = signal<ReimbursementLink[]>([]);
  readonly preferences = signal<AppPreferences>({
    id: 'singleton',
    preferredDollarRate: 'bolsa',
    manualDollarOverride: null,
    strictWalletMode: false,
    defaultFciOriginId: null,
    updatedAtUtc: new Date().toISOString(),
  });
  readonly pendingSyncCount = signal<number>(0);

  readonly activeOrigins = computed(() =>
    this.origins()
      .filter((o) => !o.archived && !o.deletedAtUtc)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
  );

  readonly digitalOrigins = computed(() =>
    this.activeOrigins().filter((o) => o.kind !== 'cash'),
  );

  readonly reconciliationOrigins = computed(() =>
    this.activeOrigins().filter((o) => o.kind !== 'cash' && o.includeInReconciliation),
  );

  readonly activeCategories = computed(() =>
    this.categories()
      .filter((c) => !c.archived && !c.deletedAtUtc)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
  );

  readonly activeCreditCards = computed(() =>
    this.creditCards().filter((c) => !c.archived && !c.deletedAtUtc),
  );

  readonly originsMap = computed(() => new Map(this.origins().map((o) => [o.id, o])));
  readonly categoriesMap = computed(() => new Map(this.categories().map((c) => [c.id, c])));
  readonly creditCardsMap = computed(() => new Map(this.creditCards().map((c) => [c.id, c])));
  readonly fixedGroupsMap = computed(() => new Map(this.fixedGroups().map((g) => [g.id, g])));

  readonly activeCardPurchases = computed(() =>
    this.cardPurchases()
      .filter((p) => !p.deletedAtUtc)
      .sort(
        (a, b) =>
          b.firstStatementYear - a.firstStatementYear ||
          b.firstStatementMonth - a.firstStatementMonth ||
          b.createdAtUtc.localeCompare(a.createdAtUtc),
      ),
  );

  readonly activeCardInstallments = computed(() =>
    this.cardInstallments().filter((i) => !i.deletedAtUtc),
  );

  readonly activeCardStatementAdjustments = computed(() =>
    this.cardStatementAdjustments().filter((a) => !a.deletedAtUtc),
  );

  readonly activeFixedGroups = computed(() =>
    this.fixedGroups()
      .filter((g) => !g.deletedAtUtc)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
  );

  readonly activeFixedExpenses = computed(() =>
    this.fixedExpenses()
      .filter((f) => !f.deletedAtUtc)
      .sort((a, b) => (a.dueDay ?? 99) - (b.dueDay ?? 99) || a.name.localeCompare(b.name)),
  );

  readonly activeFixedEntries = computed(() =>
    this.fixedEntries().filter((e) => !e.deletedAtUtc),
  );

  readonly activeExpenseGroups = computed(() =>
    this.expenseGroups()
      .filter((g) => !g.deletedAtUtc)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAtUtc.localeCompare(a.createdAtUtc)),
  );

  readonly openExpenseGroups = computed(() =>
    this.activeExpenseGroups().filter((g) => g.status === 'open'),
  );

  readonly settledExpenseGroups = computed(() =>
    this.activeExpenseGroups().filter((g) => g.status === 'settled'),
  );

  readonly expenseGroupsMap = computed(() => new Map(this.expenseGroups().map((g) => [g.id, g])));

  readonly activeReimbursementLinks = computed(() =>
    this.reimbursementLinks()
      .filter((l) => !l.deletedAtUtc)
      .sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc)),
  );

  readonly owedToMe = computed(() =>
    computeOwedToMeItems(
      this.activeTransactions(),
      this.activeCardPurchases(),
      this.activeCardInstallments(),
      this.activeExpenseGroups(),
      this.activeReimbursementLinks(),
      this.categoriesMap(),
    ),
  );

  readonly activeTransactions = computed(() =>
    this.transactions()
      .filter((t) => !t.deletedAtUtc)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAtUtc.localeCompare(a.createdAtUtc)),
  );

  /** Saldos actuales en vivo: Efectivo ARS, Digital ARS y USD Digital (nunca físico). */
  readonly balances = computed(() => {
    const oMap = this.originsMap();
    let cashArs = 0;
    let digitalArs = 0;
    let usdDigital = 0;

    const applyDelta = (originId: string | null, currency: CurrencyCode, delta: number) => {
      if (currency === 'USD') {
        usdDigital += delta;
        return;
      }
      const origin = originId ? oMap.get(originId) : undefined;
      if (origin?.kind === 'cash') {
        cashArs += delta;
      } else {
        digitalArs += delta;
      }
    };

    for (const tx of this.activeTransactions()) {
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
        const destAmt = tx.destinationAmountMinorUnits ?? 0;
        applyDelta(tx.destinationOriginId ?? tx.originId, destCurr, destAmt);
      }
    }

    return { cashArs, digitalArs, usdDigital };
  });

  readonly cashBalanceArs = computed(() => this.balances().cashArs);
  readonly digitalBalanceArs = computed(() => this.balances().digitalArs);
  readonly usdBalance = computed(() => this.balances().usdDigital);

  readonly latestReconciliation = computed(() => {
    const list = this.reconciliations()
      .filter((r) => !r.deletedAtUtc)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAtUtc.localeCompare(a.createdAtUtc));
    return list[0] ?? null;
  });

  readonly effectiveDollarRate = computed(() => {
    const prefs = this.preferences();
    const rateEntry = this.fx.ratesMap().get(prefs.preferredDollarRate);
    if (prefs.manualDollarOverride && prefs.manualDollarOverride > 0) {
      return {
        sell: prefs.manualDollarOverride,
        label: 'Manual',
        fetchedAtUtc: prefs.updatedAtUtc,
        isManual: true,
      };
    }
    return {
      sell: rateEntry?.sell ?? 0,
      label: rateEntry?.label ?? prefs.preferredDollarRate.toUpperCase(),
      fetchedAtUtc: rateEntry?.fetchedAtUtc,
      isManual: false,
    };
  });

  /**
   * Totales pendientes de tarjetas del mes en curso (cuotas + fijos TC + impuesto ARS estimado + ajustes/reintegros).
   * Se descuenta automáticamente del Disponible Real en la pantalla de Inicio.
   */
  readonly currentMonthCardsPending = computed(() => {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const rate = this.effectiveDollarRate().sell;
    const cards = this.activeCreditCards();
    const purchases = this.activeCardPurchases();
    const installments = this.activeCardInstallments();
    const fixedExpenses = this.activeFixedExpenses();
    const fixedEntries = this.activeFixedEntries();
    const adjustments = this.activeCardStatementAdjustments();

    let pendingArs = 0;
    let pendingUsd = 0;
    let cardsWithPending = 0;

    for (const card of cards) {
      const stmt = computeCardStatement(
        card,
        year,
        month,
        purchases,
        installments,
        fixedExpenses,
        fixedEntries,
        rate,
        true,
        adjustments,
      );
      pendingArs += Math.max(0, stmt.pendingArs);
      pendingUsd += Math.max(0, stmt.pendingUsd);
      if (stmt.pendingCount > 0) cardsWithPending++;
    }

    const pendingPesifiedArs = pendingArs + pesifyUsdMinorUnits(pendingUsd, rate);
    return {
      year,
      month,
      pendingArs,
      pendingUsd,
      pendingPesifiedArs,
      cardsWithPending,
    };
  });

  /** Disponible libre en Digital Pesos descontando el saldo pendiente en ARS de tarjetas del mes actual. */
  readonly freeDigitalBalanceArs = computed(
    () => this.digitalBalanceArs() - this.currentMonthCardsPending().pendingArs,
  );

  /** Disponible libre en Digital Pesos si además los consumos USD se pesificaran en pesos. */
  readonly freeDigitalBalancePesifiedArs = computed(
    () => this.digitalBalanceArs() - this.currentMonthCardsPending().pendingPesifiedArs,
  );

  /** Disponible libre en USD descontando el saldo pendiente en USD de tarjetas del mes actual. */
  readonly freeUsdBalance = computed(
    () => this.usdBalance() - this.currentMonthCardsPending().pendingUsd,
  );

  readonly currentMonthFixedStatus = computed(() => {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const monthly = this.activeFixedExpenses().filter(
      (f) => f.frequency === 'monthly' && f.active,
    );
    const allEntries = this.activeFixedEntries();
    const entryMap = new Map(
      allEntries
        .filter((e) => e.year === year && e.month === month)
        .map((e) => [e.fixedExpenseId, e]),
    );
    const cardsMap = this.creditCardsMap();
    let total = 0;
    let paid = 0;
    let pending = 0;
    for (const f of monthly) {
      const e = entryMap.get(f.id);
      if (e?.status === 'na' || e?.status === 'deferred') continue;
      const inPeriod = isFixedExpenseInPeriod(f, year, month);
      const deferredCarry =
        f.paymentMode === 'credit_card'
          ? getDeferredFixedCarryoverMonths(f.id, year, month, allEntries)
          : [];
      if (!e && !inPeriod && deferredCarry.length === 0) continue;
      if (!e && inPeriod && f.paymentMode === 'credit_card' && f.creditCardId && f.dueDay != null) {
        const card = cardsMap.get(f.creditCardId);
        if (
          card &&
          getFixedChargeDatesInStatement(card, year, month, f.dueDay).length === 0 &&
          deferredCarry.length === 0
        ) {
          continue;
        }
      }
      total++;
      if (e?.status === 'paid') paid++;
      else pending++;
    }
    return { total, paid, pending };
  });

  readonly frequentDescriptions = computed(() => {
    const counts = new Map<string, number>();
    for (const tx of this.activeTransactions()) {
      const name = tx.description.trim();
      if (!name) continue;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 40)
      .map(([name]) => name);
  });

  async init(): Promise<void> {
    await ensureSeeded();

    liveQuery(() => db.origins.toArray()).subscribe((rows) => this.origins.set(rows));
    liveQuery(() => db.categories.toArray()).subscribe((rows) => this.categories.set(rows));
    liveQuery(() => db.creditCards.toArray()).subscribe((rows) => this.creditCards.set(rows));
    liveQuery(() => db.transactions.toArray()).subscribe((rows) => this.transactions.set(rows));
    liveQuery(() => db.reconciliations.toArray()).subscribe((rows) => this.reconciliations.set(rows));
    liveQuery(() => db.cardPurchases.toArray()).subscribe((rows) => this.cardPurchases.set(rows));
    liveQuery(() => db.cardInstallments.toArray()).subscribe((rows) =>
      this.cardInstallments.set(rows),
    );
    liveQuery(() => db.cardStatementAdjustments.toArray()).subscribe((rows) =>
      this.cardStatementAdjustments.set(rows),
    );
    liveQuery(() => db.fixedGroups.toArray()).subscribe((rows) => this.fixedGroups.set(rows));
    liveQuery(() => db.fixedExpenses.toArray()).subscribe((rows) => this.fixedExpenses.set(rows));
    liveQuery(() => db.fixedEntries.toArray()).subscribe((rows) => this.fixedEntries.set(rows));
    liveQuery(() => db.expenseGroups.toArray()).subscribe((rows) => this.expenseGroups.set(rows));
    liveQuery(() => db.reimbursementLinks.toArray()).subscribe((rows) =>
      this.reimbursementLinks.set(rows),
    );
    liveQuery(() => db.preferences.get('singleton')).subscribe((p) => {
      if (p) {
        this.preferences.set(p);
        if (p.numberFormat) {
          this.numberFormat.applyStoredPreference(p.numberFormat);
        }
      }
    });
    liveQuery(() => db.syncOutbox.count()).subscribe((c) => this.pendingSyncCount.set(c));

    await this.fx.init();
    this.ready.set(true);
  }

  getMonthlySummary(year: number, month1To12: number) {
    const prefix = `${year}-${String(month1To12).padStart(2, '0')}`;
    let inArs = 0;
    let outArs = 0;
    let inUsd = 0;
    let outUsd = 0;

    for (const tx of this.activeTransactions()) {
      if (!tx.date.startsWith(prefix)) continue;
      if (tx.type === 'in') {
        if (tx.currency === 'ARS') inArs += tx.amountMinorUnits;
        else inUsd += tx.amountMinorUnits;
      } else if (tx.type === 'out') {
        if (tx.currency === 'ARS') outArs += tx.amountMinorUnits;
        else outUsd += tx.amountMinorUnits;
      }
    }

    return {
      inArs,
      outArs,
      netArs: inArs - outArs,
      inUsd,
      outUsd,
      netUsd: inUsd - outUsd,
    };
  }

  async saveTransaction(input: SaveTransactionInput): Promise<Transaction> {
    const now = new Date().toISOString();
    const existing = input.id ? await db.transactions.get(input.id) : undefined;

    const record: Transaction = {
      id: existing?.id ?? generateId(),
      userId: LOCAL_USER_ID,
      date: input.date,
      type: input.type,
      description: input.description.trim(),
      categoryId: input.categoryId,
      originId: input.originId,
      destinationOriginId: input.destinationOriginId ?? null,
      currency: input.currency,
      amountMinorUnits: Math.abs(Math.round(input.amountMinorUnits)),
      destinationCurrency: input.destinationCurrency ?? null,
      destinationAmountMinorUnits:
        input.destinationAmountMinorUnits != null
          ? Math.abs(Math.round(input.destinationAmountMinorUnits))
          : null,
      groupId: input.groupId !== undefined ? input.groupId : (existing?.groupId ?? null),
      expectingReimbursement: input.expectingReimbursement ?? false,
      notes: input.notes?.trim() || null,
      createdAtUtc: existing?.createdAtUtc ?? now,
      updatedAtUtc: now,
      deletedAtUtc: null,
    };

    await db.transaction('rw', [db.transactions, db.syncOutbox], async () => {
      await db.transactions.put(record);
      await this.enqueueMutation('transaction', record.id, 'upsert', record);
    });

    return record;
  }

  async deleteTransaction(id: string): Promise<void> {
    const existing = await db.transactions.get(id);
    if (!existing) return;
    const now = new Date().toISOString();
    const deleted: Transaction = { ...existing, deletedAtUtc: now, updatedAtUtc: now };
    await db.transaction('rw', [db.transactions, db.syncOutbox], async () => {
      await db.transactions.put(deleted);
      await this.enqueueMutation('transaction', id, 'delete', deleted);
    });
  }

  async saveReconciliation(
    date: string,
    items: ReconciliationItem[],
    isMonthClose = false,
    fciOriginId: string | null = null,
  ): Promise<{ reconciliation: Reconciliation; fciTransaction: Transaction | null }> {
    const now = new Date().toISOString();
    const expectedDigital = this.digitalBalanceArs();
    const actualDigital = items.reduce((sum, i) => sum + i.actualAmountMinorUnits, 0);
    const drift = actualDigital - expectedDigital;

    let fciTx: Transaction | null = null;
    if (isMonthClose && drift !== 0) {
      const inversionCat = this.activeCategories().find(
        (c) => c.name.toLowerCase() === 'inversion',
      );
      const targetOriginId =
        fciOriginId ??
        this.preferences().defaultFciOriginId ??
        this.digitalOrigins()[0]?.id ??
        this.activeOrigins()[0]?.id;

      if (targetOriginId) {
        const nextMonthFirst = firstDayOfNextMonth(date);
        fciTx = {
          id: generateId(),
          userId: LOCAL_USER_ID,
          date: nextMonthFirst,
          type: drift > 0 ? 'in' : 'out',
          description: drift > 0 ? 'Ganancias FCI' : 'Ajuste Arqueo Mensual',
          categoryId: inversionCat?.id ?? null,
          originId: targetOriginId,
          destinationOriginId: null,
          currency: 'ARS',
          amountMinorUnits: Math.abs(drift),
          destinationCurrency: null,
          destinationAmountMinorUnits: null,
          groupId: null,
          expectingReimbursement: false,
          notes: `Generado automáticamente al cerrar arqueo del ${date}`,
          createdAtUtc: now,
          updatedAtUtc: now,
          deletedAtUtc: null,
        };
      }
    }

    const rec: Reconciliation = {
      id: generateId(),
      userId: LOCAL_USER_ID,
      date,
      expectedDigitalMinorUnits: expectedDigital,
      actualDigitalMinorUnits: actualDigital,
      driftMinorUnits: drift,
      isMonthClose,
      fciTransactionId: fciTx?.id ?? null,
      items,
      createdAtUtc: now,
      updatedAtUtc: now,
      deletedAtUtc: null,
    };

    await db.transaction('rw', [db.reconciliations, db.transactions, db.syncOutbox], async () => {
      if (fciTx) {
        await db.transactions.put(fciTx);
        await this.enqueueMutation('transaction', fciTx.id, 'upsert', fciTx);
      }
      await db.reconciliations.put(rec);
      await this.enqueueMutation('reconciliation', rec.id, 'upsert', rec);
    });

    return { reconciliation: rec, fciTransaction: fciTx };
  }

  async saveCategory(input: SaveCategoryInput): Promise<Category> {
    const now = new Date().toISOString();
    const existing = input.id ? await db.categories.get(input.id) : undefined;
    const maxSort = this.categories().reduce((m, c) => Math.max(m, c.sortOrder), 0);

    const record: Category = {
      id: existing?.id ?? generateId(),
      userId: LOCAL_USER_ID,
      name: input.name.trim(),
      defaultFlow: input.defaultFlow,
      color: input.color,
      icon: input.icon ?? existing?.icon ?? 'tag',
      sortOrder: existing?.sortOrder ?? maxSort + 1,
      archived: existing?.archived ?? false,
      createdAtUtc: existing?.createdAtUtc ?? now,
      updatedAtUtc: now,
      deletedAtUtc: null,
    };

    await db.transaction('rw', [db.categories, db.syncOutbox], async () => {
      await db.categories.put(record);
      await this.enqueueMutation('category', record.id, 'upsert', record);
    });

    return record;
  }

  async toggleArchiveCategory(id: string): Promise<void> {
    const existing = await db.categories.get(id);
    if (!existing) return;
    const updated: Category = {
      ...existing,
      archived: !existing.archived,
      updatedAtUtc: new Date().toISOString(),
    };
    await db.transaction('rw', [db.categories, db.syncOutbox], async () => {
      await db.categories.put(updated);
      await this.enqueueMutation('category', id, 'upsert', updated);
    });
  }

  async saveOrigin(input: SaveOriginInput): Promise<Origin> {
    const now = new Date().toISOString();
    const existing = input.id ? await db.origins.get(input.id) : undefined;
    const maxSort = this.origins().reduce((m, o) => Math.max(m, o.sortOrder), 0);
    // Regla de dominio: USD nunca es efectivo físico.
    const supportsUsd = input.kind === 'cash' ? false : input.supportsUsd;
    const includeInReconciliation = input.kind === 'cash' ? false : input.includeInReconciliation;

    const record: Origin = {
      id: existing?.id ?? generateId(),
      userId: LOCAL_USER_ID,
      name: input.name.trim(),
      kind: input.kind,
      supportsArs: input.supportsArs,
      supportsUsd,
      includeInReconciliation,
      color: input.color,
      sortOrder: existing?.sortOrder ?? maxSort + 1,
      archived: existing?.archived ?? false,
      createdAtUtc: existing?.createdAtUtc ?? now,
      updatedAtUtc: now,
      deletedAtUtc: null,
    };

    await db.transaction('rw', [db.origins, db.syncOutbox], async () => {
      await db.origins.put(record);
      await this.enqueueMutation('origin', record.id, 'upsert', record);
    });

    return record;
  }

  async toggleArchiveOrigin(id: string): Promise<void> {
    const existing = await db.origins.get(id);
    if (!existing) return;
    const updated: Origin = {
      ...existing,
      archived: !existing.archived,
      updatedAtUtc: new Date().toISOString(),
    };
    await db.transaction('rw', [db.origins, db.syncOutbox], async () => {
      await db.origins.put(updated);
      await this.enqueueMutation('origin', id, 'upsert', updated);
    });
  }

  async saveCreditCard(input: SaveCreditCardInput): Promise<CreditCard> {
    const now = new Date().toISOString();
    const existing = input.id ? await db.creditCards.get(input.id) : undefined;
    const rawTax =
      input.arsTaxRatePct !== undefined ? input.arsTaxRatePct : existing?.arsTaxRatePct;
    const arsTaxRatePct =
      rawTax !== null && rawTax !== undefined && Number.isFinite(rawTax)
        ? Math.max(0, Math.min(100, Number(rawTax)))
        : undefined;
    const record: CreditCard = {
      id: existing?.id ?? generateId(),
      userId: LOCAL_USER_ID,
      name: input.name.trim(),
      color: input.color,
      closingDay: Math.min(31, Math.max(1, input.closingDay)),
      dueDay: Math.min(31, Math.max(1, input.dueDay)),
      statementDateOverrides: existing?.statementDateOverrides,
      arsTaxRatePct,
      supportsArs: input.supportsArs,
      supportsUsd: input.supportsUsd,
      archived: existing?.archived ?? false,
      createdAtUtc: existing?.createdAtUtc ?? now,
      updatedAtUtc: now,
      deletedAtUtc: null,
    };
    await db.transaction('rw', [db.creditCards, db.syncOutbox], async () => {
      await db.creditCards.put(record);
      await this.enqueueMutation('creditCard', record.id, 'upsert', record);
    });
    return record;
  }

  async saveCardTaxRate(cardId: string, arsTaxRatePct: number): Promise<void> {
    const existing = await db.creditCards.get(cardId);
    if (!existing) return;
    const safeRate = Number.isFinite(arsTaxRatePct)
      ? Math.max(0, Math.min(100, Number(arsTaxRatePct)))
      : 1;
    const updated: CreditCard = {
      ...existing,
      arsTaxRatePct: safeRate,
      updatedAtUtc: new Date().toISOString(),
    };
    await db.transaction('rw', [db.creditCards, db.syncOutbox], async () => {
      await db.creditCards.put(updated);
      await this.enqueueMutation('creditCard', cardId, 'upsert', updated);
    });
  }

  async saveCardStatementDates(
    cardId: string,
    year: number,
    month: number,
    closingDay: number,
    dueDay: number,
    applyAsDefault = false,
  ): Promise<void> {
    const existing = await db.creditCards.get(cardId);
    if (!existing) return;
    const safeClosing = Math.min(31, Math.max(1, Math.floor(closingDay)));
    const safeDue = Math.min(31, Math.max(1, Math.floor(dueDay)));
    const key = `${year}-${String(month).padStart(2, '0')}`;
    const nextOverrides = { ...(existing.statementDateOverrides ?? {}) };

    if (applyAsDefault) {
      delete nextOverrides[key];
    } else {
      nextOverrides[key] = { closingDay: safeClosing, dueDay: safeDue };
    }

    const updated: CreditCard = {
      ...existing,
      closingDay: applyAsDefault ? safeClosing : existing.closingDay,
      dueDay: applyAsDefault ? safeDue : existing.dueDay,
      statementDateOverrides: nextOverrides,
      updatedAtUtc: new Date().toISOString(),
    };
    await db.transaction('rw', [db.creditCards, db.syncOutbox], async () => {
      await db.creditCards.put(updated);
      await this.enqueueMutation('creditCard', cardId, 'upsert', updated);
    });
  }

  async toggleArchiveCreditCard(id: string): Promise<void> {
    const existing = await db.creditCards.get(id);
    if (!existing) return;
    const updated: CreditCard = {
      ...existing,
      archived: !existing.archived,
      updatedAtUtc: new Date().toISOString(),
    };
    await db.transaction('rw', [db.creditCards, db.syncOutbox], async () => {
      await db.creditCards.put(updated);
      await this.enqueueMutation('creditCard', id, 'upsert', updated);
    });
  }

  // ---------------------------------------------------------------------------
  // Fase 2: Tarjetas de Crédito, Cuotas y Pago de Resumen
  // ---------------------------------------------------------------------------

  async saveCardPurchase(input: SaveCardPurchaseInput): Promise<CardPurchase> {
    const now = new Date().toISOString();
    const existing = input.id ? await db.cardPurchases.get(input.id) : undefined;
    const count = Math.max(1, Math.min(60, Math.floor(input.installmentsCount)));
    const totalMinor = Math.max(0, Math.round(input.totalAmountMinorUnits));

    const purchase: CardPurchase = {
      id: existing?.id ?? generateId(),
      userId: LOCAL_USER_ID,
      creditCardId: input.creditCardId,
      description: input.description.trim(),
      categoryId: input.categoryId,
      currency: input.currency,
      totalAmountMinorUnits: totalMinor,
      installmentsCount: count,
      firstStatementYear: input.firstStatementYear,
      firstStatementMonth: input.firstStatementMonth,
      isReimbursable: input.isReimbursable ?? false,
      groupId: input.groupId !== undefined ? input.groupId : (existing?.groupId ?? null),
      notes: input.notes?.trim() || null,
      createdAtUtc: existing?.createdAtUtc ?? now,
      updatedAtUtc: now,
      deletedAtUtc: null,
    };

    const existingInstallments = existing
      ? (await db.cardInstallments.where('purchaseId').equals(existing.id).toArray()).filter(
          (i) => !i.deletedAtUtc,
        )
      : [];
    const byNumber = new Map(existingInstallments.map((i) => [i.installmentNumber, i]));
    const amounts = buildInstallmentAmounts(totalMinor, count);

    const nextInstallments: CardInstallment[] = amounts.map((amt, idx) => {
      const num = idx + 1;
      const { year, month } = addMonths(
        purchase.firstStatementYear,
        purchase.firstStatementMonth,
        idx,
      );
      const prev = byNumber.get(num);
      return {
        id: prev?.id ?? generateId(),
        userId: LOCAL_USER_ID,
        purchaseId: purchase.id,
        statementYear: year,
        statementMonth: month,
        installmentNumber: num,
        amountMinorUnits: amt,
        status: prev?.status ?? 'pending',
        paymentTransactionId: prev?.paymentTransactionId ?? null,
        createdAtUtc: prev?.createdAtUtc ?? now,
        updatedAtUtc: now,
        deletedAtUtc: null,
      };
    });

    const removedInstallments: CardInstallment[] = existingInstallments
      .filter((i) => i.installmentNumber > count)
      .map((i) => ({ ...i, deletedAtUtc: now, updatedAtUtc: now }));

    await db.transaction(
      'rw',
      [db.cardPurchases, db.cardInstallments, db.syncOutbox],
      async () => {
        await db.cardPurchases.put(purchase);
        await this.enqueueMutation('cardPurchase', purchase.id, 'upsert', purchase);

        for (const inst of nextInstallments) {
          await db.cardInstallments.put(inst);
          await this.enqueueMutation('cardInstallment', inst.id, 'upsert', inst);
        }
        for (const rem of removedInstallments) {
          await db.cardInstallments.put(rem);
          await this.enqueueMutation('cardInstallment', rem.id, 'delete', rem);
        }
      },
    );

    return purchase;
  }

  async deleteCardPurchase(purchaseId: string): Promise<void> {
    const existing = await db.cardPurchases.get(purchaseId);
    if (!existing) return;
    const now = new Date().toISOString();
    const deletedPurchase: CardPurchase = { ...existing, deletedAtUtc: now, updatedAtUtc: now };
    const installments = await db.cardInstallments.where('purchaseId').equals(purchaseId).toArray();

    await db.transaction(
      'rw',
      [db.cardPurchases, db.cardInstallments, db.syncOutbox],
      async () => {
        await db.cardPurchases.put(deletedPurchase);
        await this.enqueueMutation('cardPurchase', purchaseId, 'delete', deletedPurchase);

        for (const inst of installments) {
          if (inst.deletedAtUtc) continue;
          const delInst: CardInstallment = { ...inst, deletedAtUtc: now, updatedAtUtc: now };
          await db.cardInstallments.put(delInst);
          await this.enqueueMutation('cardInstallment', delInst.id, 'delete', delInst);
        }
      },
    );
  }

  async toggleInstallmentStatus(installmentId: string): Promise<void> {
    const existing = await db.cardInstallments.get(installmentId);
    if (!existing || existing.deletedAtUtc) return;
    const now = new Date().toISOString();
    const nextStatus = existing.status === 'paid' ? 'pending' : 'paid';
    const updated: CardInstallment = {
      ...existing,
      status: nextStatus,
      paymentTransactionId: nextStatus === 'pending' ? null : existing.paymentTransactionId,
      updatedAtUtc: now,
    };
    await db.transaction('rw', [db.cardInstallments, db.syncOutbox], async () => {
      await db.cardInstallments.put(updated);
      await this.enqueueMutation('cardInstallment', updated.id, 'upsert', updated);
    });
  }

  async saveCardStatementAdjustment(
    input: SaveCardStatementAdjustmentInput,
  ): Promise<CardStatementAdjustment> {
    const now = new Date().toISOString();
    const existing = input.id ? await db.cardStatementAdjustments.get(input.id) : undefined;
    const amountMinorUnits = Math.round(input.amountMinorUnits);

    const record: CardStatementAdjustment = {
      id: existing?.id ?? generateId(),
      userId: LOCAL_USER_ID,
      creditCardId: input.creditCardId,
      statementYear: input.statementYear,
      statementMonth: input.statementMonth,
      kind: input.kind,
      description: input.description.trim(),
      currency: input.currency,
      amountMinorUnits,
      status: input.status ?? existing?.status ?? 'pending',
      paymentTransactionId: existing?.paymentTransactionId ?? null,
      sourceAdjustmentId: existing?.sourceAdjustmentId ?? null,
      notes: input.notes?.trim() || null,
      createdAtUtc: existing?.createdAtUtc ?? now,
      updatedAtUtc: now,
      deletedAtUtc: null,
    };

    let autoRefund: CardStatementAdjustment | null = null;
    if (
      record.kind === 'usd_tax_refundable' &&
      input.createNextMonthRefund &&
      record.amountMinorUnits > 0
    ) {
      const nextYm = addMonths(record.statementYear, record.statementMonth, 1);
      const existingLinked = (
        await db.cardStatementAdjustments.where('sourceAdjustmentId').equals(record.id).toArray()
      ).find((a) => !a.deletedAtUtc);

      autoRefund = {
        id: existingLinked?.id ?? generateId(),
        userId: LOCAL_USER_ID,
        creditCardId: record.creditCardId,
        statementYear: nextYm.year,
        statementMonth: nextYm.month,
        kind: 'credit',
        description: `Reintegro impuesto USD (${formatShortMonthYear(record.statementYear, record.statementMonth)})`,
        currency: record.currency,
        amountMinorUnits: -Math.abs(record.amountMinorUnits),
        status: existingLinked?.status ?? 'pending',
        paymentTransactionId: existingLinked?.paymentTransactionId ?? null,
        sourceAdjustmentId: record.id,
        notes: 'Generado automáticamente al registrar percepción USD reintegrable',
        createdAtUtc: existingLinked?.createdAtUtc ?? now,
        updatedAtUtc: now,
        deletedAtUtc: null,
      };
    }

    await db.transaction('rw', [db.cardStatementAdjustments, db.syncOutbox], async () => {
      await db.cardStatementAdjustments.put(record);
      await this.enqueueMutation('cardStatementAdjustment', record.id, 'upsert', record);
      if (autoRefund) {
        await db.cardStatementAdjustments.put(autoRefund);
        await this.enqueueMutation('cardStatementAdjustment', autoRefund.id, 'upsert', autoRefund);
      }
    });

    return record;
  }

  async deleteCardStatementAdjustment(id: string): Promise<void> {
    const existing = await db.cardStatementAdjustments.get(id);
    if (!existing) return;
    const now = new Date().toISOString();
    const deleted: CardStatementAdjustment = { ...existing, deletedAtUtc: now, updatedAtUtc: now };
    const linkedPending = (
      await db.cardStatementAdjustments.where('sourceAdjustmentId').equals(id).toArray()
    ).filter((a) => !a.deletedAtUtc && a.status === 'pending');

    await db.transaction('rw', [db.cardStatementAdjustments, db.syncOutbox], async () => {
      await db.cardStatementAdjustments.put(deleted);
      await this.enqueueMutation('cardStatementAdjustment', id, 'delete', deleted);
      for (const linked of linkedPending) {
        const delLinked: CardStatementAdjustment = {
          ...linked,
          deletedAtUtc: now,
          updatedAtUtc: now,
        };
        await db.cardStatementAdjustments.put(delLinked);
        await this.enqueueMutation('cardStatementAdjustment', delLinked.id, 'delete', delLinked);
      }
    });
  }

  async deferFixedToNextStatement(
    fixedExpenseId: string,
    year: number,
    month: number,
  ): Promise<FixedEntry> {
    return this.saveFixedEntry({
      fixedExpenseId,
      year,
      month,
      status: 'deferred',
      amountMinorUnits: null,
      linkedTransactionId: null,
    });
  }

  async undoDeferFixed(fixedExpenseId: string, year: number, month: number): Promise<void> {
    const existing = (
      await db.fixedEntries.where('fixedExpenseId').equals(fixedExpenseId).toArray()
    ).find((e) => !e.deletedAtUtc && e.year === year && e.month === month);
    if (!existing || existing.status !== 'deferred') return;
    const now = new Date().toISOString();
    const deleted: FixedEntry = { ...existing, deletedAtUtc: now, updatedAtUtc: now };
    await db.transaction('rw', [db.fixedEntries, db.syncOutbox], async () => {
      await db.fixedEntries.put(deleted);
      await this.enqueueMutation('fixedEntry', deleted.id, 'delete', deleted);
    });
  }

  async deferCardInstallmentToNextMonth(installmentId: string): Promise<void> {
    const inst = await db.cardInstallments.get(installmentId);
    if (!inst || inst.deletedAtUtc || inst.status === 'paid') return;
    const purchase = await db.cardPurchases.get(inst.purchaseId);
    if (!purchase || purchase.deletedAtUtc) return;

    const allInsts = (
      await db.cardInstallments.where('purchaseId').equals(purchase.id).toArray()
    )
      .filter((i) => !i.deletedAtUtc)
      .sort((a, b) => a.installmentNumber - b.installmentNumber);

    const now = new Date().toISOString();
    const hasAnyPaid = allInsts.some((i) => i.status === 'paid');
    const shiftWholePurchase = inst.installmentNumber === 1 && !hasAnyPaid;

    const updatedPurchase: CardPurchase | null = shiftWholePurchase
      ? {
          ...purchase,
          ...(() => {
            const next = addMonths(purchase.firstStatementYear, purchase.firstStatementMonth, 1);
            return { firstStatementYear: next.year, firstStatementMonth: next.month };
          })(),
          updatedAtUtc: now,
        }
      : null;

    const updatedInstallments: CardInstallment[] = allInsts
      .filter((i) => i.installmentNumber >= inst.installmentNumber && i.status === 'pending')
      .map((i) => {
        const next = addMonths(i.statementYear, i.statementMonth, 1);
        return {
          ...i,
          statementYear: next.year,
          statementMonth: next.month,
          updatedAtUtc: now,
        };
      });

    await db.transaction(
      'rw',
      [db.cardPurchases, db.cardInstallments, db.syncOutbox],
      async () => {
        if (updatedPurchase) {
          await db.cardPurchases.put(updatedPurchase);
          await this.enqueueMutation('cardPurchase', updatedPurchase.id, 'upsert', updatedPurchase);
        }
        for (const u of updatedInstallments) {
          await db.cardInstallments.put(u);
          await this.enqueueMutation('cardInstallment', u.id, 'upsert', u);
        }
      },
    );
  }

  async payCardStatement(
    input: PayCardStatementInput,
  ): Promise<{ arsTransaction: Transaction | null; usdTransaction: Transaction | null }> {
    const card = this.creditCardsMap().get(input.creditCardId);
    if (!card) throw new Error('Tarjeta no encontrada.');

    const now = new Date().toISOString();
    const monthLabel = formatMonthLabel(input.year, input.month);
    const shortLabel = formatShortMonthYear(input.year, input.month);
    const nextYm = addMonths(input.year, input.month, 1);
    const cardCat =
      this.activeCategories().find((c) => c.name.toLowerCase().includes('tarjeta')) ?? null;

    const stmt = computeCardStatement(
      card,
      input.year,
      input.month,
      this.activeCardPurchases(),
      this.activeCardInstallments(),
      this.activeFixedExpenses(),
      this.activeFixedEntries(),
      input.usdPesifiedRate || this.effectiveDollarRate().sell,
      true,
      this.activeCardStatementAdjustments(),
    );

    const excludedInstSet = new Set(input.excludedInstallmentIds ?? []);
    const excludedFixedSet = new Set(input.excludedFixedExpenseIds ?? []);

    const allPendingInstallments = stmt.installments.filter(
      (l) => l.installment.status === 'pending',
    );
    const includedInstallments = allPendingInstallments.filter(
      (l) => !excludedInstSet.has(l.installment.id),
    );
    const excludedInstallments = allPendingInstallments.filter((l) =>
      excludedInstSet.has(l.installment.id),
    );

    const allPendingFixedLines = stmt.fixedItems.filter((l) => l.status === 'pending');
    const includedFixedLines = allPendingFixedLines.filter(
      (l) => !excludedFixedSet.has(l.fixed.id),
    );
    const excludedFixedLines = allPendingFixedLines.filter((l) =>
      excludedFixedSet.has(l.fixed.id),
    );

    const pendingAdjustments = stmt.adjustments.filter((a) => a.status === 'pending');
    const existingPendingTaxAdjs = pendingAdjustments.filter(
      (a) => a.kind === 'tax' && a.currency === 'ARS',
    );
    const existingPendingOtherAdjs = pendingAdjustments.filter(
      (a) => !(a.kind === 'tax' && a.currency === 'ARS'),
    );
    const existingOtherArsDelta = existingPendingOtherAdjs
      .filter((a) => a.currency === 'ARS')
      .reduce((sum, a) => sum + a.amountMinorUnits, 0);

    const bankTaxes = Math.max(0, Math.round(input.bankTaxesArsMinorUnits));
    const usdRefundableTax = Math.max(0, Math.round(input.usdRefundableTaxArsMinorUnits ?? 0));
    const extraCredit = Math.max(0, Math.round(input.extraCreditArsMinorUnits ?? 0));
    const minorUntracked = Math.round(input.minorUntrackedArsMinorUnits ?? 0);

    const pesifiedUsdArs =
      input.usdPaymentMode === 'pesified' && input.usdAmountMinorUnits > 0
        ? pesifyUsdMinorUnits(input.usdAmountMinorUnits, input.usdPesifiedRate)
        : 0;

    const netArsBeforeClamp =
      Math.max(0, Math.round(input.arsAmountMinorUnits)) +
      existingOtherArsDelta +
      bankTaxes +
      usdRefundableTax -
      extraCredit +
      minorUntracked +
      pesifiedUsdArs;

    const totalArsOut = Math.max(0, netArsBeforeClamp);
    const leftoverCreditArs = netArsBeforeClamp < 0 ? netArsBeforeClamp : 0;

    const fmtArsNote = (minor: number) => formatMoney(Math.abs(minor), 'ARS');

    const noteParts: string[] = [];
    if (bankTaxes > 0) {
      noteParts.push(`Impuestos/sellos: ${fmtArsNote(bankTaxes)}`);
    }
    if (usdRefundableTax > 0) {
      noteParts.push(`Impuesto USD a recuperar: ${fmtArsNote(usdRefundableTax)}`);
    }
    if (existingOtherArsDelta !== 0) {
      noteParts.push(
        `Ajustes/reintegros previos: ${existingOtherArsDelta < 0 ? '-' : '+'}${fmtArsNote(existingOtherArsDelta)}`,
      );
    }
    if (extraCredit > 0) {
      const label = input.extraCreditDescription?.trim() || 'Reintegro';
      noteParts.push(`${label}: -${fmtArsNote(extraCredit)}`);
    }
    if (minorUntracked !== 0) {
      const label = input.minorUntrackedDescription?.trim() || 'Gastos menores';
      noteParts.push(`${label}: ${minorUntracked > 0 ? '+' : '-'}${fmtArsNote(minorUntracked)}`);
    }
    if (input.usdPaymentMode === 'pesified' && input.usdAmountMinorUnits > 0) {
      noteParts.push(
        `USD pesificado: ${formatMoney(input.usdAmountMinorUnits, 'USD')} @ $ ${formatRate(input.usdPesifiedRate)}`,
      );
    }
    if (input.notes?.trim()) {
      noteParts.push(input.notes.trim());
    }
    const combinedNotes = noteParts.length ? noteParts.join(' · ') : null;

    let arsTx: Transaction | null = null;
    if (totalArsOut > 0) {
      arsTx = {
        id: generateId(),
        userId: LOCAL_USER_ID,
        date: input.paymentDate,
        type: 'out',
        description: `Pago ${card.name} (${monthLabel})`,
        categoryId: cardCat?.id ?? null,
        originId: input.arsOriginId,
        destinationOriginId: null,
        currency: 'ARS',
        amountMinorUnits: totalArsOut,
        destinationCurrency: null,
        destinationAmountMinorUnits: null,
        groupId: null,
        expectingReimbursement: false,
        notes: combinedNotes,
        createdAtUtc: now,
        updatedAtUtc: now,
        deletedAtUtc: null,
      };
    }

    let usdTx: Transaction | null = null;
    if (
      input.usdPaymentMode === 'usd_account' &&
      input.usdAmountMinorUnits > 0 &&
      input.usdOriginId
    ) {
      usdTx = {
        id: generateId(),
        userId: LOCAL_USER_ID,
        date: input.paymentDate,
        type: 'out',
        description: `Pago USD ${card.name} (${monthLabel})`,
        categoryId: cardCat?.id ?? null,
        originId: input.usdOriginId,
        destinationOriginId: null,
        currency: 'USD',
        amountMinorUnits: Math.round(input.usdAmountMinorUnits),
        destinationCurrency: null,
        destinationAmountMinorUnits: null,
        groupId: null,
        expectingReimbursement: false,
        notes: input.notes?.trim() || null,
        createdAtUtc: now,
        updatedAtUtc: now,
        deletedAtUtc: null,
      };
    }

    // Preparar ajustes a guardar / liquidar / crear en el próximo mes
    const adjustmentsToUpsert: CardStatementAdjustment[] = [];
    const adjustmentsToDelete: CardStatementAdjustment[] = [];

    // 1) Impuesto/sellos ARS definitivo del resumen
    if (bankTaxes > 0) {
      const primaryTax = existingPendingTaxAdjs[0];
      adjustmentsToUpsert.push({
        id: primaryTax?.id ?? generateId(),
        userId: LOCAL_USER_ID,
        creditCardId: card.id,
        statementYear: input.year,
        statementMonth: input.month,
        kind: 'tax',
        description: primaryTax?.description || 'Impuestos / Sellos',
        currency: 'ARS',
        amountMinorUnits: bankTaxes,
        status: 'paid',
        paymentTransactionId: arsTx?.id ?? null,
        sourceAdjustmentId: primaryTax?.sourceAdjustmentId ?? null,
        notes: primaryTax?.notes ?? null,
        createdAtUtc: primaryTax?.createdAtUtc ?? now,
        updatedAtUtc: now,
        deletedAtUtc: null,
      });
      for (let i = 1; i < existingPendingTaxAdjs.length; i++) {
        adjustmentsToDelete.push({
          ...existingPendingTaxAdjs[i],
          deletedAtUtc: now,
          updatedAtUtc: now,
        });
      }
    } else {
      for (const t of existingPendingTaxAdjs) {
        adjustmentsToDelete.push({ ...t, deletedAtUtc: now, updatedAtUtc: now });
      }
    }

    // 2) Ajustes pendientes pre-cargados (reintegros, gastos menores, etc.) -> marcar pagados
    for (const adj of existingPendingOtherAdjs) {
      adjustmentsToUpsert.push({
        ...adj,
        status: 'paid',
        paymentTransactionId:
          adj.currency === 'USD' ? (usdTx?.id ?? arsTx?.id ?? null) : (arsTx?.id ?? null),
        updatedAtUtc: now,
      });
    }

    // 3) Percepción / impuesto USD pagado en ARS a recuperar al cierre siguiente
    if (usdRefundableTax > 0) {
      const usdTaxAdj: CardStatementAdjustment = {
        id: generateId(),
        userId: LOCAL_USER_ID,
        creditCardId: card.id,
        statementYear: input.year,
        statementMonth: input.month,
        kind: 'usd_tax_refundable',
        description: 'Impuesto / Percepción USD (a recuperar)',
        currency: 'ARS',
        amountMinorUnits: usdRefundableTax,
        status: 'paid',
        paymentTransactionId: arsTx?.id ?? null,
        sourceAdjustmentId: null,
        notes: null,
        createdAtUtc: now,
        updatedAtUtc: now,
        deletedAtUtc: null,
      };
      adjustmentsToUpsert.push(usdTaxAdj);

      if (input.createNextMonthUsdTaxRefund !== false) {
        adjustmentsToUpsert.push({
          id: generateId(),
          userId: LOCAL_USER_ID,
          creditCardId: card.id,
          statementYear: nextYm.year,
          statementMonth: nextYm.month,
          kind: 'credit',
          description: `Reintegro impuesto USD (${shortLabel})`,
          currency: 'ARS',
          amountMinorUnits: -usdRefundableTax,
          status: 'pending',
          paymentTransactionId: null,
          sourceAdjustmentId: usdTaxAdj.id,
          notes: 'Generado automáticamente al pagar el resumen anterior',
          createdAtUtc: now,
          updatedAtUtc: now,
          deletedAtUtc: null,
        });
      }
    }

    // 4) Reintegro adicional cargado en el momento del pago
    if (extraCredit > 0) {
      adjustmentsToUpsert.push({
        id: generateId(),
        userId: LOCAL_USER_ID,
        creditCardId: card.id,
        statementYear: input.year,
        statementMonth: input.month,
        kind: 'credit',
        description: input.extraCreditDescription?.trim() || 'Reintegro / Crédito',
        currency: 'ARS',
        amountMinorUnits: -extraCredit,
        status: 'paid',
        paymentTransactionId: arsTx?.id ?? null,
        sourceAdjustmentId: null,
        notes: null,
        createdAtUtc: now,
        updatedAtUtc: now,
        deletedAtUtc: null,
      });
    }

    // 5) Gastos menores / diferencia sin detallar (ej. peajes)
    if (minorUntracked !== 0) {
      adjustmentsToUpsert.push({
        id: generateId(),
        userId: LOCAL_USER_ID,
        creditCardId: card.id,
        statementYear: input.year,
        statementMonth: input.month,
        kind: 'minor_untracked',
        description: input.minorUntrackedDescription?.trim() || 'Gastos menores (peajes / otros)',
        currency: 'ARS',
        amountMinorUnits: minorUntracked,
        status: 'paid',
        paymentTransactionId: arsTx?.id ?? null,
        sourceAdjustmentId: null,
        notes: null,
        createdAtUtc: now,
        updatedAtUtc: now,
        deletedAtUtc: null,
      });
    }

    // 6) Si el saldo a favor superó los consumos ARS, arrastrar remanente al próximo resumen
    if (leftoverCreditArs < 0) {
      adjustmentsToUpsert.push({
        id: generateId(),
        userId: LOCAL_USER_ID,
        creditCardId: card.id,
        statementYear: nextYm.year,
        statementMonth: nextYm.month,
        kind: 'credit',
        description: `Saldo a favor remanente (${shortLabel})`,
        currency: 'ARS',
        amountMinorUnits: leftoverCreditArs,
        status: 'pending',
        paymentTransactionId: null,
        sourceAdjustmentId: null,
        notes: 'Remanente a favor arrastrado al liquidar el resumen anterior',
        createdAtUtc: now,
        updatedAtUtc: now,
        deletedAtUtc: null,
      });
    }

    // Preparar diferimiento de cuotas excluidas (pasadas al mes siguiente)
    const deferredPurchasesMap = new Map<string, CardPurchase>();
    const deferredInstallmentsMap = new Map<string, CardInstallment>();
    for (const line of excludedInstallments) {
      const purchase = line.purchase;
      const allPurchaseInsts = this.activeCardInstallments()
        .filter((i) => i.purchaseId === purchase.id)
        .sort((a, b) => a.installmentNumber - b.installmentNumber);
      const hasAnyPaid = allPurchaseInsts.some((i) => i.status === 'paid');
      if (line.installment.installmentNumber === 1 && !hasAnyPaid) {
        const nextFirst = addMonths(purchase.firstStatementYear, purchase.firstStatementMonth, 1);
        deferredPurchasesMap.set(purchase.id, {
          ...purchase,
          firstStatementYear: nextFirst.year,
          firstStatementMonth: nextFirst.month,
          updatedAtUtc: now,
        });
      }
      for (const inst of allPurchaseInsts) {
        if (inst.installmentNumber >= line.installment.installmentNumber && inst.status === 'pending') {
          const next = addMonths(inst.statementYear, inst.statementMonth, 1);
          deferredInstallmentsMap.set(inst.id, {
            ...inst,
            statementYear: next.year,
            statementMonth: next.month,
            updatedAtUtc: now,
          });
        }
      }
    }

    await db.transaction(
      'rw',
      [
        db.transactions,
        db.cardPurchases,
        db.cardInstallments,
        db.cardStatementAdjustments,
        db.fixedEntries,
        db.syncOutbox,
      ],
      async () => {
        if (arsTx) {
          await db.transactions.put(arsTx);
          await this.enqueueMutation('transaction', arsTx.id, 'upsert', arsTx);
        }
        if (usdTx) {
          await db.transactions.put(usdTx);
          await this.enqueueMutation('transaction', usdTx.id, 'upsert', usdTx);
        }

        for (const line of includedInstallments) {
          const linkedId =
            line.purchase.currency === 'USD'
              ? (usdTx?.id ?? arsTx?.id ?? null)
              : (arsTx?.id ?? null);
          const paidInst: CardInstallment = {
            ...line.installment,
            status: 'paid',
            paymentTransactionId: linkedId,
            updatedAtUtc: now,
          };
          await db.cardInstallments.put(paidInst);
          await this.enqueueMutation('cardInstallment', paidInst.id, 'upsert', paidInst);
        }

        for (const p of deferredPurchasesMap.values()) {
          await db.cardPurchases.put(p);
          await this.enqueueMutation('cardPurchase', p.id, 'upsert', p);
        }
        for (const inst of deferredInstallmentsMap.values()) {
          await db.cardInstallments.put(inst);
          await this.enqueueMutation('cardInstallment', inst.id, 'upsert', inst);
        }

        for (const line of includedFixedLines) {
          const linkedId =
            line.fixed.currency === 'USD'
              ? (usdTx?.id ?? arsTx?.id ?? null)
              : (arsTx?.id ?? null);
          const entry: FixedEntry = {
            id: line.entry?.id ?? generateId(),
            userId: LOCAL_USER_ID,
            fixedExpenseId: line.fixed.id,
            year: input.year,
            month: input.month,
            status: 'paid',
            amountMinorUnits:
              line.entry?.amountMinorUnits ??
              (line.effectiveAmountMinorUnits > 0 ? line.effectiveAmountMinorUnits : null),
            linkedTransactionId: linkedId,
            createdAtUtc: line.entry?.createdAtUtc ?? now,
            updatedAtUtc: now,
            deletedAtUtc: null,
          };
          await db.fixedEntries.put(entry);
          await this.enqueueMutation('fixedEntry', entry.id, 'upsert', entry);
        }

        for (const line of excludedFixedLines) {
          const deferredEntry: FixedEntry = {
            id: line.entry?.id ?? generateId(),
            userId: LOCAL_USER_ID,
            fixedExpenseId: line.fixed.id,
            year: input.year,
            month: input.month,
            status: 'deferred',
            amountMinorUnits: null,
            linkedTransactionId: null,
            createdAtUtc: line.entry?.createdAtUtc ?? now,
            updatedAtUtc: now,
            deletedAtUtc: null,
          };
          await db.fixedEntries.put(deferredEntry);
          await this.enqueueMutation('fixedEntry', deferredEntry.id, 'upsert', deferredEntry);
        }

        for (const adj of adjustmentsToUpsert) {
          await db.cardStatementAdjustments.put(adj);
          await this.enqueueMutation('cardStatementAdjustment', adj.id, 'upsert', adj);
        }
        for (const del of adjustmentsToDelete) {
          await db.cardStatementAdjustments.put(del);
          await this.enqueueMutation('cardStatementAdjustment', del.id, 'delete', del);
        }
      },
    );

    return { arsTransaction: arsTx, usdTransaction: usdTx };
  }

  // ---------------------------------------------------------------------------
  // Fase 2: Gastos Fijos Mensuales y Anuales
  // ---------------------------------------------------------------------------

  async saveFixedGroup(input: SaveFixedGroupInput): Promise<FixedGroup> {
    const now = new Date().toISOString();
    const existing = input.id ? await db.fixedGroups.get(input.id) : undefined;
    const maxSort = this.fixedGroups().reduce((m, g) => Math.max(m, g.sortOrder), 0);

    const record: FixedGroup = {
      id: existing?.id ?? generateId(),
      userId: LOCAL_USER_ID,
      name: input.name.trim(),
      color: input.color,
      sortOrder: existing?.sortOrder ?? maxSort + 1,
      createdAtUtc: existing?.createdAtUtc ?? now,
      updatedAtUtc: now,
      deletedAtUtc: null,
    };

    await db.transaction('rw', [db.fixedGroups, db.syncOutbox], async () => {
      await db.fixedGroups.put(record);
      await this.enqueueMutation('fixedGroup', record.id, 'upsert', record);
    });
    return record;
  }

  async deleteFixedGroup(id: string): Promise<void> {
    const existing = await db.fixedGroups.get(id);
    if (!existing) return;
    const now = new Date().toISOString();
    const deleted: FixedGroup = { ...existing, deletedAtUtc: now, updatedAtUtc: now };
    await db.transaction('rw', [db.fixedGroups, db.syncOutbox], async () => {
      await db.fixedGroups.put(deleted);
      await this.enqueueMutation('fixedGroup', id, 'delete', deleted);
    });
  }

  async saveFixedExpense(input: SaveFixedExpenseInput): Promise<FixedExpense> {
    const now = new Date().toISOString();
    const existing = input.id ? await db.fixedExpenses.get(input.id) : undefined;

    const isAnnual = input.frequency === 'annual';
    const rawStartYear =
      input.startYear !== undefined ? input.startYear : (existing?.startYear ?? null);
    const rawStartMonth =
      input.startMonth !== undefined ? input.startMonth : (existing?.startMonth ?? null);
    const rawEndYear =
      input.endYear !== undefined ? input.endYear : (existing?.endYear ?? null);
    const rawEndMonth =
      input.endMonth !== undefined ? input.endMonth : (existing?.endMonth ?? null);

    const startYear =
      rawStartYear != null && rawStartYear >= 1900 && rawStartYear <= 2200
        ? Math.floor(rawStartYear)
        : null;
    const startMonth =
      !isAnnual && startYear != null && rawStartMonth != null && rawStartMonth >= 1 && rawStartMonth <= 12
        ? Math.floor(rawStartMonth)
        : null;
    const endYear =
      rawEndYear != null && rawEndYear >= 1900 && rawEndYear <= 2200
        ? Math.floor(rawEndYear)
        : null;
    const endMonth =
      !isAnnual && endYear != null && rawEndMonth != null && rawEndMonth >= 1 && rawEndMonth <= 12
        ? Math.floor(rawEndMonth)
        : null;

    const record: FixedExpense = {
      id: existing?.id ?? generateId(),
      userId: LOCAL_USER_ID,
      name: input.name.trim(),
      groupId: input.groupId,
      frequency: input.frequency,
      currency: input.currency,
      paymentMode: input.paymentMode,
      defaultCategoryId: input.paymentMode === 'direct' ? (input.defaultCategoryId ?? null) : null,
      defaultOriginId: input.paymentMode === 'direct' ? (input.defaultOriginId ?? null) : null,
      creditCardId: input.paymentMode === 'credit_card' ? (input.creditCardId ?? null) : null,
      dueDay:
        input.dueDay != null && input.dueDay >= 1 && input.dueDay <= 31
          ? Math.floor(input.dueDay)
          : null,
      defaultAmountMinorUnits:
        input.defaultAmountMinorUnits != null && input.defaultAmountMinorUnits > 0
          ? Math.round(input.defaultAmountMinorUnits)
          : null,
      startYear,
      startMonth,
      endYear,
      endMonth,
      notes: input.notes?.trim() || null,
      active: input.active ?? existing?.active ?? true,
      createdAtUtc: existing?.createdAtUtc ?? now,
      updatedAtUtc: now,
      deletedAtUtc: null,
    };

    await db.transaction('rw', [db.fixedExpenses, db.syncOutbox], async () => {
      await db.fixedExpenses.put(record);
      await this.enqueueMutation('fixedExpense', record.id, 'upsert', record);
    });
    return record;
  }

  async toggleActiveFixedExpense(id: string): Promise<void> {
    const existing = await db.fixedExpenses.get(id);
    if (!existing) return;
    const updated: FixedExpense = {
      ...existing,
      active: !existing.active,
      updatedAtUtc: new Date().toISOString(),
    };
    await db.transaction('rw', [db.fixedExpenses, db.syncOutbox], async () => {
      await db.fixedExpenses.put(updated);
      await this.enqueueMutation('fixedExpense', id, 'upsert', updated);
    });
  }

  async deleteFixedExpense(id: string): Promise<void> {
    const existing = await db.fixedExpenses.get(id);
    if (!existing) return;
    const now = new Date().toISOString();
    const deleted: FixedExpense = { ...existing, deletedAtUtc: now, updatedAtUtc: now };
    await db.transaction('rw', [db.fixedExpenses, db.syncOutbox], async () => {
      await db.fixedExpenses.put(deleted);
      await this.enqueueMutation('fixedExpense', id, 'delete', deleted);
    });
  }

  async saveFixedEntry(input: SaveFixedEntryInput): Promise<FixedEntry> {
    const now = new Date().toISOString();
    const existing = (await db.fixedEntries
      .where('fixedExpenseId')
      .equals(input.fixedExpenseId)
      .toArray()).find((e) => !e.deletedAtUtc && e.year === input.year && e.month === input.month);

    const record: FixedEntry = {
      id: existing?.id ?? generateId(),
      userId: LOCAL_USER_ID,
      fixedExpenseId: input.fixedExpenseId,
      year: input.year,
      month: input.month,
      status: input.status,
      amountMinorUnits:
        input.amountMinorUnits != null && input.amountMinorUnits >= 0
          ? Math.round(input.amountMinorUnits)
          : null,
      linkedTransactionId:
        input.linkedTransactionId !== undefined
          ? input.linkedTransactionId
          : (existing?.linkedTransactionId ?? null),
      createdAtUtc: existing?.createdAtUtc ?? now,
      updatedAtUtc: now,
      deletedAtUtc: null,
    };

    await db.transaction('rw', [db.fixedEntries, db.syncOutbox], async () => {
      await db.fixedEntries.put(record);
      await this.enqueueMutation('fixedEntry', record.id, 'upsert', record);
    });
    return record;
  }

  async payDirectFixedExpense(
    input: PayDirectFixedInput,
  ): Promise<{ entry: FixedEntry; transaction: Transaction | null }> {
    const fixed = await db.fixedExpenses.get(input.fixedExpenseId);
    if (!fixed) throw new Error('Gasto fijo no encontrado.');

    const now = new Date().toISOString();
    const existing = (await db.fixedEntries
      .where('fixedExpenseId')
      .equals(input.fixedExpenseId)
      .toArray()).find((e) => !e.deletedAtUtc && e.year === input.year && e.month === input.month);

    let tx: Transaction | null = null;
    if (input.createTransaction && input.amountMinorUnits > 0 && !existing?.linkedTransactionId) {
      const periodLabel =
        input.month === 0 ? `Anual ${input.year}` : formatMonthLabel(input.year, input.month);
      tx = {
        id: generateId(),
        userId: LOCAL_USER_ID,
        date: input.transactionDate,
        type: 'out',
        description: fixed.name,
        categoryId: input.categoryId,
        originId: input.originId,
        destinationOriginId: null,
        currency: fixed.currency,
        amountMinorUnits: Math.round(input.amountMinorUnits),
        destinationCurrency: null,
        destinationAmountMinorUnits: null,
        groupId: null,
        expectingReimbursement: false,
        notes: input.notes?.trim() || `Pago fijo (${periodLabel})`,
        createdAtUtc: now,
        updatedAtUtc: now,
        deletedAtUtc: null,
      };
    }

    const entry: FixedEntry = {
      id: existing?.id ?? generateId(),
      userId: LOCAL_USER_ID,
      fixedExpenseId: fixed.id,
      year: input.year,
      month: input.month,
      status: 'paid',
      amountMinorUnits: Math.round(input.amountMinorUnits),
      linkedTransactionId: tx?.id ?? existing?.linkedTransactionId ?? null,
      createdAtUtc: existing?.createdAtUtc ?? now,
      updatedAtUtc: now,
      deletedAtUtc: null,
    };

    await db.transaction('rw', [db.fixedEntries, db.transactions, db.syncOutbox], async () => {
      if (tx) {
        await db.transactions.put(tx);
        await this.enqueueMutation('transaction', tx.id, 'upsert', tx);
      }
      await db.fixedEntries.put(entry);
      await this.enqueueMutation('fixedEntry', entry.id, 'upsert', entry);
    });

    return { entry, transaction: tx };
  }

  // ---------------------------------------------------------------------------
  // Fase 3: Grupos / Juntadas y Devoluciones Linkeadas
  // ---------------------------------------------------------------------------

  async saveExpenseGroup(input: SaveExpenseGroupInput): Promise<ExpenseGroup> {
    const now = new Date().toISOString();
    const existing = input.id ? await db.expenseGroups.get(input.id) : undefined;
    const record: ExpenseGroup = {
      id: existing?.id ?? generateId(),
      userId: LOCAL_USER_ID,
      name: input.name.trim(),
      date: input.date,
      status: input.status ?? existing?.status ?? 'open',
      expectedReimbursementMinorUnits:
        input.expectedReimbursementMinorUnits != null && input.expectedReimbursementMinorUnits > 0
          ? Math.round(input.expectedReimbursementMinorUnits)
          : null,
      notes: input.notes?.trim() || null,
      createdAtUtc: existing?.createdAtUtc ?? now,
      updatedAtUtc: now,
      deletedAtUtc: null,
    };

    await db.transaction('rw', [db.expenseGroups, db.syncOutbox], async () => {
      await db.expenseGroups.put(record);
      await this.enqueueMutation('expenseGroup', record.id, 'upsert', record);
    });
    return record;
  }

  async toggleExpenseGroupStatus(id: string): Promise<void> {
    const existing = await db.expenseGroups.get(id);
    if (!existing) return;
    const updated: ExpenseGroup = {
      ...existing,
      status: existing.status === 'open' ? 'settled' : 'open',
      updatedAtUtc: new Date().toISOString(),
    };
    await db.transaction('rw', [db.expenseGroups, db.syncOutbox], async () => {
      await db.expenseGroups.put(updated);
      await this.enqueueMutation('expenseGroup', id, 'upsert', updated);
    });
  }

  async deleteExpenseGroup(id: string): Promise<void> {
    const existing = await db.expenseGroups.get(id);
    if (!existing) return;
    const now = new Date().toISOString();
    const deleted: ExpenseGroup = { ...existing, deletedAtUtc: now, updatedAtUtc: now };
    await db.transaction('rw', [db.expenseGroups, db.syncOutbox], async () => {
      await db.expenseGroups.put(deleted);
      await this.enqueueMutation('expenseGroup', id, 'delete', deleted);
    });
  }

  async createReimbursementWithTransaction(
    input: CreateReimbursementInput,
  ): Promise<{ transaction: Transaction; link: ReimbursementLink }> {
    const now = new Date().toISOString();
    const devCat =
      this.activeCategories().find((c) => c.name.toLowerCase().includes('devolucion')) ??
      this.activeCategories().find((c) => c.defaultFlow === 'in') ??
      null;

    const tx: Transaction = {
      id: generateId(),
      userId: LOCAL_USER_ID,
      date: input.date,
      type: 'in',
      description: input.description.trim(),
      categoryId: devCat?.id ?? null,
      originId: input.originId,
      destinationOriginId: null,
      currency: input.currency,
      amountMinorUnits: Math.abs(Math.round(input.amountMinorUnits)),
      destinationCurrency: null,
      destinationAmountMinorUnits: null,
      groupId: null,
      expectingReimbursement: false,
      notes: input.notes?.trim() || null,
      createdAtUtc: now,
      updatedAtUtc: now,
      deletedAtUtc: null,
    };

    const link: ReimbursementLink = {
      id: generateId(),
      userId: LOCAL_USER_ID,
      reimbursementTransactionId: tx.id,
      targetTransactionId: input.targetTransactionId ?? null,
      targetCardInstallmentId: input.targetCardInstallmentId ?? null,
      targetGroupId: input.targetGroupId ?? null,
      allocatedAmountMinorUnits: tx.amountMinorUnits,
      personName: input.personName?.trim() || null,
      createdAtUtc: now,
      updatedAtUtc: now,
      deletedAtUtc: null,
    };

    await db.transaction('rw', [db.transactions, db.reimbursementLinks, db.syncOutbox], async () => {
      await db.transactions.put(tx);
      await this.enqueueMutation('transaction', tx.id, 'upsert', tx);
      await db.reimbursementLinks.put(link);
      await this.enqueueMutation('reimbursementLink', link.id, 'upsert', link);
    });

    return { transaction: tx, link };
  }

  async linkExistingReimbursement(
    input: LinkExistingReimbursementInput,
  ): Promise<ReimbursementLink> {
    const now = new Date().toISOString();
    const link: ReimbursementLink = {
      id: generateId(),
      userId: LOCAL_USER_ID,
      reimbursementTransactionId: input.reimbursementTransactionId,
      targetTransactionId: input.targetTransactionId ?? null,
      targetCardInstallmentId: input.targetCardInstallmentId ?? null,
      targetGroupId: input.targetGroupId ?? null,
      allocatedAmountMinorUnits: Math.abs(Math.round(input.allocatedAmountMinorUnits)),
      personName: input.personName?.trim() || null,
      createdAtUtc: now,
      updatedAtUtc: now,
      deletedAtUtc: null,
    };

    await db.transaction('rw', [db.reimbursementLinks, db.syncOutbox], async () => {
      await db.reimbursementLinks.put(link);
      await this.enqueueMutation('reimbursementLink', link.id, 'upsert', link);
    });

    return link;
  }

  async deleteReimbursementLink(id: string): Promise<void> {
    const existing = await db.reimbursementLinks.get(id);
    if (!existing) return;
    const now = new Date().toISOString();
    const deleted: ReimbursementLink = { ...existing, deletedAtUtc: now, updatedAtUtc: now };
    await db.transaction('rw', [db.reimbursementLinks, db.syncOutbox], async () => {
      await db.reimbursementLinks.put(deleted);
      await this.enqueueMutation('reimbursementLink', id, 'delete', deleted);
    });
  }

  async updatePreferences(partial: Partial<Omit<AppPreferences, 'id'>>): Promise<void> {
    const next: AppPreferences = {
      ...this.preferences(),
      ...partial,
      id: 'singleton',
      updatedAtUtc: new Date().toISOString(),
    };
    await db.preferences.put(next);
  }

  async exportBackupJson(): Promise<string> {
    const payload: BackupPayload = {
      version: 4,
      exportedAtUtc: new Date().toISOString(),
      origins: await db.origins.toArray(),
      categories: await db.categories.toArray(),
      creditCards: await db.creditCards.toArray(),
      transactions: await db.transactions.toArray(),
      reconciliations: await db.reconciliations.toArray(),
      cardPurchases: await db.cardPurchases.toArray(),
      cardInstallments: await db.cardInstallments.toArray(),
      cardStatementAdjustments: await db.cardStatementAdjustments.toArray(),
      fixedGroups: await db.fixedGroups.toArray(),
      fixedExpenses: await db.fixedExpenses.toArray(),
      fixedEntries: await db.fixedEntries.toArray(),
      expenseGroups: await db.expenseGroups.toArray(),
      reimbursementLinks: await db.reimbursementLinks.toArray(),
      preferences: (await db.preferences.get('singleton')) ?? null,
    };
    return JSON.stringify(payload, null, 2);
  }

  async importBackupJson(rawJson: string): Promise<void> {
    const parsed = JSON.parse(rawJson) as BackupPayload;
    if (
      !parsed ||
      (parsed.version !== 1 && parsed.version !== 2 && parsed.version !== 3 && parsed.version !== 4) ||
      !Array.isArray(parsed.transactions)
    ) {
      throw new Error('Formato de backup JSON inválido.');
    }

    await db.transaction(
      'rw',
      [
        db.origins,
        db.categories,
        db.creditCards,
        db.transactions,
        db.reconciliations,
        db.cardPurchases,
        db.cardInstallments,
        db.cardStatementAdjustments,
        db.fixedGroups,
        db.fixedExpenses,
        db.fixedEntries,
        db.expenseGroups,
        db.reimbursementLinks,
        db.preferences,
      ],
      async () => {
        if (parsed.origins?.length) {
          await db.origins.clear();
          await db.origins.bulkPut(parsed.origins);
        }
        if (parsed.categories?.length) {
          await db.categories.clear();
          await db.categories.bulkPut(parsed.categories);
        }
        if (parsed.creditCards?.length) {
          await db.creditCards.clear();
          await db.creditCards.bulkPut(parsed.creditCards);
        }
        await db.transactions.clear();
        if (parsed.transactions.length) {
          await db.transactions.bulkPut(parsed.transactions);
        }
        await db.reconciliations.clear();
        if (parsed.reconciliations?.length) {
          await db.reconciliations.bulkPut(parsed.reconciliations);
        }
        if (parsed.version >= 2) {
          await db.cardPurchases.clear();
          if (parsed.cardPurchases?.length) {
            await db.cardPurchases.bulkPut(parsed.cardPurchases);
          }
          await db.cardInstallments.clear();
          if (parsed.cardInstallments?.length) {
            await db.cardInstallments.bulkPut(parsed.cardInstallments);
          }
          if (parsed.fixedGroups?.length) {
            await db.fixedGroups.clear();
            await db.fixedGroups.bulkPut(parsed.fixedGroups);
          }
          await db.fixedExpenses.clear();
          if (parsed.fixedExpenses?.length) {
            await db.fixedExpenses.bulkPut(parsed.fixedExpenses);
          }
          await db.fixedEntries.clear();
          if (parsed.fixedEntries?.length) {
            await db.fixedEntries.bulkPut(parsed.fixedEntries);
          }
        }
        if (parsed.version >= 3) {
          await db.expenseGroups.clear();
          if (parsed.expenseGroups?.length) {
            await db.expenseGroups.bulkPut(parsed.expenseGroups);
          }
          await db.reimbursementLinks.clear();
          if (parsed.reimbursementLinks?.length) {
            await db.reimbursementLinks.bulkPut(parsed.reimbursementLinks);
          }
        }
        if (parsed.version >= 4) {
          await db.cardStatementAdjustments.clear();
          if (parsed.cardStatementAdjustments?.length) {
            await db.cardStatementAdjustments.bulkPut(parsed.cardStatementAdjustments);
          }
        }
        if (parsed.preferences) {
          await db.preferences.put(parsed.preferences);
        }
      },
    );
  }

  async importExcelData(params: {
    transactions: ParsedExcelTransaction[];
    fixedRows: ParsedExcelFixedRow[];
    cardPurchases: (ParsedExcelCardPurchase & { targetCardId: string })[];
    markPastInstallmentsPaid: boolean;
    fixedPaidMode?: FixedImportPaidMode;
  }): Promise<{
    importedTransactions: number;
    importedFixedExpenses: number;
    importedFixedEntries: number;
    importedCardPurchases: number;
    createdCategories: number;
    createdOrigins: number;
  }> {
    const now = new Date().toISOString();
    const today = new Date();
    const currYear = today.getFullYear();
    const currMonth = today.getMonth() + 1;

    const existingCats = await db.categories.toArray();
    const existingOrigins = await db.origins.toArray();
    const existingFixed = await db.fixedExpenses.toArray();
    const existingFixedEntries = await db.fixedEntries.toArray();
    const fixedGroups = await db.fixedGroups.toArray();

    const catByLower = new Map<string, Category>(
      existingCats.filter((c) => !c.deletedAtUtc).map((c) => [c.name.trim().toLowerCase(), c]),
    );
    const originByLower = new Map<string, Origin>(
      existingOrigins.filter((o) => !o.deletedAtUtc).map((o) => [o.name.trim().toLowerCase(), o]),
    );
    const fixedByLower = new Map<string, FixedExpense>(
      existingFixed.filter((f) => !f.deletedAtUtc).map((f) => [f.name.trim().toLowerCase(), f]),
    );
    const entryByKey = new Map<string, FixedEntry>(
      existingFixedEntries
        .filter((e) => !e.deletedAtUtc)
        .map((e) => [`${e.fixedExpenseId}:${e.year}:${e.month}`, e]),
    );

    const newCats: Category[] = [];
    const newOrigins: Origin[] = [];
    const newTxs: Transaction[] = [];
    const newFixedExpenses: FixedExpense[] = [];
    const newFixedEntries: FixedEntry[] = [];
    const newPurchases: CardPurchase[] = [];
    const newInstallments: CardInstallment[] = [];

    let catSort = existingCats.reduce((m, c) => Math.max(m, c.sortOrder), 0);
    let origSort = existingOrigins.reduce((m, o) => Math.max(m, o.sortOrder), 0);

    const resolveCategory = (rawName: string, flow: 'in' | 'out'): string | null => {
      const clean = rawName.trim();
      if (!clean) return null;
      const key = clean.toLowerCase();
      const existing = catByLower.get(key);
      if (existing) return existing.id;
      const created: Category = {
        id: generateId(),
        userId: LOCAL_USER_ID,
        name: clean,
        defaultFlow: flow,
        color: PASTEL_SWATCHES[(catSort++) % PASTEL_SWATCHES.length],
        icon: 'tag',
        sortOrder: catSort,
        archived: false,
        createdAtUtc: now,
        updatedAtUtc: now,
        deletedAtUtc: null,
      };
      catByLower.set(key, created);
      newCats.push(created);
      return created.id;
    };

    const resolveOrigin = (rawName: string, currency: CurrencyCode): string => {
      const clean = rawName.trim() || (currency === 'USD' ? 'BBVA' : 'MercadoPago');
      const key = clean.toLowerCase();
      const existing = originByLower.get(key);
      if (existing) return existing.id;
      const isCash = key.includes('efectivo') || key === 'cash';
      const created: Origin = {
        id: generateId(),
        userId: LOCAL_USER_ID,
        name: clean,
        kind: isCash ? 'cash' : 'digital',
        supportsArs: true,
        supportsUsd: !isCash && currency === 'USD',
        includeInReconciliation: !isCash,
        color: PASTEL_SWATCHES[(origSort++) % PASTEL_SWATCHES.length],
        sortOrder: origSort,
        archived: false,
        createdAtUtc: now,
        updatedAtUtc: now,
        deletedAtUtc: null,
      };
      originByLower.set(key, created);
      newOrigins.push(created);
      return created.id;
    };

    // 1. Transacciones
    for (const raw of params.transactions) {
      const catId = resolveCategory(raw.categoryName, raw.type);
      const origId = resolveOrigin(raw.originName, raw.currency);
      newTxs.push({
        id: generateId(),
        userId: LOCAL_USER_ID,
        date: raw.date,
        type: raw.type,
        description: raw.description,
        categoryId: catId,
        originId: origId,
        destinationOriginId: null,
        currency: raw.currency,
        amountMinorUnits: raw.amountMinorUnits,
        destinationCurrency: null,
        destinationAmountMinorUnits: null,
        groupId: null,
        expectingReimbursement: false,
        notes: `Importado de ${raw.sheetName}`,
        createdAtUtc: now,
        updatedAtUtc: now,
        deletedAtUtc: null,
      });
    }

    // 2. Fijos mensuales
    const defaultFixedGroupId = fixedGroups[0]?.id ?? null;
    for (const row of params.fixedRows) {
      const key = row.name.trim().toLowerCase();
      let fixed = fixedByLower.get(key);
      if (!fixed) {
        const lastAmt = row.monthlyAmounts[row.monthlyAmounts.length - 1]?.amountMinorUnits ?? null;
        fixed = {
          id: generateId(),
          userId: LOCAL_USER_ID,
          name: row.name.trim(),
          groupId: defaultFixedGroupId,
          frequency: 'monthly',
          currency: row.currency,
          paymentMode: 'direct',
          defaultCategoryId: null,
          defaultOriginId: null,
          creditCardId: null,
          dueDay: null,
          defaultAmountMinorUnits: lastAmt,
          notes: `Importado de ${row.sheetName}`,
          active: true,
          createdAtUtc: now,
          updatedAtUtc: now,
          deletedAtUtc: null,
        };
        fixedByLower.set(key, fixed);
        newFixedExpenses.push(fixed);
      }

      const fixedPaidMode = params.fixedPaidMode ?? 'through_current';
      for (const m of row.monthlyAmounts) {
        const eKey = `${fixed.id}:${row.year}:${m.month}`;
        const prev = entryByKey.get(eKey);
        const status = resolveImportedFixedEntryStatus(
          row.year,
          m.month,
          currYear,
          currMonth,
          fixedPaidMode,
        );
        const entry: FixedEntry = {
          id: prev?.id ?? generateId(),
          userId: LOCAL_USER_ID,
          fixedExpenseId: fixed.id,
          year: row.year,
          month: m.month,
          status,
          amountMinorUnits: m.amountMinorUnits,
          linkedTransactionId: prev?.linkedTransactionId ?? null,
          createdAtUtc: prev?.createdAtUtc ?? now,
          updatedAtUtc: now,
          deletedAtUtc: null,
        };
        entryByKey.set(eKey, entry);
        newFixedEntries.push(entry);
      }
    }

    // 3. Compras en tarjeta y cuotas
    let legacyCard: CreditCard | null = null;
    const ensureLegacyCard = async (): Promise<CreditCard> => {
      if (legacyCard) return legacyCard;
      const existingCards = await db.creditCards.toArray();
      const found = existingCards.find(
        (c) => !c.deletedAtUtc && c.name.toLowerCase() === 'tarjeta histórica (legacy)',
      );
      if (found) {
        legacyCard = found;
        return found;
      }
      legacyCard = {
        id: generateId(),
        userId: LOCAL_USER_ID,
        name: 'Tarjeta Histórica (Legacy)',
        color: '#6B7280',
        closingDay: 28,
        dueDay: 10,
        supportsArs: true,
        supportsUsd: true,
        archived: true,
        createdAtUtc: now,
        updatedAtUtc: now,
        deletedAtUtc: null,
      };
      return legacyCard;
    };

    let createdLegacyCard: CreditCard | null = null;
    for (const raw of params.cardPurchases) {
      if (!raw.targetCardId) continue;
      let resolvedCardId = raw.targetCardId;
      if (resolvedCardId === LEGACY_CARD_SENTINEL) {
        const existedBefore = Boolean(
          (await db.creditCards.toArray()).some(
            (c) => !c.deletedAtUtc && c.name.toLowerCase() === 'tarjeta histórica (legacy)',
          ),
        );
        const leg = await ensureLegacyCard();
        resolvedCardId = leg.id;
        if (!existedBefore) createdLegacyCard = leg;
      }

      const purchaseId = generateId();
      newPurchases.push({
        id: purchaseId,
        userId: LOCAL_USER_ID,
        creditCardId: resolvedCardId,
        description: raw.description,
        categoryId: null,
        currency: raw.currency,
        totalAmountMinorUnits: raw.totalAmountMinorUnits,
        installmentsCount: raw.installments.length,
        firstStatementYear: raw.firstStatementYear,
        firstStatementMonth: raw.firstStatementMonth,
        isReimbursable: raw.description.toLowerCase().includes('presto'),
        groupId: null,
        notes: `Importado de ${raw.sheetName}`,
        createdAtUtc: now,
        updatedAtUtc: now,
        deletedAtUtc: null,
      });

      raw.installments.forEach((inst, idx) => {
        const isPast =
          inst.isPaidByColor ||
          (params.markPastInstallmentsPaid &&
            (inst.year < currYear || (inst.year === currYear && inst.month < currMonth)));
        newInstallments.push({
          id: generateId(),
          userId: LOCAL_USER_ID,
          purchaseId,
          statementYear: inst.year,
          statementMonth: inst.month,
          installmentNumber: idx + 1,
          amountMinorUnits: inst.amountMinorUnits,
          status: isPast ? 'paid' : 'pending',
          paymentTransactionId: null,
          createdAtUtc: now,
          updatedAtUtc: now,
          deletedAtUtc: null,
        });
      });
    }

    await db.transaction(
      'rw',
      [
        db.categories,
        db.origins,
        db.creditCards,
        db.transactions,
        db.fixedExpenses,
        db.fixedEntries,
        db.cardPurchases,
        db.cardInstallments,
        db.syncOutbox,
      ],
      async () => {
        if (createdLegacyCard) {
          await db.creditCards.put(createdLegacyCard);
          await this.enqueueMutation('creditCard', createdLegacyCard.id, 'upsert', createdLegacyCard);
        }
        if (newCats.length) {
          await db.categories.bulkPut(newCats);
          for (const c of newCats) await this.enqueueMutation('category', c.id, 'upsert', c);
        }
        if (newOrigins.length) {
          await db.origins.bulkPut(newOrigins);
          for (const o of newOrigins) await this.enqueueMutation('origin', o.id, 'upsert', o);
        }
        if (newTxs.length) {
          await db.transactions.bulkPut(newTxs);
          for (const t of newTxs) await this.enqueueMutation('transaction', t.id, 'upsert', t);
        }
        if (newFixedExpenses.length) {
          await db.fixedExpenses.bulkPut(newFixedExpenses);
          for (const f of newFixedExpenses) {
            await this.enqueueMutation('fixedExpense', f.id, 'upsert', f);
          }
        }
        if (newFixedEntries.length) {
          await db.fixedEntries.bulkPut(newFixedEntries);
          for (const e of newFixedEntries) {
            await this.enqueueMutation('fixedEntry', e.id, 'upsert', e);
          }
        }
        if (newPurchases.length) {
          await db.cardPurchases.bulkPut(newPurchases);
          for (const p of newPurchases) {
            await this.enqueueMutation('cardPurchase', p.id, 'upsert', p);
          }
        }
        if (newInstallments.length) {
          await db.cardInstallments.bulkPut(newInstallments);
          for (const i of newInstallments) {
            await this.enqueueMutation('cardInstallment', i.id, 'upsert', i);
          }
        }
      },
    );

    return {
      importedTransactions: newTxs.length,
      importedFixedExpenses: newFixedExpenses.length,
      importedFixedEntries: newFixedEntries.length,
      importedCardPurchases: newPurchases.length,
      createdCategories: newCats.length,
      createdOrigins: newOrigins.length,
    };
  }

  private async enqueueMutation(
    entityType: SyncEntityType,
    entityId: string,
    operation: 'upsert' | 'delete',
    payload: unknown,
  ): Promise<void> {
    await db.syncOutbox.add({
      clientMutationId: generateId(),
      entityType,
      entityId,
      operation,
      payloadJson: JSON.stringify(payload),
      createdAtUtc: new Date().toISOString(),
    });
  }
}
