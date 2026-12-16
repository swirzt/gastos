import { describe, expect, it } from 'vitest';
import {
  type Category,
  LOCAL_USER_ID,
  type Origin,
  type Transaction,
} from '../../core/models/finance.models';
import { resolveTransactionRowVisual, sanitizeHexColor } from './transaction-row.component';

const NOW = '2026-12-15T12:00:00.000Z';

function makeCategory(overrides: Partial<Category> = {}): Category {
  return {
    id: 'cat-food',
    userId: LOCAL_USER_ID,
    name: 'Comida',
    defaultFlow: 'out',
    color: '#9A5E18',
    icon: 'utensils',
    sortOrder: 1,
    archived: false,
    createdAtUtc: NOW,
    updatedAtUtc: NOW,
    deletedAtUtc: null,
    ...overrides,
  };
}

function makeOrigin(overrides: Partial<Origin> = {}): Origin {
  return {
    id: 'orig-mp',
    userId: LOCAL_USER_ID,
    name: 'MercadoPago',
    kind: 'digital',
    supportsArs: true,
    supportsUsd: false,
    includeInReconciliation: true,
    color: '#23437D',
    sortOrder: 1,
    archived: false,
    createdAtUtc: NOW,
    updatedAtUtc: NOW,
    deletedAtUtc: null,
    ...overrides,
  };
}

function makeTx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 'tx-1',
    userId: LOCAL_USER_ID,
    date: '2026-12-15',
    type: 'out',
    description: 'Almuerzo',
    categoryId: 'cat-food',
    originId: 'orig-mp',
    destinationOriginId: null,
    currency: 'ARS',
    amountMinorUnits: 1250000,
    destinationCurrency: null,
    destinationAmountMinorUnits: null,
    groupId: null,
    expectingReimbursement: false,
    notes: null,
    createdAtUtc: NOW,
    updatedAtUtc: NOW,
    deletedAtUtc: null,
    ...overrides,
  };
}

describe('resolveTransactionRowVisual', () => {
  const categories = new Map<string, Category>([
    ['cat-food', makeCategory()],
    ['cat-income', makeCategory({ id: 'cat-income', name: 'Sueldo', defaultFlow: 'in', color: '#256D49' })],
    ['cat-invalid', makeCategory({ id: 'cat-invalid', name: 'Rara', color: 'not-a-color' })],
  ]);

  const origins = new Map<string, Origin>([
    ['orig-mp', makeOrigin()],
    ['orig-cash', makeOrigin({ id: 'orig-cash', name: 'Efectivo', kind: 'cash' })],
  ]);

  it('uses category color for categorized expenses while keeping negative amount color', () => {
    const visual = resolveTransactionRowVisual(makeTx(), categories, origins, true);

    expect(visual.accentColor).toBe('#9A5E18');
    expect(visual.categoryName).toBe('Comida');
    expect(visual.metaText).toBe('MercadoPago · 2026-12-15');
    expect(visual.iconName).toBe('arrow-up');
    expect(visual.amountColor).toBe('var(--m3-negative-fg)');
  });

  it('uses category color for categorized incomes while keeping positive amount color', () => {
    const visual = resolveTransactionRowVisual(
      makeTx({ type: 'in', categoryId: 'cat-income', description: 'Cobro' }),
      categories,
      origins,
      false,
    );

    expect(visual.accentColor).toBe('#256D49');
    expect(visual.categoryName).toBe('Sueldo');
    expect(visual.metaText).toBe('MercadoPago');
    expect(visual.iconName).toBe('arrow-down');
    expect(visual.amountColor).toBe('var(--m3-positive-fg)');
  });

  it('falls back to neutral row when transaction has no category or invalid category color', () => {
    const uncategorized = resolveTransactionRowVisual(
      makeTx({ categoryId: null }),
      categories,
      origins,
      true,
    );
    expect(uncategorized.accentColor).toBeNull();
    expect(uncategorized.categoryName).toBeNull();
    expect(uncategorized.metaText).toBe('Sin categoría · MercadoPago · 2026-12-15');

    const invalidColor = resolveTransactionRowVisual(
      makeTx({ categoryId: 'cat-invalid' }),
      categories,
      origins,
      false,
    );
    expect(invalidColor.accentColor).toBeNull();
    expect(invalidColor.categoryName).toBe('Rara');
    expect(invalidColor.metaText).toBe('MercadoPago');
  });

  it('keeps transfer and exchange rows uncolored by category and formats their metadata', () => {
    const transfer = resolveTransactionRowVisual(
      makeTx({
        type: 'transfer',
        categoryId: 'cat-food',
        destinationOriginId: 'orig-cash',
      }),
      categories,
      origins,
      true,
    );
    expect(transfer.accentColor).toBeNull();
    expect(transfer.categoryName).toBeNull();
    expect(transfer.iconName).toBe('arrow-left-right');
    expect(transfer.amountColor).toBe('var(--m3-on-surface)');
    expect(transfer.metaText).toBe('Transferencia · MercadoPago → Efectivo · 2026-12-15');

    const exchange = resolveTransactionRowVisual(
      makeTx({ type: 'exchange', categoryId: null }),
      categories,
      origins,
      false,
    );
    expect(exchange.accentColor).toBeNull();
    expect(exchange.fallbackIconBg).toBe('var(--m3-usd-bg)');
    expect(exchange.metaText).toBe('Cambio USD · MercadoPago');
  });

  it('validates hex colors strictly', () => {
    expect(sanitizeHexColor(' #4357A6 ')).toBe('#4357A6');
    expect(sanitizeHexColor('#abc')).toBe('#abc');
    expect(sanitizeHexColor('')).toBeNull();
    expect(sanitizeHexColor('rgb(1,2,3)')).toBeNull();
    expect(sanitizeHexColor(null)).toBeNull();
  });
});
