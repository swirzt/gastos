import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatBottomSheet } from '@angular/material/bottom-sheet';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type CardInstallment,
  type CardPurchase,
  type Category,
  type ExpenseGroup,
  LOCAL_USER_ID,
  type ReimbursementLink,
  type Transaction,
} from '../../core/models/finance.models';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import { GroupsComponent } from './groups.component';

const NOW = '2026-12-15T12:00:00.000Z';

function makeGroup(overrides: Partial<ExpenseGroup> & { id: string; name: string }): ExpenseGroup {
  return {
    userId: LOCAL_USER_ID,
    date: '2026-12-10',
    status: 'open',
    expectedReimbursementMinorUnits: null,
    notes: null,
    createdAtUtc: NOW,
    updatedAtUtc: NOW,
    deletedAtUtc: null,
    ...overrides,
  };
}

describe('GroupsComponent', () => {
  const groupsSig = signal<ExpenseGroup[]>([]);
  const transactionsSig = signal<Transaction[]>([]);
  const purchasesSig = signal<CardPurchase[]>([]);
  const installmentsSig = signal<CardInstallment[]>([]);
  const linksSig = signal<ReimbursementLink[]>([]);
  const categoriesMapSig = signal<Map<string, Category>>(new Map());

  const undoAction$ = new Subject<void>();
  const snackOpenSpy = vi.fn(() => ({
    onAction: () => undoAction$.asObservable(),
  }));

  const toggleStatusSpy = vi.fn(async (id: string) => {
    groupsSig.update((list) =>
      list.map((g) =>
        g.id === id ? { ...g, status: g.status === 'open' ? 'settled' : 'open' } : g,
      ),
    );
  });

  const storeMock = {
    activeTransactions: computed(() => transactionsSig()),
    activeCardPurchases: computed(() => purchasesSig()),
    activeCardInstallments: computed(() => installmentsSig()),
    activeReimbursementLinks: computed(() => linksSig()),
    categoriesMap: computed(() => categoriesMapSig()),
    activeExpenseGroups: computed(() => groupsSig()),
    openExpenseGroups: computed(() => groupsSig().filter((g) => g.status === 'open')),
    settledExpenseGroups: computed(() => groupsSig().filter((g) => g.status === 'settled')),
    expenseGroupsMap: computed(() => new Map(groupsSig().map((g) => [g.id, g]))),
    owedToMe: computed(() => ({ items: [], totalPendingArs: 0, totalPendingUsd: 0 })),
    toggleExpenseGroupStatus: toggleStatusSpy,
    deleteReimbursementLink: vi.fn(),
  };

  beforeEach(async () => {
    groupsSig.set([
      makeGroup({ id: 'g-open', name: 'Asado Sabado', date: '2026-12-14', status: 'open' }),
      makeGroup({ id: 'g-settled', name: 'Padel Noviembre', date: '2026-11-20', status: 'settled' }),
    ]);
    transactionsSig.set([]);
    purchasesSig.set([]);
    installmentsSig.set([]);
    linksSig.set([]);
    toggleStatusSpy.mockClear();
    snackOpenSpy.mockClear();

    await TestBed.configureTestingModule({
      imports: [GroupsComponent],
      providers: [
        { provide: FinanceStoreService, useValue: storeMock },
        { provide: MatBottomSheet, useValue: { open: vi.fn() } },
        { provide: MatSnackBar, useValue: { open: snackOpenSpy } },
      ],
    }).compileComponents();
  });

  it('shows open groups as full cards and keeps settled groups collapsed in a separate section by default', () => {
    const fixture = TestBed.createComponent(GroupsComponent);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Asado Sabado');
    expect(text).toContain('Saldados');
    // Settled group is hidden until the Saldados section is expanded
    expect(text).not.toContain('Padel Noviembre');
    expect(fixture.componentInstance.settledSectionExpanded()).toBe(false);
  });

  it('expands the Saldadas section to show minimized settled rows and reveals details on row click', () => {
    const fixture = TestBed.createComponent(GroupsComponent);
    fixture.detectChanges();

    fixture.componentInstance.toggleSettledSection();
    fixture.detectChanges();

    let text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Padel Noviembre');
    expect(text).not.toContain('Reabrir');

    fixture.componentInstance.toggleSettledGroup('g-settled');
    fixture.detectChanges();

    text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Reabrir');
    expect(text).toContain('Pagado');
    expect(text).toContain('Recuperado');
  });

  it('moves a settled group out of open cards and shows an empty open-groups state when all are settled', async () => {
    const fixture = TestBed.createComponent(GroupsComponent);
    fixture.detectChanges();

    const openGroup = groupsSig().find((g) => g.id === 'g-open')!;
    await fixture.componentInstance.toggleGroupStatus(openGroup);
    fixture.detectChanges();

    expect(toggleStatusSpy).toHaveBeenCalledWith('g-open');
    expect(snackOpenSpy).toHaveBeenCalledWith('"Asado Sabado" pasó a Saldados', 'Deshacer', {
      duration: 4000,
    });

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('No tenés grupos abiertos');
    expect(text).not.toContain('Asado Sabado');
    expect(fixture.componentInstance.settledGroupSummaries().length).toBe(2);
  });
});
