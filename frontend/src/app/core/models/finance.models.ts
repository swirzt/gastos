export type OriginKind = 'cash' | 'digital' | 'bank';
export type CurrencyCode = 'ARS' | 'USD';
export type CategoryFlow = 'in' | 'out' | 'both';
export type TransactionType = 'in' | 'out' | 'transfer' | 'exchange';
export type ExchangeRateType = 'oficial' | 'bolsa' | 'tarjeta' | 'blue' | 'cripto';
export type ThemeMode = 'light' | 'dark' | 'system';

export type CardInstallmentStatus = 'pending' | 'paid';
export type CardStatementAdjustmentKind =
  | 'tax'
  | 'usd_tax_refundable'
  | 'credit'
  | 'minor_untracked';
export type CardStatementAdjustmentStatus = 'pending' | 'paid';
export type FixedFrequency = 'monthly' | 'annual';
export type FixedPaymentMode = 'direct' | 'credit_card';
export type FixedEntryStatus = 'paid' | 'pending' | 'na' | 'deferred';
export type ExpenseGroupStatus = 'open' | 'settled';

export interface BaseEntity {
  id: string;
  userId: string;
  createdAtUtc: string;
  updatedAtUtc: string;
  deletedAtUtc: string | null;
}

export interface Origin extends BaseEntity {
  name: string;
  kind: OriginKind;
  supportsArs: boolean;
  /** USD es siempre digital o bancario; nunca efectivo físico. */
  supportsUsd: boolean;
  includeInReconciliation: boolean;
  color: string;
  sortOrder: number;
  archived: boolean;
}

export interface Category extends BaseEntity {
  name: string;
  defaultFlow: CategoryFlow;
  color: string;
  icon: string;
  sortOrder: number;
  archived: boolean;
}

export interface CreditCardStatementDates {
  closingDay: number;
  dueDay: number;
}

export const DEFAULT_CARD_ARS_TAX_RATE_PCT = 1;

export interface CreditCard extends BaseEntity {
  name: string;
  color: string;
  closingDay: number;
  dueDay: number;
  /** Overrides opcionales por mes ('YYYY-MM') para cierres y vencimientos variables. */
  statementDateOverrides?: Record<string, CreditCardStatementDates>;
  /** Porcentaje estimado de impuestos/sellos sobre consumos en ARS (undefined/null => 1% por defecto). */
  arsTaxRatePct?: number | null;
  supportsArs: boolean;
  supportsUsd: boolean;
  archived: boolean;
}

export function getCardArsTaxRatePct(card: CreditCard): number {
  const raw = card.arsTaxRatePct;
  if (raw === null || raw === undefined || !Number.isFinite(raw)) {
    return DEFAULT_CARD_ARS_TAX_RATE_PCT;
  }
  return Math.max(0, Math.min(100, raw));
}

export function getCardDatesForMonth(
  card: CreditCard,
  year: number,
  month1To12: number,
): { closingDay: number; dueDay: number; isOverride: boolean } {
  const key = `${year}-${String(month1To12).padStart(2, '0')}`;
  const ov = card.statementDateOverrides?.[key];
  if (ov) {
    return { closingDay: ov.closingDay, dueDay: ov.dueDay, isOverride: true };
  }
  return { closingDay: card.closingDay, dueDay: card.dueDay, isOverride: false };
}

export interface Transaction extends BaseEntity {
  /** YYYY-MM-DD */
  date: string;
  type: TransactionType;
  description: string;
  categoryId: string | null;
  originId: string;
  destinationOriginId: string | null;
  currency: CurrencyCode;
  /** Monto en centavos (entero) para exactitud financiera. */
  amountMinorUnits: number;
  destinationCurrency: CurrencyCode | null;
  destinationAmountMinorUnits: number | null;
  groupId: string | null;
  expectingReimbursement: boolean;
  notes: string | null;
}

export interface ReconciliationItem {
  originId: string;
  actualAmountMinorUnits: number;
}

export interface Reconciliation extends BaseEntity {
  /** YYYY-MM-DD */
  date: string;
  expectedDigitalMinorUnits: number;
  actualDigitalMinorUnits: number;
  driftMinorUnits: number;
  isMonthClose: boolean;
  fciTransactionId: string | null;
  items: ReconciliationItem[];
}

export interface ExchangeRateEntry {
  rateType: ExchangeRateType;
  label: string;
  buy: number;
  sell: number;
  source: string;
  fetchedAtUtc: string;
  expiresAtUtc: string;
}

export interface AppPreferences {
  id: 'singleton';
  preferredDollarRate: ExchangeRateType;
  manualDollarOverride: number | null;
  strictWalletMode: boolean;
  defaultFciOriginId: string | null;
  updatedAtUtc: string;
}

export interface CardPurchase extends BaseEntity {
  creditCardId: string;
  description: string;
  categoryId: string | null;
  currency: CurrencyCode;
  totalAmountMinorUnits: number;
  installmentsCount: number;
  firstStatementYear: number;
  firstStatementMonth: number;
  isReimbursable: boolean;
  groupId: string | null;
  notes: string | null;
}

export interface CardInstallment extends BaseEntity {
  purchaseId: string;
  statementYear: number;
  statementMonth: number;
  installmentNumber: number;
  amountMinorUnits: number;
  status: CardInstallmentStatus;
  paymentTransactionId: string | null;
}

