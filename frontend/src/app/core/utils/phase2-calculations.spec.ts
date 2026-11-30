import { describe, expect, it } from 'vitest';
import {
  type CardInstallment,
  type CardPurchase,
  type CreditCard,
  type FixedEntry,
  type FixedExpense,
  LOCAL_USER_ID,
} from '../models/finance.models';
import {
  addMonths,
  buildInstallmentAmounts,
  computeCardStatement,
  computeMonthlyProjection,
  computeMonthlyVariationPercent,
  pesifyUsdMinorUnits,
  suggestFirstStatementMonth,
} from './phase2-calculations';

const NOW = '2026-11-30T12:00:00.000Z';

const baseMeta = {
  userId: LOCAL_USER_ID,
  createdAtUtc: NOW,
  updatedAtUtc: NOW,
  deletedAtUtc: null,
};

const cardBbva: CreditCard = {
  ...baseMeta,
  id: 'card-bbva',
  name: 'Tarjeta BBVA',
  color: '#9E4735',
  closingDay: 28,
  dueDay: 7,
  supportsArs: true,
  supportsUsd: true,
  archived: false,
};

describe('phase2-calculations', () => {
  it('splits installment amounts into exact integer minor units without losing cents', () => {
    const three = buildInstallmentAmounts(10000, 3);
    expect(three).toEqual([3334, 3333, 3333]);
    expect(three.reduce((a, b) => a + b, 0)).toBe(10000);

    const single = buildInstallmentAmounts(450000, 1);
    expect(single).toEqual([450000]);

    const twelve = buildInstallmentAmounts(1000000, 12);
    expect(twelve.length).toBe(12);
    expect(twelve.reduce((a, b) => a + b, 0)).toBe(1000000);
  });

  it('adds months across year boundaries and suggests first statement from closing day', () => {
    expect(addMonths(2026, 11, 3)).toEqual({ year: 2027, month: 2 });
    expect(addMonths(2026, 1, -1)).toEqual({ year: 2025, month: 12 });

    expect(suggestFirstStatementMonth('2026-11-05', 5)).toEqual({ year: 2026, month: 11 });
    expect(suggestFirstStatementMonth('2026-11-06', 5)).toEqual({ year: 2026, month: 12 });
    expect(suggestFirstStatementMonth('2026-12-29', 28)).toEqual({ year: 2027, month: 1 });
  });

  it('computes unified card statement combining ARS/USD installments and credit-card fixed expenses', () => {
    const purchases: CardPurchase[] = [
      {
        ...baseMeta,
        id: 'p-1',
        creditCardId: cardBbva.id,
        description: 'Zapatillas',
        categoryId: null,
        currency: 'ARS',
        totalAmountMinorUnits: 30000000,
        installmentsCount: 3,
        firstStatementYear: 2026,
        firstStatementMonth: 11,
        isReimbursable: false,
        groupId: null,
        notes: null,
      },
      {
        ...baseMeta,
        id: 'p-2',
        creditCardId: cardBbva.id,
        description: 'Steam',
        categoryId: null,
        currency: 'USD',
        totalAmountMinorUnits: 2000, // US$ 20
        installmentsCount: 1,
        firstStatementYear: 2026,
        firstStatementMonth: 11,
        isReimbursable: false,
        groupId: null,
        notes: null,
      },
    ];

    const installments: CardInstallment[] = [
      {
        ...baseMeta,
        id: 'i-1',
        purchaseId: 'p-1',
        statementYear: 2026,
        statementMonth: 11,
        installmentNumber: 1,
        amountMinorUnits: 10000000, // $ 100.000
        status: 'pending',
        paymentTransactionId: null,
      },
      {
        ...baseMeta,
        id: 'i-2',
        purchaseId: 'p-2',
        statementYear: 2026,
        statementMonth: 11,
        installmentNumber: 1,
        amountMinorUnits: 2000, // US$ 20
        status: 'pending',
        paymentTransactionId: null,
      },
    ];

    const fixedExpenses: FixedExpense[] = [
      {
        ...baseMeta,
        id: 'f-claude',
        name: 'Claude',
        groupId: null,
        frequency: 'monthly',
        currency: 'USD',
        paymentMode: 'credit_card',
        defaultCategoryId: null,
        defaultOriginId: null,
        creditCardId: cardBbva.id,
        dueDay: 15,
        defaultAmountMinorUnits: 2000, // US$ 20
        notes: null,
        active: true,
      },
      {
        ...baseMeta,
        id: 'f-seguro',
        name: 'Seguro Auto',
        groupId: null,
        frequency: 'monthly',
        currency: 'ARS',
        paymentMode: 'credit_card',
        defaultCategoryId: null,
        defaultOriginId: null,
        creditCardId: cardBbva.id,
        dueDay: 5,
        defaultAmountMinorUnits: 5000000, // $ 50.000
        notes: null,
        active: true,
      },
      {
        ...baseMeta,
        id: 'f-inactive',
        name: 'Servicio viejo',
        groupId: null,
        frequency: 'monthly',
        currency: 'ARS',
        paymentMode: 'credit_card',
        defaultCategoryId: null,
        defaultOriginId: null,
        creditCardId: cardBbva.id,
        dueDay: 5,
        defaultAmountMinorUnits: 1000000,
        notes: null,
        active: false,
      },
    ];

    const fixedEntries: FixedEntry[] = [
      {
        ...baseMeta,
        id: 'fe-seguro-nov',
        fixedExpenseId: 'f-seguro',
        year: 2026,
        month: 11,
        status: 'pending',
        amountMinorUnits: 5500000, // $ 55.000 actualizado
        linkedTransactionId: null,
      },
    ];

    const stmt = computeCardStatement(
      cardBbva,
      2026,
      11,
      purchases,
      installments,
      fixedExpenses,
      fixedEntries,
      1200, // $1.200 / USD
    );

    expect(stmt.installments.length).toBe(2);
    expect(stmt.fixedItems.length).toBe(2); // excluye f-inactive
    expect(stmt.pendingArs).toBe(15500000); // 100.000 + 55.000
    expect(stmt.pendingUsd).toBe(4000); // US$ 20 + US$ 20
    expect(stmt.pendingPesifiedArs).toBe(15500000 + pesifyUsdMinorUnits(4000, 1200));
    expect(stmt.isFullyPaid).toBe(false);
    expect(stmt.pendingCount).toBe(4);
  });

  it('computes monthly projection with per-month USD override and recurring fixed toggle', () => {
    const fixedExpenses: FixedExpense[] = [
      {
        ...baseMeta,
        id: 'f-gpt',
        name: 'ChatGPT+',
        groupId: null,
        frequency: 'monthly',
        currency: 'USD',
        paymentMode: 'credit_card',
        defaultCategoryId: null,
        defaultOriginId: null,
        creditCardId: cardBbva.id,
        dueDay: 10,
        defaultAmountMinorUnits: 2600, // US$ 26
        notes: null,
        active: true,
      },
    ];

    const withFixed = computeMonthlyProjection(
      [cardBbva],
      2026,
      11,
      3,
      [],
      [],
      fixedExpenses,
      [],
      1000,
      { '2026-12': 1500 },
      true,
    );

    expect(withFixed.length).toBe(3);
    expect(withFixed[0].totalPesifiedArs).toBe(2600000); // 26 * 1000
    expect(withFixed[1].isOverrideRate).toBe(true);
    expect(withFixed[1].totalPesifiedArs).toBe(3900000); // 26 * 1500
    expect(withFixed[2].totalPesifiedArs).toBe(2600000);

    const withoutFixed = computeMonthlyProjection(
      [cardBbva],
      2026,
      11,
      2,
      [],
      [],
      fixedExpenses,
      [],
      1000,
      {},
      false,
    );
    expect(withoutFixed[0].totalPesifiedArs).toBe(0);
  });

  it('calculates monthly percentage variations accurately', () => {
    expect(computeMonthlyVariationPercent(100000, 110000)).toBeCloseTo(10, 4);
    expect(computeMonthlyVariationPercent(100000, 95000)).toBeCloseTo(-5, 4);
    expect(computeMonthlyVariationPercent(0, 50000)).toBeNull();
    expect(computeMonthlyVariationPercent(100000, null)).toBeNull();
  });
});
