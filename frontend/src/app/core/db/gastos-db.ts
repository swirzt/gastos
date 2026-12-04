import Dexie, { type Table } from 'dexie';
import {
  type AppPreferences,
  type CardInstallment,
  type CardPurchase,
  type CardStatementAdjustment,
  type Category,
  type CreditCard,
  type ExchangeRateEntry,
  type ExpenseGroup,
  type FixedEntry,
  type FixedExpense,
  type FixedGroup,
  generateId,
  LOCAL_USER_ID,
  type Origin,
  type Reconciliation,
  type ReimbursementLink,
  type SyncEntityType,
  type SyncOutboxItem,
  type Transaction,
} from '../models/finance.models';
import { buildCatalogDedupPlan, countCatalogReferences } from '../utils/catalog-dedup';

export class GastosLocalDb extends Dexie {
  origins!: Table<Origin, string>;
  categories!: Table<Category, string>;
  creditCards!: Table<CreditCard, string>;
  transactions!: Table<Transaction, string>;
  reconciliations!: Table<Reconciliation, string>;
  cardPurchases!: Table<CardPurchase, string>;
  cardInstallments!: Table<CardInstallment, string>;
  cardStatementAdjustments!: Table<CardStatementAdjustment, string>;
  fixedGroups!: Table<FixedGroup, string>;
  fixedExpenses!: Table<FixedExpense, string>;
  fixedEntries!: Table<FixedEntry, string>;
  expenseGroups!: Table<ExpenseGroup, string>;
  reimbursementLinks!: Table<ReimbursementLink, string>;
  exchangeRates!: Table<ExchangeRateEntry, string>;
  preferences!: Table<AppPreferences, string>;
  syncOutbox!: Table<SyncOutboxItem, number>;

  constructor() {
    super('gastos-local-db');
    this.version(1).stores({
      origins: 'id, userId, kind, archived, sortOrder, updatedAtUtc',
      categories: 'id, userId, defaultFlow, archived, sortOrder, updatedAtUtc',
      creditCards: 'id, userId, archived, updatedAtUtc',
      transactions: 'id, userId, date, type, currency, categoryId, originId, groupId, updatedAtUtc',
      reconciliations: 'id, userId, date, isMonthClose, updatedAtUtc',
      exchangeRates: 'rateType, expiresAtUtc',
      preferences: 'id',
      syncOutbox: '++id, clientMutationId, entityType, entityId, createdAtUtc',
    });

    this.version(2).stores({
      origins: 'id, userId, kind, archived, sortOrder, updatedAtUtc',
      categories: 'id, userId, defaultFlow, archived, sortOrder, updatedAtUtc',
      creditCards: 'id, userId, archived, updatedAtUtc',
      transactions: 'id, userId, date, type, currency, categoryId, originId, groupId, updatedAtUtc',
      reconciliations: 'id, userId, date, isMonthClose, updatedAtUtc',
      cardPurchases:
        'id, userId, creditCardId, categoryId, currency, firstStatementYear, firstStatementMonth, updatedAtUtc',
      cardInstallments:
        'id, userId, purchaseId, [statementYear+statementMonth], status, paymentTransactionId, updatedAtUtc',
      fixedGroups: 'id, userId, sortOrder, updatedAtUtc',
      fixedExpenses: 'id, userId, groupId, frequency, paymentMode, creditCardId, active, updatedAtUtc',
      fixedEntries: 'id, userId, fixedExpenseId, [year+month], status, linkedTransactionId, updatedAtUtc',
      exchangeRates: 'rateType, expiresAtUtc',
      preferences: 'id',
      syncOutbox: '++id, clientMutationId, entityType, entityId, createdAtUtc',
    });

    this.version(3).stores({
      origins: 'id, userId, kind, archived, sortOrder, updatedAtUtc',
      categories: 'id, userId, defaultFlow, archived, sortOrder, updatedAtUtc',
      creditCards: 'id, userId, archived, updatedAtUtc',
      transactions: 'id, userId, date, type, currency, categoryId, originId, groupId, updatedAtUtc',
      reconciliations: 'id, userId, date, isMonthClose, updatedAtUtc',
      cardPurchases:
        'id, userId, creditCardId, categoryId, currency, firstStatementYear, firstStatementMonth, updatedAtUtc',
      cardInstallments:
        'id, userId, purchaseId, [statementYear+statementMonth], status, paymentTransactionId, updatedAtUtc',
      fixedGroups: 'id, userId, sortOrder, updatedAtUtc',
      fixedExpenses: 'id, userId, groupId, frequency, paymentMode, creditCardId, active, updatedAtUtc',
      fixedEntries: 'id, userId, fixedExpenseId, [year+month], status, linkedTransactionId, updatedAtUtc',
      expenseGroups: 'id, userId, date, status, updatedAtUtc',
      reimbursementLinks:
        'id, userId, reimbursementTransactionId, targetTransactionId, targetCardInstallmentId, targetGroupId, updatedAtUtc',
      exchangeRates: 'rateType, expiresAtUtc',
      preferences: 'id',
      syncOutbox: '++id, clientMutationId, entityType, entityId, createdAtUtc',
    });

    this.version(4).stores({
      origins: 'id, userId, kind, archived, sortOrder, updatedAtUtc',
      categories: 'id, userId, defaultFlow, archived, sortOrder, updatedAtUtc',
      creditCards: 'id, userId, archived, updatedAtUtc',
      transactions: 'id, userId, date, type, currency, categoryId, originId, groupId, updatedAtUtc',
      reconciliations: 'id, userId, date, isMonthClose, updatedAtUtc',
      cardPurchases:
        'id, userId, creditCardId, categoryId, currency, firstStatementYear, firstStatementMonth, updatedAtUtc',
      cardInstallments:
        'id, userId, purchaseId, [statementYear+statementMonth], status, paymentTransactionId, updatedAtUtc',
      cardStatementAdjustments:
        'id, userId, creditCardId, [statementYear+statementMonth], status, paymentTransactionId, sourceAdjustmentId, updatedAtUtc',
      fixedGroups: 'id, userId, sortOrder, updatedAtUtc',
      fixedExpenses: 'id, userId, groupId, frequency, paymentMode, creditCardId, active, updatedAtUtc',
      fixedEntries: 'id, userId, fixedExpenseId, [year+month], status, linkedTransactionId, updatedAtUtc',
      expenseGroups: 'id, userId, date, status, updatedAtUtc',
      reimbursementLinks:
        'id, userId, reimbursementTransactionId, targetTransactionId, targetCardInstallmentId, targetGroupId, updatedAtUtc',
      exchangeRates: 'rateType, expiresAtUtc',
      preferences: 'id',
      syncOutbox: '++id, clientMutationId, entityType, entityId, createdAtUtc',
    });
  }
}