export interface CardStatementAdjustment extends BaseEntity {
  creditCardId: string;
  statementYear: number;
  statementMonth: number;
  kind: CardStatementAdjustmentKind;
  description: string;
  currency: CurrencyCode;
  /** Con signo en centavos: positivo suma al resumen, negativo resta (reintegro / crédito). */
  amountMinorUnits: number;
  status: CardStatementAdjustmentStatus;
  paymentTransactionId: string | null;
  /** ID del ajuste origen si este reintegro fue generado automáticamente (ej. percepción USD del mes anterior). */
  sourceAdjustmentId: string | null;
  notes: string | null;
}

export interface FixedGroup extends BaseEntity {
  name: string;
  color: string;
  sortOrder: number;
}

export interface FixedExpense extends BaseEntity {
  name: string;
  groupId: string | null;
  frequency: FixedFrequency;
  currency: CurrencyCode;
  paymentMode: FixedPaymentMode;
  defaultCategoryId: string | null;
  defaultOriginId: string | null;
  creditCardId: string | null;
  dueDay: number | null;
  defaultAmountMinorUnits: number | null;
  notes: string | null;
  active: boolean;
}

export interface FixedEntry extends BaseEntity {
  fixedExpenseId: string;
  year: number;
  /** 1..12 para mensuales, 0 para gastos anuales. */
  month: number;
  status: FixedEntryStatus;
  amountMinorUnits: number | null;
  linkedTransactionId: string | null;
}

export interface ExpenseGroup extends BaseEntity {
  name: string;
  /** YYYY-MM-DD */
  date: string;
  status: ExpenseGroupStatus;
  expectedReimbursementMinorUnits: number | null;
  notes: string | null;
}

export interface ReimbursementLink extends BaseEntity {
  reimbursementTransactionId: string;
  targetTransactionId: string | null;
  targetCardInstallmentId: string | null;
  targetGroupId: string | null;
  allocatedAmountMinorUnits: number;
  personName: string | null;
}

export type SyncEntityType =
  | 'origin'
  | 'category'
  | 'creditCard'
  | 'transaction'
  | 'reconciliation'
  | 'cardPurchase'
  | 'cardInstallment'
  | 'cardStatementAdjustment'
  | 'fixedGroup'
  | 'fixedExpense'
  | 'fixedEntry'
  | 'expenseGroup'
  | 'reimbursementLink';

export interface SyncOutboxItem {
  id?: number;
  clientMutationId: string;
  entityType: SyncEntityType;
  entityId: string;
  operation: 'upsert' | 'delete';
  payloadJson: string;
  createdAtUtc: string;
}

export interface BackupPayload {
  version: number;
  exportedAtUtc: string;
  origins: Origin[];
  categories: Category[];
  creditCards: CreditCard[];
  transactions: Transaction[];
  reconciliations: Reconciliation[];
  cardPurchases?: CardPurchase[];
  cardInstallments?: CardInstallment[];
  cardStatementAdjustments?: CardStatementAdjustment[];
  fixedGroups?: FixedGroup[];
  fixedExpenses?: FixedExpense[];
  fixedEntries?: FixedEntry[];
  expenseGroups?: ExpenseGroup[];
  reimbursementLinks?: ReimbursementLink[];
  preferences: AppPreferences | null;
}

export const LOCAL_USER_ID = '00000000-0000-0000-0000-000000000001';

export const PASTEL_SWATCHES = [
  '#4357A6', // Índigo sobrio
  '#256D49', // Verde salvia oscuro
  '#175D57', // Teal sobrio
  '#23437D', // Azul pizarra
  '#54418C', // Lavanda profunda
  '#9E4735', // Terracota
  '#9A5E18', // Ámbar tostado
  '#B84242', // Coral apagado
  '#6B5B7B', // Ciruela suave
  '#4E6E75', // Petróleo suave
];

export function toMinorUnits(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100);
}

export function fromMinorUnits(minorUnits: number): number {
  return minorUnits / 100;
}

/** Convierte el valor de un input numérico a `number | null` para que borrar el campo deje el placeholder visible en vez de insertar un 0. */
export function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

export function formatMoney(
  minorUnits: number,
  currency: CurrencyCode = 'ARS',
  showSign = false,
): string {
  const abs = Math.abs(minorUnits) / 100;
  const formatted = new Intl.NumberFormat('es-AR', {
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(abs);

  const prefix = currency === 'USD' ? 'US$ ' : '$ ';
  if (minorUnits < 0) return `-${prefix}${formatted}`;
  if (showSign && minorUnits > 0) return `+${prefix}${formatted}`;
  return `${prefix}${formatted}`;
}

export function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function firstDayOfNextMonth(isoDate: string): string {
  const [yStr, mStr] = isoDate.split('-');
  const year = Number(yStr);
  const month = Number(mStr); // 1..12
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}-01`;
}

export function formatMonthLabel(year: number, month1To12: number): string {
  const d = new Date(year, month1To12 - 1, 1);
  const label = new Intl.DateTimeFormat('es-AR', {
    month: 'long',
    year: 'numeric',
  }).format(d);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export const SHORT_MONTH_NAMES = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
] as const;

export function formatShortMonthYear(year: number, month1To12: number): string {
  const m = SHORT_MONTH_NAMES[month1To12 - 1] ?? String(month1To12);
  return `${m} ${String(year).slice(-2)}`;
}

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
