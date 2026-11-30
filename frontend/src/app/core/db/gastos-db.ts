import Dexie, { type Table } from 'dexie';
import {
  type AppPreferences,
  type CardInstallment,
  type CardPurchase,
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
  type SyncOutboxItem,
  type Transaction,
} from '../models/finance.models';

export class GastosLocalDb extends Dexie {
  origins!: Table<Origin, string>;
  categories!: Table<Category, string>;
  creditCards!: Table<CreditCard, string>;
  transactions!: Table<Transaction, string>;
  reconciliations!: Table<Reconciliation, string>;
  cardPurchases!: Table<CardPurchase, string>;
  cardInstallments!: Table<CardInstallment, string>;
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
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Tarjeta MercadoPago', color: '#2E5288', closingDay: 5, dueDay: 10, supportsArs: true, supportsUsd: true, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
    { id: generateId(), userId: LOCAL_USER_ID, name: 'Tarjeta BBVA', color: '#9E4735', closingDay: 28, dueDay: 7, supportsArs: true, supportsUsd: true, archived: false, createdAtUtc: now, updatedAtUtc: now, deletedAtUtc: null },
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