export const db = new GastosLocalDb();

async function ensureDefaultFixedGroups(): Promise<void> {
  const existingGroups = await db.fixedGroups.count();
  if (existingGroups > 0) return;
  const now = new Date().toISOString();
  const defaultGroups: FixedGroup[] = [
    {
      id: generateId(),
      userId: LOCAL_USER_ID,
      name: 'Servicios / Vivienda',
      color: '#4357A6',
      sortOrder: 1,
      createdAtUtc: now,
      updatedAtUtc: now,
      deletedAtUtc: null,
    },
    {
      id: generateId(),
      userId: LOCAL_USER_ID,
      name: 'Impuestos',
      color: '#9A5E18',
      sortOrder: 2,
      createdAtUtc: now,
      updatedAtUtc: now,
      deletedAtUtc: null,
    },
    {
      id: generateId(),
      userId: LOCAL_USER_ID,
      name: 'Suscripciones / Tarjeta',
      color: '#9E4735',
      sortOrder: 3,
      createdAtUtc: now,
      updatedAtUtc: now,
      deletedAtUtc: null,
    },
  ];
  await db.fixedGroups.bulkPut(defaultGroups);
}

export async function ensureSeeded(): Promise<void> {
  const existingOrigins = await db.origins.count();
  if (existingOrigins > 0) {
    const prefs = await db.preferences.get('singleton');
    if (!prefs) {
      await db.preferences.put({
        id: 'singleton',
        preferredDollarRate: 'bolsa',
        manualDollarOverride: null,
        strictWalletMode: false,
        defaultFciOriginId: null,
        updatedAtUtc: new Date().toISOString(),
      });
    }
    await ensureDefaultFixedGroups();
    await deduplicateLocalCatalogs();
    return;
  }

  const now = new Date().toISOString();

  const defaultOrigins: Origin[] = [
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Efectivo', kind: 'cash', supportsArs: true, supportsUsd: false, includeInReconciliation: false, color: '#1C5C3A', sortOrder: 1, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'MercadoPago', kind: 'digital', supportsArs: true, supportsUsd: false, includeInReconciliation: true, color: '#23437D', sortOrder: 2, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'BBVA', kind: 'bank', supportsArs: true, supportsUsd: true, includeInReconciliation: true, color: '#2E5288', sortOrder: 3, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'NaranjaX', kind: 'digital', supportsArs: true, supportsUsd: false, includeInReconciliation: true, color: '#9A5E18', sortOrder: 4, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Carrefour', kind: 'digital', supportsArs: true, supportsUsd: false, includeInReconciliation: true, color: '#4357A6', sortOrder: 5, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Cuenta DNI', kind: 'bank', supportsArs: true, supportsUsd: false, includeInReconciliation: true, color: '#256D49', sortOrder: 6, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Uala', kind: 'digital', supportsArs: true, supportsUsd: false, includeInReconciliation: true, color: '#9E4735', sortOrder: 7, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Claro Pay', kind: 'digital', supportsArs: true, supportsUsd: false, includeInReconciliation: false, color: '#B84242', sortOrder: 8, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'PersonalPay', kind: 'digital', supportsArs: true, supportsUsd: false, includeInReconciliation: false, color: '#54418C', sortOrder: 9, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Brubank', kind: 'bank', supportsArs: true, supportsUsd: true, includeInReconciliation: false, color: '#6B5B7B', sortOrder: 10, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Astropay', kind: 'digital', supportsArs: true, supportsUsd: true, includeInReconciliation: false, color: '#175D57', sortOrder: 11, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Otros', kind: 'digital', supportsArs: true, supportsUsd: true, includeInReconciliation: false, color: '#4E6E75', sortOrder: 12, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
  ];

  const defaultCategories: Category[] = [
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Comida', defaultFlow: 'out', color: '#9A5E18', icon: 'utensils', sortOrder: 1, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Auto/Combustible', defaultFlow: 'out', color: '#23437D', icon: 'car', sortOrder: 2, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Depto', defaultFlow: 'out', color: '#4357A6', icon: 'home', sortOrder: 3, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Boludes', defaultFlow: 'out', color: '#54418C', icon: 'sparkles', sortOrder: 4, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Actividad', defaultFlow: 'out', color: '#175D57', icon: 'activity', sortOrder: 5, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Compra', defaultFlow: 'out', color: '#6B5B7B', icon: 'bag', sortOrder: 6, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Regalo', defaultFlow: 'out', color: '#9E4735', icon: 'gift', sortOrder: 7, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Impuestos/Servicios', defaultFlow: 'out', color: '#B84242', icon: 'receipt', sortOrder: 8, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Tarjeta Credito', defaultFlow: 'out', color: '#9E4735', icon: 'card', sortOrder: 9, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Inversion', defaultFlow: 'both', color: '#256D49', icon: 'trending', sortOrder: 10, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Ingreso', defaultFlow: 'in', color: '#256D49', icon: 'arrow-down', sortOrder: 11, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Devolucion', defaultFlow: 'in', color: '#175D57', icon: 'undo', sortOrder: 12, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Transporte', defaultFlow: 'out', color: '#4E6E75', icon: 'bus', sortOrder: 13, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Viaje', defaultFlow: 'out', color: '#2E5288', icon: 'plane', sortOrder: 14, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Mascota', defaultFlow: 'out', color: '#9A5E18', icon: 'heart', sortOrder: 15, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Obra casa', defaultFlow: 'out', color: '#6B5B7B', icon: 'wrench', sortOrder: 16, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
  ];

  const defaultCards: CreditCard[] = [
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Tarjeta MercadoPago', color: '#2E5288', closingDay: 5, dueDay: 10, arsTaxRatePct: 1, supportsArs: true, supportsUsd: true, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Tarjeta BBVA', color: '#9E4735', closingDay: 28, dueDay: 7, arsTaxRatePct: 1, supportsArs: true, supportsUsd: true, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
  ];

  const mpOrigin = defaultOrigins.find((o) => o.name === 'MercadoPago');

  await db.transaction(
    'rw',
    [db.origins, db.categories, db.creditCards, db.preferences],
    async () => {
      await db.origins.bulkPut(defaultOrigins);
      await db.categories.bulkPut(defaultCategories);
      await db.creditCards.bulkPut(defaultCards);
      await db.preferences.put({
        id: 'singleton',
        preferredDollarRate: 'bolsa',
        manualDollarOverride: null,
        strictWalletMode: false,
        defaultFciOriginId: mpOrigin?.id ?? null,
        updatedAtUtc: now,
      });
    },
  );
  await ensureDefaultFixedGroups();
}

