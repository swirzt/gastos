import { describe, expect, it } from 'vitest';
import {
  type CardInstallment,
  type CardPurchase,
  type Category,
  type ExpenseGroup,
  LOCAL_USER_ID,
  type ReimbursementLink,
  type Transaction,
} from '../models/finance.models';
import {
  computeCategoryBreakdown,
  computeGroupSummary,
  computeMonthlyEvolution,
  computeOwedToMeItems,
  partitionExpenseGroupSummaries,
} from './phase3-calculations';

const NOW = '2026-11-30T12:00:00.000Z';
const meta = {
  userId: LOCAL_USER_ID,
  createdAtUtc: NOW,
  updatedAtUtc: NOW,
  deletedAtUtc: null,
};

const catComida: Category = {
  ...meta,
  id: 'cat-comida',
  name: 'Comida',
  defaultFlow: 'out',
  color: '#9A5E18',
  icon: 'utensils',
  sortOrder: 1,
  archived: false,
};

const catActividad: Category = {
  ...meta,
  id: 'cat-actividad',
  name: 'Actividad',
  defaultFlow: 'out',
  color: '#175D57',
  icon: 'activity',
  sortOrder: 2,
  archived: false,
};

const categoriesMap = new Map<string, Category>([
  [catComida.id, catComida],
  [catActividad.id, catActividad],
]);

