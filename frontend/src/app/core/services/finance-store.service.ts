import { computed, inject, Injectable, signal } from '@angular/core';
import { liveQuery } from 'dexie';
import { db, ensureSeeded } from '../db/gastos-db';
import {
  type AppPreferences,
  type BackupPayload,
  type Category,
  type CategoryFlow,
  type CreditCard,
  type CurrencyCode,
  firstDayOfNextMonth,
  generateId,
  LOCAL_USER_ID,
  type Origin,
  type OriginKind,
  type Reconciliation,
  type ReconciliationItem,
  type Transaction,
  type TransactionType,
} from '../models/finance.models';
import { ExchangeRateService } from './exchange-rate.service';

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
  supportsArs: boolean;
  supportsUsd: boolean;
}

@Injectable({ providedIn: 'root' })
export class FinanceStoreService {
  private readonly fx = inject(ExchangeRateService);

  readonly ready = signal<boolean>(false);
  readonly origins = signal<Origin[]>([]);
  readonly categories = signal<Category[]>([]);
  readonly creditCards = signal<CreditCard[]>([]);
  readonly transactions = signal<Transaction[]>([]);
  readonly reconciliations = signal<Reconciliation[]>([]);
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
    liveQuery(() => db.preferences.get('singleton')).subscribe((p) => {
      if (p) this.preferences.set(p);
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
      groupId: existing?.groupId ?? null,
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
    const record: CreditCard = {
      id: existing?.id ?? generateId(),
      userId: LOCAL_USER_ID,
      name: input.name.trim(),
      color: input.color,
      closingDay: Math.min(31, Math.max(1, input.closingDay)),
      dueDay: Math.min(31, Math.max(1, input.dueDay)),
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
      version: 1,
      exportedAtUtc: new Date().toISOString(),
      origins: await db.origins.toArray(),
      categories: await db.categories.toArray(),
      creditCards: await db.creditCards.toArray(),
      transactions: await db.transactions.toArray(),
      reconciliations: await db.reconciliations.toArray(),
      preferences: (await db.preferences.get('singleton')) ?? null,
    };
    return JSON.stringify(payload, null, 2);
  }

  async importBackupJson(rawJson: string): Promise<void> {
    const parsed = JSON.parse(rawJson) as BackupPayload;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.transactions)) {
      throw new Error('Formato de backup JSON inválido.');
    }

    await db.transaction(
      'rw',
      [db.origins, db.categories, db.creditCards, db.transactions, db.reconciliations, db.preferences],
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
        if (parsed.preferences) {
          await db.preferences.put(parsed.preferences);
        }
      },
    );
  }

  private async enqueueMutation(
    entityType: 'origin' | 'category' | 'creditCard' | 'transaction' | 'reconciliation',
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
