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
    ['orig-cash', makeOrigin({ id: 'orig-cash', name: 'Efectivo', kind: 'cash', color: '#1C5C3A' })],
  ]);

  it('returns colored category and origin tags for expenses with negative icon/amount colors', () => {
    const visual = resolveTransactionRowVisual(makeTx(), categories, origins, true);

    expect(visual.kindLabel).toBeNull();
    expect(visual.categoryTag).toEqual({ label: 'Comida', color: '#9A5E18' });
    expect(visual.originTag).toEqual({ label: 'MercadoPago', color: '#23437D' });
    expect(visual.destinationOriginTag).toBeNull();
    expect(visual.dateLabel).toBe('2026-12-15');
    expect(visual.iconName).toBe('arrow-up');
    expect(visual.iconBg).toBe('var(--m3-negative-bg)');
    expect(visual.iconFg).toBe('var(--m3-negative-fg)');
    expect(visual.rowStripeColor).toBe('var(--m3-negative-fg)');
    expect(visual.amountColor).toBe('var(--m3-negative-fg)');
  });

  it('returns colored category and origin tags for incomes with positive icon/amount colors', () => {
    const visual = resolveTransactionRowVisual(
      makeTx({ type: 'in', categoryId: 'cat-income', description: 'Cobro' }),
      categories,
      origins,
      false,
    );

    expect(visual.categoryTag).toEqual({ label: 'Sueldo', color: '#256D49' });
    expect(visual.originTag).toEqual({ label: 'MercadoPago', color: '#23437D' });
    expect(visual.dateLabel).toBeNull();
    expect(visual.iconName).toBe('arrow-down');
    expect(visual.iconBg).toBe('var(--m3-positive-bg)');
    expect(visual.iconFg).toBe('var(--m3-positive-fg)');
    expect(visual.rowStripeColor).toBe('var(--m3-positive-fg)');
    expect(visual.amountColor).toBe('var(--m3-positive-fg)');
  });

  it('falls back to neutral category tag when uncategorized or color is invalid while keeping origin tag color', () => {
    const uncategorized = resolveTransactionRowVisual(
      makeTx({ categoryId: null }),
      categories,
      origins,
      true,
    );
    expect(uncategorized.categoryTag).toEqual({ label: 'Sin categoría', color: null });
    expect(uncategorized.originTag).toEqual({ label: 'MercadoPago', color: '#23437D' });

    const invalidColor = resolveTransactionRowVisual(
      makeTx({ categoryId: 'cat-invalid' }),
      categories,
      origins,
      false,
    );
    expect(invalidColor.categoryTag).toEqual({ label: 'Rara', color: null });
    expect(invalidColor.originTag).toEqual({ label: 'MercadoPago', color: '#23437D' });
  });

  it('returns colored origin and destination tags for transfers and origin tag for exchanges', () => {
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
    expect(transfer.kindLabel).toBe('Transferencia');
    expect(transfer.categoryTag).toBeNull();
    expect(transfer.originTag).toEqual({ label: 'MercadoPago', color: '#23437D' });
    expect(transfer.destinationOriginTag).toEqual({ label: 'Efectivo', color: '#1C5C3A' });
    expect(transfer.iconName).toBe('arrow-left-right');
    expect(transfer.iconBg).toBe('var(--m3-digital-bg)');
    expect(transfer.rowStripeColor).toBe('var(--m3-digital-fg)');
    expect(transfer.amountColor).toBe('var(--m3-on-surface)');

    const exchange = resolveTransactionRowVisual(
      makeTx({ type: 'exchange', categoryId: null }),
      categories,
      origins,
      false,
    );
    expect(exchange.kindLabel).toBe('Cambio USD');
    expect(exchange.categoryTag).toBeNull();
    expect(exchange.originTag).toEqual({ label: 'MercadoPago', color: '#23437D' });
    expect(exchange.destinationOriginTag).toBeNull();
    expect(exchange.iconBg).toBe('var(--m3-usd-bg)');
  });

  it('validates hex colors strictly', () => {
    expect(sanitizeHexColor(' #4357A6 ')).toBe('#4357A6');
    expect(sanitizeHexColor('#abc')).toBe('#abc');
    expect(sanitizeHexColor('')).toBeNull();
    expect(sanitizeHexColor('rgb(1,2,3)')).toBeNull();
    expect(sanitizeHexColor(null)).toBeNull();
  });
});