/**
 * Deduplica automáticamente catálogos (Orígenes/Billeteras, Categorías, Tarjetas y Grupos de Fijos)
 * que se hayan duplicado al sincronizar dos dispositivos con seeds locales distintos.
 * Re-apunta cualquier foreign key al registro canónico y limpia los duplicados.
 */
export async function deduplicateLocalCatalogs(enqueueRemoteDeletes = true): Promise<number> {
  const [origins, categories, creditCards, fixedGroups, transactions, reconciliations, cardPurchases, cardStatementAdjustments, fixedExpenses, prefs] =
    await Promise.all([
      db.origins.toArray(),
      db.categories.toArray(),
      db.creditCards.toArray(),
      db.fixedGroups.toArray(),
      db.transactions.toArray(),
      db.reconciliations.toArray(),
      db.cardPurchases.toArray(),
      db.cardStatementAdjustments.toArray(),
      db.fixedExpenses.toArray(),
      db.preferences.get('singleton'),
    ]);

  const refs = countCatalogReferences({
    transactions,
    reconciliations,
    cardPurchases,
    cardStatementAdjustments,
    fixedExpenses,
  });

  const originPlan = buildCatalogDedupPlan(origins, refs.originRefs);
  const categoryPlan = buildCatalogDedupPlan(categories, refs.categoryRefs);
  const cardPlan = buildCatalogDedupPlan(creditCards, refs.cardRefs);
  const fixedGroupPlan = buildCatalogDedupPlan(fixedGroups, refs.fixedGroupRefs);

  const totalDuplicates =
    originPlan.duplicates.length +
    categoryPlan.duplicates.length +
    cardPlan.duplicates.length +
    fixedGroupPlan.duplicates.length;

  if (totalDuplicates === 0) return 0;

  const now = new Date().toISOString();
  const outboxToAdd: SyncOutboxItem[] = [];
  const queue = (entityType: SyncEntityType, entityId: string, operation: 'upsert' | 'delete', payload: unknown) => {
    if (!enqueueRemoteDeletes) return;
    outboxToAdd.push({
      clientMutationId: generateId(),
      entityType,
      entityId,
      operation,
      payloadJson: JSON.stringify(payload),
      createdAtUtc: now,
    });
  };

  await db.transaction(
    'rw',
    [
      db.origins,
      db.categories,
      db.creditCards,
      db.fixedGroups,
      db.transactions,
      db.reconciliations,
      db.cardPurchases,
      db.cardStatementAdjustments,
      db.fixedExpenses,
      db.preferences,
      db.syncOutbox,
    ],
    async () => {
      // 1. Re-apuntar transacciones
      for (const tx of transactions) {
        if (tx.deletedAtUtc) continue;
        const nextOrigin = originPlan.remap.get(tx.originId) ?? tx.originId;
        const nextDest = tx.destinationOriginId
          ? (originPlan.remap.get(tx.destinationOriginId) ?? tx.destinationOriginId)
          : null;
        const nextCat = tx.categoryId
          ? (categoryPlan.remap.get(tx.categoryId) ?? tx.categoryId)
          : null;
        if (nextOrigin !== tx.originId || nextDest !== tx.destinationOriginId || nextCat !== tx.categoryId) {
          const updated = { ...tx, originId: nextOrigin, destinationOriginId: nextDest, categoryId: nextCat, updatedAtUtc: now };
          await db.transactions.put(updated);
          queue('transaction', updated.id, 'upsert', updated);
        }
      }

      // 2. Re-apuntar items de arqueo
      if (originPlan.remap.size > 0) {
        for (const rec of reconciliations) {
          if (rec.deletedAtUtc || !rec.items?.length) continue;
          let changed = false;
          const mergedItems = new Map<string, number>();
          for (const item of rec.items) {
            const mappedId = originPlan.remap.get(item.originId) ?? item.originId;
            if (mappedId !== item.originId) changed = true;
            mergedItems.set(mappedId, (mergedItems.get(mappedId) ?? 0) + item.actualAmountMinorUnits);
          }
          if (changed) {
            const updated = {
              ...rec,
              items: [...mergedItems.entries()].map(([originId, actualAmountMinorUnits]) => ({
                originId,
                actualAmountMinorUnits,
              })),
              updatedAtUtc: now,
            };
            await db.reconciliations.put(updated);
            queue('reconciliation', updated.id, 'upsert', updated);
          }
        }
      }

      // 3. Re-apuntar compras en tarjeta y ajustes de resumen
      for (const p of cardPurchases) {
        if (p.deletedAtUtc) continue;
        const nextCard = cardPlan.remap.get(p.creditCardId) ?? p.creditCardId;
        const nextCat = p.categoryId ? (categoryPlan.remap.get(p.categoryId) ?? p.categoryId) : null;
        if (nextCard !== p.creditCardId || nextCat !== p.categoryId) {
          const updated = { ...p, creditCardId: nextCard, categoryId: nextCat, updatedAtUtc: now };
          await db.cardPurchases.put(updated);
          queue('cardPurchase', updated.id, 'upsert', updated);
        }
      }
      for (const adj of cardStatementAdjustments) {
        if (adj.deletedAtUtc) continue;
        const nextCard = cardPlan.remap.get(adj.creditCardId) ?? adj.creditCardId;
        if (nextCard !== adj.creditCardId) {
          const updated = { ...adj, creditCardId: nextCard, updatedAtUtc: now };
          await db.cardStatementAdjustments.put(updated);
          queue('cardStatementAdjustment', updated.id, 'upsert', updated);
        }
      }

      // 4. Re-apuntar gastos fijos
      for (const f of fixedExpenses) {
        if (f.deletedAtUtc) continue;
        const nextGrp = f.groupId ? (fixedGroupPlan.remap.get(f.groupId) ?? f.groupId) : null;
        const nextCat = f.defaultCategoryId ? (categoryPlan.remap.get(f.defaultCategoryId) ?? f.defaultCategoryId) : null;
        const nextOrig = f.defaultOriginId ? (originPlan.remap.get(f.defaultOriginId) ?? f.defaultOriginId) : null;
        const nextCard = f.creditCardId ? (cardPlan.remap.get(f.creditCardId) ?? f.creditCardId) : null;
        if (
          nextGrp !== f.groupId ||
          nextCat !== f.defaultCategoryId ||
          nextOrig !== f.defaultOriginId ||
          nextCard !== f.creditCardId
        ) {
          const updated = {
            ...f,
            groupId: nextGrp,
            defaultCategoryId: nextCat,
            defaultOriginId: nextOrig,
            creditCardId: nextCard,
            updatedAtUtc: now,
          };
          await db.fixedExpenses.put(updated);
          queue('fixedExpense', updated.id, 'upsert', updated);
        }
      }

      // 5. Re-apuntar defaultFciOriginId en preferencias
      if (prefs?.defaultFciOriginId && originPlan.remap.has(prefs.defaultFciOriginId)) {
        await db.preferences.put({
          ...prefs,
          defaultFciOriginId: originPlan.remap.get(prefs.defaultFciOriginId) ?? null,
          updatedAtUtc: now,
        });
      }

      // 6. Eliminar o soft-delete los duplicados
      const cleanDuplicates = async <T extends { id: string; userId: string }>(
        table: Table<T, string>,
        entityType: SyncEntityType,
        dups: T[],
      ) => {
        for (const d of dups) {
          if (d.userId === LOCAL_USER_ID) {
            // Seed local sin sincronizar: borrar directo sin ensuciar el servidor
            await table.delete(d.id);
          } else {
            const deleted = { ...d, deletedAtUtc: now, updatedAtUtc: now };
            await table.put(deleted);
            queue(entityType, d.id, 'delete', deleted);
          }
        }
      };

      await cleanDuplicates(db.origins, 'origin', originPlan.duplicates);
      await cleanDuplicates(db.categories, 'category', categoryPlan.duplicates);
      await cleanDuplicates(db.creditCards, 'creditCard', cardPlan.duplicates);
      await cleanDuplicates(db.fixedGroups, 'fixedGroup', fixedGroupPlan.duplicates);

      if (outboxToAdd.length > 0) {
        await db.syncOutbox.bulkAdd(outboxToAdd);
      }
    },
  );

  return totalDuplicates;
}