describe('phase3-calculations', () => {
  it('prorates multi-category group reimbursements accurately in Net mode even when received in a later month', () => {
    const group: ExpenseGroup = {
      ...meta,
      id: 'grp-1',
      name: 'Juntada Padel + Comida',
      date: '2026-11-14',
      status: 'open',
      expectedReimbursementMinorUnits: 5000000, // $50.000 esperados
      notes: null,
    };

    const transactions: Transaction[] = [
      {
        ...meta,
        id: 'tx-padel',
        date: '2026-11-14',
        type: 'out',
        description: 'Cancha Padel',
        categoryId: catActividad.id,
        originId: 'orig-mp',
        destinationOriginId: null,
        currency: 'ARS',
        amountMinorUnits: 4000000, // $40.000 (40%)
        destinationCurrency: null,
        destinationAmountMinorUnits: null,
        groupId: group.id,
        expectingReimbursement: false,
        notes: null,
      },
      {
        ...meta,
        id: 'tx-comida',
        date: '2026-11-14',
        type: 'out',
        description: 'Asado y bebidas',
        categoryId: catComida.id,
        originId: 'orig-mp',
        destinationOriginId: null,
        currency: 'ARS',
        amountMinorUnits: 6000000, // $60.000 (60%)
        destinationCurrency: null,
        destinationAmountMinorUnits: null,
        groupId: group.id,
        expectingReimbursement: false,
        notes: null,
      },
      {
        // La devolución llega en DICIEMBRE (mes siguiente!)
        ...meta,
        id: 'tx-devolucion',
        date: '2026-12-03',
        type: 'in',
        description: 'Parte amigos juntada',
        categoryId: null,
        originId: 'orig-mp',
        destinationOriginId: null,
        currency: 'ARS',
        amountMinorUnits: 5000000, // $50.000
        destinationCurrency: null,
        destinationAmountMinorUnits: null,
        groupId: null,
        expectingReimbursement: false,
        notes: null,
      },
    ];

    const links: ReimbursementLink[] = [
      {
        ...meta,
        id: 'link-1',
        reimbursementTransactionId: 'tx-devolucion',
        targetTransactionId: null,
        targetCardInstallmentId: null,
        targetGroupId: group.id,
        allocatedAmountMinorUnits: 5000000,
        personName: 'Amigos',
      },
    ];

    // Resumen del grupo
    const summary = computeGroupSummary(group, transactions, [], links, categoriesMap);
    expect(summary.totalPaidArs).toBe(10000000);
    expect(summary.totalReimbursedArs).toBe(5000000);
    expect(summary.netCostArs).toBe(5000000);
    expect(summary.pendingToCollectArs).toBe(0);

    // Estadísticas Noviembre — Bruto
    const gross = computeCategoryBreakdown(2026, 11, 'ARS', 'gross', transactions, links, categoriesMap);
    expect(gross.activeTotal).toBe(10000000);

    // Estadísticas Noviembre — Neto (40% de $50k = $20k a Actividad; 60% de $50k = $30k a Comida)
    const net = computeCategoryBreakdown(2026, 11, 'ARS', 'net', transactions, links, categoriesMap);
    expect(net.grossTotal).toBe(10000000);
    expect(net.reimbursedTotal).toBe(5000000);
    expect(net.netTotal).toBe(5000000);

    const comidaRow = net.rows.find((r) => r.categoryId === catComida.id);
    const actividadRow = net.rows.find((r) => r.categoryId === catActividad.id);
    expect(comidaRow?.netMinorUnits).toBe(3000000); // 60k - 30k
    expect(actividadRow?.netMinorUnits).toBe(2000000); // 40k - 20k
  });

  it('computes "Me deben" items across direct expenses, reimbursable card installments and open groups', () => {
    const group: ExpenseGroup = {
      ...meta,
      id: 'grp-open',
      name: 'Viaje VGB',
      date: '2026-11-20',
      status: 'open',
      expectedReimbursementMinorUnits: 8000000,
      notes: null,
    };

    const transactions: Transaction[] = [
      {
        ...meta,
        id: 'tx-ibu',
        date: '2026-11-18',
        type: 'out',
        description: 'Farmacia Valen',
        categoryId: catComida.id,
        originId: 'orig-mp',
        destinationOriginId: null,
        currency: 'ARS',
        amountMinorUnits: 1200000,
        destinationCurrency: null,
        destinationAmountMinorUnits: null,
        groupId: null,
        expectingReimbursement: true,
        notes: null,
      },
    ];

    const purchases: CardPurchase[] = [
      {
        ...meta,
        id: 'p-pri',
        creditCardId: 'card-mp',
        description: 'Presto Pri',
        categoryId: null,
        currency: 'ARS',
        totalAmountMinorUnits: 6000000,
        installmentsCount: 2,
        firstStatementYear: 2026,
        firstStatementMonth: 11,
        isReimbursable: true,
        groupId: null,
        notes: null,
      },
    ];

    const installments: CardInstallment[] = [
      {
        ...meta,
        id: 'inst-pri-1',
        purchaseId: 'p-pri',
        statementYear: 2026,
        statementMonth: 11,
        installmentNumber: 1,
        amountMinorUnits: 3000000,
        status: 'pending',
        paymentTransactionId: null,
      },
    ];

    const links: ReimbursementLink[] = [
      {
        ...meta,
        id: 'l-part',
        reimbursementTransactionId: 'tx-in-1',
        targetTransactionId: 'tx-ibu',
        targetCardInstallmentId: null,
        targetGroupId: null,
        allocatedAmountMinorUnits: 200000,
        personName: 'Valen',
      },
    ];

    const owed = computeOwedToMeItems(
      transactions,
      purchases,
      installments,
      [group],
      links,
      categoriesMap,
    );

    expect(owed.items.length).toBe(3);
    // 1.000.000 (tx-ibu) + 3.000.000 (inst-pri-1) + 8.000.000 (grp-open) = 12.000.000
    expect(owed.totalPendingArs).toBe(12000000);
    expect(owed.totalPendingUsd).toBe(0);
  });

  it('excludes linked reimbursement inflows in Net monthly evolution so savings rate reflects real income vs real consumption', () => {
    const transactions: Transaction[] = [
      {
        ...meta,
        id: 'tx-sal',
        date: '2026-11-01',
        type: 'in',
        description: 'Salario',
        categoryId: null,
        originId: 'orig-bbva',
        destinationOriginId: null,
        currency: 'ARS',
        amountMinorUnits: 100000000, // $1.000.000
        destinationCurrency: null,
        destinationAmountMinorUnits: null,
        groupId: null,
        expectingReimbursement: false,
        notes: null,
      },
      {
        ...meta,
        id: 'tx-cena',
        date: '2026-11-10',
        type: 'out',
        description: 'Cena amigos',
        categoryId: catComida.id,
        originId: 'orig-mp',
        destinationOriginId: null,
        currency: 'ARS',
        amountMinorUnits: 40000000, // $400.000
        destinationCurrency: null,
        destinationAmountMinorUnits: null,
        groupId: null,
        expectingReimbursement: true,
        notes: null,
      },
      {
        ...meta,
        id: 'tx-dev',
        date: '2026-11-12',
        type: 'in',
        description: 'Devolución cena',
        categoryId: null,
        originId: 'orig-mp',
        destinationOriginId: null,
        currency: 'ARS',
        amountMinorUnits: 30000000, // $300.000
        destinationCurrency: null,
        destinationAmountMinorUnits: null,
        groupId: null,
        expectingReimbursement: false,
        notes: null,
      },
    ];

    const links: ReimbursementLink[] = [
      {
        ...meta,
        id: 'link-cena',
        reimbursementTransactionId: 'tx-dev',
        targetTransactionId: 'tx-cena',
        targetCardInstallmentId: null,
        targetGroupId: null,
        allocatedAmountMinorUnits: 30000000,
        personName: 'Amigos',
      },
    ];

    const evolutionNet = computeMonthlyEvolution(
      2026,
      11,
      1,
      'ARS',
      'net',
      transactions,
      links,
      categoriesMap,
    );
    expect(evolutionNet[0].inMinorUnits).toBe(100000000);
    expect(evolutionNet[0].outNetMinorUnits).toBe(10000000);
    expect(evolutionNet[0].balanceMinorUnits).toBe(90000000);
    expect(evolutionNet[0].savingsRatePct).toBeCloseTo(90, 2);
  });

  it('partitions expense group summaries into open and settled lists ordered newest first', () => {
    const groups: ExpenseGroup[] = [
      {
        ...meta,
        id: 'grp-settled-old',
        name: 'Asado Octubre',
        date: '2026-10-12',
        status: 'settled',
        expectedReimbursementMinorUnits: null,
        notes: null,
        updatedAtUtc: '2026-10-15T10:00:00.000Z',
      },
      {
        ...meta,
        id: 'grp-open-old',
        name: 'Birras Noviembre',
        date: '2026-11-05',
        status: 'open',
        expectedReimbursementMinorUnits: null,
        notes: null,
        createdAtUtc: '2026-11-05T10:00:00.000Z',
      },
      {
        ...meta,
        id: 'grp-settled-new-a',
        name: 'Padel Mismo Dia A',
        date: '2026-11-20',
        status: 'settled',
        expectedReimbursementMinorUnits: null,
        notes: null,
        updatedAtUtc: '2026-11-21T10:00:00.000Z',
      },
      {
        ...meta,
        id: 'grp-settled-new-b',
        name: 'Padel Mismo Dia B',
        date: '2026-11-20',
        status: 'settled',
        expectedReimbursementMinorUnits: null,
        notes: null,
        updatedAtUtc: '2026-11-22T10:00:00.000Z',
      },
      {
        ...meta,
        id: 'grp-open-new',
        name: 'Viaje Diciembre',
        date: '2026-12-01',
        status: 'open',
        expectedReimbursementMinorUnits: null,
        notes: null,
        createdAtUtc: '2026-12-01T10:00:00.000Z',
      },
    ];

    const summaries = groups.map((g) => computeGroupSummary(g, [], [], [], categoriesMap));
    const partitioned = partitionExpenseGroupSummaries(summaries);

    expect(partitioned.open.map((s) => s.group.id)).toEqual(['grp-open-new', 'grp-open-old']);
    expect(partitioned.settled.map((s) => s.group.id)).toEqual([
      'grp-settled-new-b',
      'grp-settled-new-a',
      'grp-settled-old',
    ]);
  });
});
