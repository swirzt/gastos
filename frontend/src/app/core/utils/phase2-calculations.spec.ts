import { describe, expect, it } from 'vitest';
import {
  type CardInstallment,
  type CardPurchase,
  type CardStatementAdjustment,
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
  formatFixedValidityLabel,
  getFixedChargeDatesInStatement,
  getStatementBillingWindow,
  getSuggestedFixedAmount,
  isFixedExpenseInPeriod,
  isFixedExpenseInYear,
  pesifyUsdMinorUnits,
  sortCardStatements,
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
    expect(stmt.pendingConsumptionsArs).toBe(15500000); // 100.000 + 55.000
    expect(stmt.estimatedArsTaxMinorUnits).toBe(155000); // 1% estimado por defecto ($1.550)
    expect(stmt.pendingArs).toBe(15655000); // 155.000 + 1% (1.550)
    expect(stmt.pendingUsd).toBe(4000); // US$ 20 + US$ 20
    expect(stmt.pendingPesifiedArs).toBe(15655000 + pesifyUsdMinorUnits(4000, 1200));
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

  it('shifts credit-card fixed charges across statements when closing day moves (0 in early-close month, 2x in next, 1x after)', () => {
    const bbvaEarlyNov: CreditCard = {
      ...cardBbva,
      // Noviembre 2026 cerró el 25/10 en vez del 28/10
      statementDateOverrides: {
        '2026-11': { closingDay: 25, dueDay: 7 },
      },
    };

    const primeVideo: FixedExpense = {
      ...baseMeta,
      id: 'f-prime',
      name: 'Prime Video',
      groupId: null,
      frequency: 'monthly',
      currency: 'ARS',
      paymentMode: 'credit_card',
      defaultCategoryId: null,
      defaultOriginId: null,
      creditCardId: bbvaEarlyNov.id,
      dueDay: 27, // Se cobra el día 27 de cada mes
      defaultAmountMinorUnits: 786379,
      notes: null,
      active: true,
    };

    // Ventanas de facturación esperadas
    const novWindow = getStatementBillingWindow(bbvaEarlyNov, 2026, 11);
    expect(novWindow.startInclusive.iso).toBe('2026-09-29');
    expect(novWindow.endInclusive.iso).toBe('2026-10-25');

    const decWindow = getStatementBillingWindow(bbvaEarlyNov, 2026, 12);
    expect(decWindow.startInclusive.iso).toBe('2026-10-26');
    expect(decWindow.endInclusive.iso).toBe('2026-11-28');

    // Noviembre 2026: Prime Video (día 27) NO entra (0 cobros) y pasa a Diciembre 2026
    const novStmt = computeCardStatement(bbvaEarlyNov, 2026, 11, [], [], [primeVideo], [], 1200);
    expect(novStmt.fixedItems.length).toBe(0);
    expect(novStmt.skippedFixedItems.length).toBe(1);
    expect(novStmt.skippedFixedItems[0].nextStatement).toEqual({ year: 2026, month: 12 });
    expect(novStmt.pendingArs).toBe(0);

    // Diciembre 2026: caen AMBOS cobros (27/10 y 27/11) => 2x monto estimado + 1% impuesto ARS
    const decStmt = computeCardStatement(bbvaEarlyNov, 2026, 12, [], [], [primeVideo], [], 1200);
    expect(decStmt.fixedItems.length).toBe(1);
    expect(decStmt.fixedItems[0].chargeCount).toBe(2);
    expect(decStmt.fixedItems[0].chargeDateLabels).toEqual(['27/10', '27/11']);
    expect(decStmt.fixedItems[0].effectiveAmountMinorUnits).toBe(786379 * 2);
    expect(decStmt.pendingConsumptionsArs).toBe(786379 * 2);
    expect(decStmt.estimatedArsTaxMinorUnits).toBe(Math.round(786379 * 2 * 0.01));
    expect(decStmt.pendingArs).toBe(786379 * 2 + Math.round(786379 * 2 * 0.01));

    // Incluso después de pagar el resumen doble de Diciembre, Enero 2027 vuelve a sugerir 1x unitario
    const paidDecEntry: FixedEntry = {
      ...baseMeta,
      id: 'fe-prime-dec',
      fixedExpenseId: primeVideo.id,
      year: 2026,
      month: 12,
      status: 'paid',
      amountMinorUnits: 786379 * 2,
      linkedTransactionId: null,
    };
    expect(getSuggestedFixedAmount(primeVideo, [paidDecEntry], 2027, 1, bbvaEarlyNov)).toBe(786379);
    const janStmt = computeCardStatement(
      bbvaEarlyNov,
      2027,
      1,
      [],
      [],
      [primeVideo],
      [paidDecEntry],
      1200,
    );
    expect(janStmt.fixedItems.length).toBe(1);
    expect(janStmt.fixedItems[0].chargeCount).toBe(1);
    expect(janStmt.fixedItems[0].chargeDateLabels).toEqual(['27/12']);
    expect(janStmt.fixedItems[0].effectiveAmountMinorUnits).toBe(786379);
  });

  it('handles same-month closing cards (closingDay <= dueDay) when closing shifts early', () => {
    const cardMp: CreditCard = {
      ...baseMeta,
      id: 'card-mp',
      name: 'Tarjeta MercadoPago',
      color: '#4357A6',
      closingDay: 5,
      dueDay: 10,
      statementDateOverrides: {
        '2026-11': { closingDay: 3, dueDay: 10 },
      },
      supportsArs: true,
      supportsUsd: true,
      archived: false,
    };

    // Cobro día 4: en Noviembre (cierre 03/11) queda afuera; en Diciembre (04/11..05/12) cae doble
    expect(getFixedChargeDatesInStatement(cardMp, 2026, 11, 4)).toEqual([]);
    const decHits = getFixedChargeDatesInStatement(cardMp, 2026, 12, 4);
    expect(decHits.map((h) => h.shortLabel)).toEqual(['04/11', '04/12']);
  });

  it('applies configurable ARS tax rate, skips estimated tax on historical paid statements, and honors explicit adjustments/credits', () => {
    const cardZeroTax: CreditCard = { ...cardBbva, arsTaxRatePct: 0 };
    const cardCustomTax: CreditCard = { ...cardBbva, arsTaxRatePct: 1.5 };

    const purchase: CardPurchase = {
      ...baseMeta,
      id: 'p-tax',
      creditCardId: cardBbva.id,
      description: 'Compra ARS',
      categoryId: null,
      currency: 'ARS',
      totalAmountMinorUnits: 10000000, // $ 100.000
      installmentsCount: 1,
      firstStatementYear: 2026,
      firstStatementMonth: 12,
      isReimbursable: false,
      groupId: null,
      notes: null,
    };

    const pendingInst: CardInstallment = {
      ...baseMeta,
      id: 'i-tax-pending',
      purchaseId: purchase.id,
      statementYear: 2026,
      statementMonth: 12,
      installmentNumber: 1,
      amountMinorUnits: 10000000,
      status: 'pending',
      paymentTransactionId: null,
    };

    // 1) Tarjeta con 0% no suma impuesto estimado
    const zeroStmt = computeCardStatement(cardZeroTax, 2026, 12, [purchase], [pendingInst], [], [], 1200);
    expect(zeroStmt.estimatedArsTaxMinorUnits).toBe(0);
    expect(zeroStmt.pendingArs).toBe(10000000);

    // 2) Tarjeta con 1.5% estima $ 1.500
    const customStmt = computeCardStatement(cardCustomTax, 2026, 12, [purchase], [pendingInst], [], [], 1200);
    expect(customStmt.estimatedArsTaxMinorUnits).toBe(150000);
    expect(customStmt.pendingArs).toBe(10150000);

    // 3) Resumen ya pagado históricamente (sin ajuste guardado) NO inventa impuesto estimado retroactivo
    const paidInst: CardInstallment = { ...pendingInst, status: 'paid' };
    const paidStmt = computeCardStatement(cardBbva, 2026, 12, [purchase], [paidInst], [], [], 1200);
    expect(paidStmt.estimatedArsTaxMinorUnits).toBe(0);
    expect(paidStmt.totalArs).toBe(10000000);
    expect(paidStmt.isFullyPaid).toBe(true);

    // 4) Ajustes explícitos: sellos reales (reemplaza estimado), reintegro negativo y peajes
    const adjustments: CardStatementAdjustment[] = [
      {
        ...baseMeta,
        id: 'adj-tax',
        creditCardId: cardBbva.id,
        statementYear: 2026,
        statementMonth: 12,
        kind: 'tax',
        description: 'Sellos reales',
        currency: 'ARS',
        amountMinorUnits: 120000, // +$1.200
        status: 'pending',
        paymentTransactionId: null,
        sourceAdjustmentId: null,
        notes: null,
      },
      {
        ...baseMeta,
        id: 'adj-refund',
        creditCardId: cardBbva.id,
        statementYear: 2026,
        statementMonth: 12,
        kind: 'credit',
        description: 'Reintegro impuesto USD (Nov 26)',
        currency: 'ARS',
        amountMinorUnits: -2500000, // -$25.000
        status: 'pending',
        paymentTransactionId: null,
        sourceAdjustmentId: 'adj-prev-usd',
        notes: null,
      },
      {
        ...baseMeta,
        id: 'adj-peaje',
        creditCardId: cardBbva.id,
        statementYear: 2026,
        statementMonth: 12,
        kind: 'minor_untracked',
        description: 'Peajes',
        currency: 'ARS',
        amountMinorUnits: 450000, // +$4.500
        status: 'pending',
        paymentTransactionId: null,
        sourceAdjustmentId: null,
        notes: null,
      },
    ];

    const adjustedStmt = computeCardStatement(
      cardBbva,
      2026,
      12,
      [purchase],
      [pendingInst],
      [],
      [],
      1200,
      true,
      adjustments,
    );
    expect(adjustedStmt.hasExplicitTaxAdjustment).toBe(true);
    expect(adjustedStmt.estimatedArsTaxMinorUnits).toBe(0);
    // 100.000 + 1.200 - 25.000 + 4.500 = 80.700
    expect(adjustedStmt.pendingArs).toBe(8070000);
  });

  it('carries over manually deferred credit-card fixed expenses into the next statement as 2x and normalizes afterward', () => {
    const netflix: FixedExpense = {
      ...baseMeta,
      id: 'f-netflix',
      name: 'Netflix',
      groupId: null,
      frequency: 'monthly',
      currency: 'ARS',
      paymentMode: 'credit_card',
      defaultCategoryId: null,
      defaultOriginId: null,
      creditCardId: cardBbva.id,
      dueDay: 28, // Cae justo el día de cierre, pero en Nov no entró
      defaultAmountMinorUnits: 1500000, // $ 15.000
      notes: null,
      active: true,
    };

    const deferredNov: FixedEntry = {
      ...baseMeta,
      id: 'fe-netflix-nov',
      fixedExpenseId: netflix.id,
      year: 2026,
      month: 11,
      status: 'deferred',
      amountMinorUnits: null,
      linkedTransactionId: null,
    };

    // En Noviembre queda fuera del resumen con motivo 'deferred'
    const novStmt = computeCardStatement(cardBbva, 2026, 11, [], [], [netflix], [deferredNov], 1200);
    expect(novStmt.fixedItems.length).toBe(0);
    expect(novStmt.skippedFixedItems.length).toBe(1);
    expect(novStmt.skippedFixedItems[0].reason).toBe('deferred');
    expect(novStmt.skippedFixedItems[0].nextStatement).toEqual({ year: 2026, month: 12 });

    // En Diciembre cae doble (su cobro normal + el diferido de Noviembre)
    const decStmt = computeCardStatement(cardBbva, 2026, 12, [], [], [netflix], [deferredNov], 1200);
    expect(decStmt.fixedItems.length).toBe(1);
    expect(decStmt.fixedItems[0].chargeCount).toBe(2);
    expect(decStmt.fixedItems[0].effectiveAmountMinorUnits).toBe(3000000);

    // Al pagar Diciembre por $30.000, Enero 2027 vuelve a sugerir $15.000 (1x)
    const paidDec: FixedEntry = {
      ...baseMeta,
      id: 'fe-netflix-dec',
      fixedExpenseId: netflix.id,
      year: 2026,
      month: 12,
      status: 'paid',
      amountMinorUnits: 3000000,
      linkedTransactionId: null,
    };
    expect(getSuggestedFixedAmount(netflix, [deferredNov, paidDec], 2027, 1, cardBbva)).toBe(1500000);
  });

  it('sorts card statements with unpaid pending cards first, empty cards next, and paid cards last', () => {
    const cardA: CreditCard = { ...cardBbva, id: 'card-a', name: 'Tarjeta A' };
    const cardB: CreditCard = { ...cardBbva, id: 'card-b', name: 'Tarjeta B' };
    const cardC: CreditCard = { ...cardBbva, id: 'card-c', name: 'Tarjeta C' };

    const pPaid: CardPurchase = {
      ...baseMeta,
      id: 'p-paid',
      creditCardId: cardA.id,
      description: 'Compra A',
      categoryId: null,
      currency: 'ARS',
      totalAmountMinorUnits: 100000,
      installmentsCount: 1,
      firstStatementYear: 2026,
      firstStatementMonth: 12,
      isReimbursable: false,
      groupId: null,
      notes: null,
    };
    const pPending: CardPurchase = {
      ...pPaid,
      id: 'p-pending',
      creditCardId: cardC.id,
      description: 'Compra C',
    };

    const instPaid: CardInstallment = {
      ...baseMeta,
      id: 'i-paid',
      purchaseId: pPaid.id,
      statementYear: 2026,
      statementMonth: 12,
      installmentNumber: 1,
      amountMinorUnits: 100000,
      status: 'paid',
      paymentTransactionId: null,
    };
    const instPending: CardInstallment = {
      ...instPaid,
      id: 'i-pending',
      purchaseId: pPending.id,
      status: 'pending',
    };

    const stmtPaid = computeCardStatement(cardA, 2026, 12, [pPaid], [instPaid], [], [], 1200);
    const stmtEmpty = computeCardStatement(cardB, 2026, 12, [], [], [], [], 1200);
    const stmtPending = computeCardStatement(cardC, 2026, 12, [pPending], [instPending], [], [], 1200);

    const sorted = sortCardStatements([stmtPaid, stmtEmpty, stmtPending]);
    expect(sorted.map((s) => s.card.id)).toEqual(['card-c', 'card-b', 'card-a']);
  });

  it('evaluates fixed expense validity windows (start/end) for monthly and annual expenses', () => {
    const unbounded: FixedExpense = {
      ...baseMeta,
      id: 'f-unbounded',
      name: 'Luz',
      groupId: null,
      frequency: 'monthly',
      currency: 'ARS',
      paymentMode: 'direct',
      defaultCategoryId: null,
      defaultOriginId: null,
      creditCardId: null,
      dueDay: 10,
      defaultAmountMinorUnits: 2000000,
      notes: null,
      active: true,
    };
    expect(isFixedExpenseInPeriod(unbounded, 2020, 1)).toBe(true);
    expect(isFixedExpenseInPeriod(unbounded, 2030, 12)).toBe(true);
    expect(isFixedExpenseInYear(unbounded, 2025)).toBe(true);
    expect(formatFixedValidityLabel(unbounded)).toBeNull();

    const monthlyRange: FixedExpense = {
      ...unbounded,
      id: 'f-range',
      startYear: 2026,
      startMonth: 11,
      endYear: 2027,
      endMonth: 2,
    };
    expect(isFixedExpenseInPeriod(monthlyRange, 2026, 10)).toBe(false);
    expect(isFixedExpenseInPeriod(monthlyRange, 2026, 11)).toBe(true);
    expect(isFixedExpenseInPeriod(monthlyRange, 2026, 12)).toBe(true);
    expect(isFixedExpenseInPeriod(monthlyRange, 2027, 1)).toBe(true);
    expect(isFixedExpenseInPeriod(monthlyRange, 2027, 2)).toBe(true);
    expect(isFixedExpenseInPeriod(monthlyRange, 2027, 3)).toBe(false);
    expect(isFixedExpenseInYear(monthlyRange, 2025)).toBe(false);
    expect(isFixedExpenseInYear(monthlyRange, 2026)).toBe(true);
    expect(isFixedExpenseInYear(monthlyRange, 2027)).toBe(true);
    expect(isFixedExpenseInYear(monthlyRange, 2028)).toBe(false);
    expect(formatFixedValidityLabel(monthlyRange)).toBe('Nov 26 – Feb 27');

    const startOnly: FixedExpense = {
      ...unbounded,
      id: 'f-start-only',
      startYear: 2027,
      startMonth: 3,
      endYear: null,
      endMonth: null,
    };
    expect(isFixedExpenseInPeriod(startOnly, 2027, 2)).toBe(false);
    expect(isFixedExpenseInPeriod(startOnly, 2027, 3)).toBe(true);
    expect(isFixedExpenseInPeriod(startOnly, 2029, 1)).toBe(true);
    expect(formatFixedValidityLabel(startOnly)).toBe('Desde Mar 27');

    const annualRange: FixedExpense = {
      ...unbounded,
      id: 'f-annual',
      frequency: 'annual',
      startYear: 2026,
      startMonth: null,
      endYear: 2028,
      endMonth: null,
    };
    expect(isFixedExpenseInPeriod(annualRange, 2025, 0)).toBe(false);
    expect(isFixedExpenseInPeriod(annualRange, 2026, 0)).toBe(true);
    expect(isFixedExpenseInPeriod(annualRange, 2028, 0)).toBe(true);
    expect(isFixedExpenseInPeriod(annualRange, 2029, 0)).toBe(false);
    expect(formatFixedValidityLabel(annualRange)).toBe('2026 – 2028');
  });

  it('excludes credit-card fixed expenses outside their validity range in statements and projections, while honoring explicit entries and final-month deferrals', () => {
    const promoSub: FixedExpense = {
      ...baseMeta,
      id: 'f-promo',
      name: 'Promo Streaming',
      groupId: null,
      frequency: 'monthly',
      currency: 'USD',
      paymentMode: 'credit_card',
      defaultCategoryId: null,
      defaultOriginId: null,
      creditCardId: cardBbva.id,
      dueDay: 10,
      defaultAmountMinorUnits: 1000, // US$ 10
      startYear: 2027,
      startMonth: 2,
      endYear: 2027,
      endMonth: 3,
      notes: null,
      active: true,
    };

    // Proyección Ene..Abr 2027: solo aplica en Feb y Mar 2027
    const projection = computeMonthlyProjection(
      [cardBbva],
      2027,
      1,
      4,
      [],
      [],
      [promoSub],
      [],
      1000,
    );
    expect(projection.map((r) => r.totalUsd)).toEqual([0, 1000, 1000, 0]);

    // Si en Ene 2027 (antes del inicio) hay una entrada explícita ya cargada, no se oculta
    const explicitJanEntry: FixedEntry = {
      ...baseMeta,
      id: 'fe-promo-jan',
      fixedExpenseId: promoSub.id,
      year: 2027,
      month: 1,
      status: 'paid',
      amountMinorUnits: 1000,
      linkedTransactionId: null,
    };
    const janStmt = computeCardStatement(
      cardBbva,
      2027,
      1,
      [],
      [],
      [promoSub],
      [explicitJanEntry],
      1000,
    );
    expect(janStmt.fixedItems.length).toBe(1);
    expect(janStmt.paidUsd).toBe(1000);

    // Si el último mes vigente (Mar 2027) fue diferido manualmente, en Abr 2027 se arrastra 1x (no 2x)
    const deferredMarEntry: FixedEntry = {
      ...baseMeta,
      id: 'fe-promo-mar',
      fixedExpenseId: promoSub.id,
      year: 2027,
      month: 3,
      status: 'deferred',
      amountMinorUnits: null,
      linkedTransactionId: null,
    };
    const aprStmt = computeCardStatement(
      cardBbva,
      2027,
      4,
      [],
      [],
      [promoSub],
      [deferredMarEntry],
      1000,
    );
    expect(aprStmt.fixedItems.length).toBe(1);
    expect(aprStmt.fixedItems[0].chargeCount).toBe(1);
    expect(aprStmt.fixedItems[0].effectiveAmountMinorUnits).toBe(1000);
    expect(aprStmt.pendingUsd).toBe(1000);
  });
});
