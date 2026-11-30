import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatBottomSheet } from '@angular/material/bottom-sheet';
import {
  type CurrencyCode,
  formatMonthLabel,
  type Transaction,
  type TransactionType,
} from '../../core/models/finance.models';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import { AppIconComponent } from '../../shared/components/app-icon.component';
import { MoneyDisplayComponent } from '../../shared/components/money-display.component';
import { TransactionFormSheetComponent } from '../../shared/components/transaction-form-sheet.component';

@Component({
  selector: 'app-transactions',
  standalone: true,
  imports: [FormsModule, AppIconComponent, MoneyDisplayComponent],
  template: `
    <div class="space-y-4">
      <!-- Month switcher -->
      <div class="m3-card flex items-center justify-between px-3 py-2.5">
        <button
          type="button"
          (click)="shiftMonth(-1)"
          class="flex h-9 w-9 items-center justify-center rounded-full border-0 cursor-pointer"
          style="background: var(--m3-surface-low); color: var(--m3-on-surface)"
          aria-label="Mes anterior"
        >
          <app-icon name="chevron-left" [size]="18" />
        </button>

        <div class="text-center">
          <div class="text-sm font-bold">{{ monthLabel() }}</div>
          <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
            {{ filteredTransactions().length }} movimientos
          </div>
        </div>

        <button
          type="button"
          (click)="shiftMonth(1)"
          class="flex h-9 w-9 items-center justify-center rounded-full border-0 cursor-pointer"
          style="background: var(--m3-surface-low); color: var(--m3-on-surface)"
          aria-label="Mes siguiente"
        >
          <app-icon name="chevron-right" [size]="18" />
        </button>
      </div>

      <!-- Month Totals -->
      <div class="grid grid-cols-3 gap-2">
        <div class="m3-card kpi-card p-3">
          <div class="text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">Ingresos ARS</div>
          <div class="mt-0.5 kpi-money font-bold" style="color: var(--m3-positive-fg)">
            <app-money [minorUnits]="monthSummary().inArs" currency="ARS" />
          </div>
        </div>
        <div class="m3-card kpi-card p-3">
          <div class="text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">Salidas ARS</div>
          <div class="mt-0.5 kpi-money font-bold" style="color: var(--m3-negative-fg)">
            <app-money [minorUnits]="monthSummary().outArs" currency="ARS" />
          </div>
        </div>
        <div class="m3-card kpi-card p-3">
          <div class="text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">Balance ARS</div>
          <div
            class="mt-0.5 kpi-money font-bold"
            [style.color]="monthSummary().netArs >= 0 ? 'var(--m3-positive-fg)' : 'var(--m3-negative-fg)'"
          >
            <app-money [minorUnits]="monthSummary().netArs" currency="ARS" [showSign]="true" />
          </div>
        </div>
      </div>

      <!-- Search + Filter chips -->
      <div class="space-y-2.5">
        <input
          type="search"
          [ngModel]="search()"
          (ngModelChange)="search.set($event)"
          placeholder="Buscar por nombre, nota o categoría..."
          class="w-full rounded-2xl px-4 py-2.5 text-sm outline-none"
          style="background: var(--m3-surface); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
        />

        <div class="flex flex-wrap gap-1.5">
          @for (curr of currencyFilters; track curr.value) {
            <button
              type="button"
              (click)="currencyFilter.set(curr.value)"
              class="rounded-full px-3 py-1.5 text-xs font-semibold cursor-pointer"
              [style.background]="currencyFilter() === curr.value ? 'var(--m3-primary-container)' : 'var(--m3-surface)'"
              [style.color]="currencyFilter() === curr.value ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-var)'"
              [style.border]="currencyFilter() === curr.value ? '1px solid transparent' : '1px solid var(--m3-outline)'"
            >
              {{ curr.label }}
            </button>
          }

          @for (tf of typeFilters; track tf.value) {
            <button
              type="button"
              (click)="typeFilter.set(typeFilter() === tf.value ? 'all' : tf.value)"
              class="rounded-full px-3 py-1.5 text-xs font-semibold cursor-pointer"
              [style.background]="typeFilter() === tf.value ? 'var(--m3-lavender-bg)' : 'var(--m3-surface)'"
              [style.color]="typeFilter() === tf.value ? 'var(--m3-lavender-fg)' : 'var(--m3-on-surface-var)'"
              [style.border]="typeFilter() === tf.value ? '1px solid transparent' : '1px solid var(--m3-outline)'"
            >
              {{ tf.label }}
            </button>
          }

          <select
            [ngModel]="originFilter()"
            (ngModelChange)="originFilter.set($event)"
            class="rounded-full px-3 py-1.5 text-xs font-semibold outline-none"
            style="background: var(--m3-surface); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
          >
            <option value="all">Todos los orígenes</option>
            @for (o of store.activeOrigins(); track o.id) {
              <option [value]="o.id">{{ o.name }}</option>
            }
          </select>

          <select
            [ngModel]="categoryFilter()"
            (ngModelChange)="categoryFilter.set($event)"
            class="rounded-full px-3 py-1.5 text-xs font-semibold outline-none"
            style="background: var(--m3-surface); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
          >
            <option value="all">Todas las categorías</option>
            @for (c of store.activeCategories(); track c.id) {
              <option [value]="c.id">{{ c.name }}</option>
            }
          </select>
        </div>
      </div>

      <!-- Grouped by Date -->
      @if (groupedByDate().length === 0) {
        <div class="m3-card p-8 text-center">
          <p class="text-sm font-semibold">Sin movimientos en este filtro</p>
          <p class="mt-1 text-xs" style="color: var(--m3-on-surface-var)">
            Cambiá de mes o registrá un movimiento nuevo con el botón <strong>+</strong>.
          </p>
        </div>
      } @else {
        @for (group of groupedByDate(); track group.date) {
          <div>
            <div class="mb-1.5 px-1 text-xs font-bold uppercase tracking-wide" style="color: var(--m3-on-surface-var)">
              {{ formatDateHeader(group.date) }}
            </div>
            <div class="m3-card divide-y" style="border-color: var(--m3-outline)">
              @for (tx of group.items; track tx.id) {
                <button
                  type="button"
                  (click)="openEdit(tx)"
                  class="flex w-full items-center justify-between gap-3 px-4 py-3 text-left bg-transparent border-0 cursor-pointer hover:opacity-85 transition"
                  style="color: var(--m3-on-surface)"
                >
                  <div class="min-w-0">
                    <div class="truncate text-sm font-semibold">{{ tx.description }}</div>
                    <div class="text-xs truncate" style="color: var(--m3-on-surface-var)">
                      {{ describeTx(tx) }}
                    </div>
                  </div>
                  <div class="text-right shrink-0">
                    <div
                      class="text-sm font-bold"
                      [style.color]="
                        tx.type === 'in'
                          ? 'var(--m3-positive-fg)'
                          : tx.type === 'out'
                            ? 'var(--m3-negative-fg)'
                            : 'var(--m3-on-surface)'
                      "
                    >
                      <app-money
                        [minorUnits]="tx.type === 'out' ? -tx.amountMinorUnits : tx.amountMinorUnits"
                        [currency]="tx.currency"
                        [showSign]="tx.type === 'in'"
                      />
                    </div>
                    @if (tx.type === 'exchange' && tx.destinationAmountMinorUnits) {
                      <div class="text-[11px] font-semibold" style="color: var(--m3-positive-fg)">
                        +<app-money
                          [minorUnits]="tx.destinationAmountMinorUnits"
                          [currency]="tx.destinationCurrency ?? 'USD'"
                        />
                      </div>
                    }
                  </div>
                </button>
              }
            </div>
          </div>
        }
      }
    </div>
  `,
})
export class TransactionsComponent {
  readonly store = inject(FinanceStoreService);
  private readonly bottomSheet = inject(MatBottomSheet);

  private readonly now = new Date();
  readonly year = signal(this.now.getFullYear());
  readonly month = signal(this.now.getMonth() + 1); // 1..12

  readonly search = signal('');
  readonly currencyFilter = signal<'all' | CurrencyCode>('all');
  readonly typeFilter = signal<'all' | TransactionType>('all');
  readonly originFilter = signal<string>('all');
  readonly categoryFilter = signal<string>('all');

  readonly currencyFilters: { value: 'all' | CurrencyCode; label: string }[] = [
    { value: 'all', label: 'Todas' },
    { value: 'ARS', label: 'ARS' },
    { value: 'USD', label: 'USD' },
  ];

  readonly typeFilters: { value: TransactionType; label: string }[] = [
    { value: 'out', label: 'Salidas' },
    { value: 'in', label: 'Entradas' },
    { value: 'transfer', label: 'Transfer.' },
    { value: 'exchange', label: 'Cambio USD' },
  ];

  readonly monthLabel = computed(() => formatMonthLabel(this.year(), this.month()));
  readonly monthSummary = computed(() => this.store.getMonthlySummary(this.year(), this.month()));

  readonly filteredTransactions = computed(() => {
    const prefix = `${this.year()}-${String(this.month()).padStart(2, '0')}`;
    const q = this.search().trim().toLowerCase();
    const curr = this.currencyFilter();
    const tf = this.typeFilter();
    const of = this.originFilter();
    const cf = this.categoryFilter();
    const cMap = this.store.categoriesMap();
    const oMap = this.store.originsMap();

    return this.store.activeTransactions().filter((tx) => {
      if (!tx.date.startsWith(prefix)) return false;
      if (curr !== 'all' && tx.currency !== curr && tx.destinationCurrency !== curr) return false;
      if (tf !== 'all' && tx.type !== tf) return false;
      if (of !== 'all' && tx.originId !== of && tx.destinationOriginId !== of) return false;
      if (cf !== 'all' && tx.categoryId !== cf) return false;

      if (q) {
        const catName = tx.categoryId ? cMap.get(tx.categoryId)?.name.toLowerCase() ?? '' : '';
        const origName = oMap.get(tx.originId)?.name.toLowerCase() ?? '';
        const match =
          tx.description.toLowerCase().includes(q) ||
          (tx.notes?.toLowerCase().includes(q) ?? false) ||
          catName.includes(q) ||
          origName.includes(q);
        if (!match) return false;
      }
      return true;
    });
  });

  readonly groupedByDate = computed(() => {
    const groups = new Map<string, Transaction[]>();
    for (const tx of this.filteredTransactions()) {
      const list = groups.get(tx.date) ?? [];
      list.push(tx);
      groups.set(tx.date, list);
    }
    return [...groups.entries()].map(([date, items]) => ({ date, items }));
  });

  shiftMonth(delta: number): void {
    let m = this.month() + delta;
    let y = this.year();
    if (m < 1) {
      m = 12;
      y -= 1;
    } else if (m > 12) {
      m = 1;
      y += 1;
    }
    this.year.set(y);
    this.month.set(m);
  }

  openEdit(tx: Transaction): void {
    this.bottomSheet.open(TransactionFormSheetComponent, {
      panelClass: 'gastos-bottom-sheet',
      data: { transaction: tx },
    });
  }

  formatDateHeader(isoDate: string): string {
    const [y, m, d] = isoDate.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return new Intl.DateTimeFormat('es-AR', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).format(dt);
  }

  describeTx(tx: Transaction): string {
    const oMap = this.store.originsMap();
    const cMap = this.store.categoriesMap();
    const originName = oMap.get(tx.originId)?.name ?? 'Origen';
    if (tx.type === 'transfer') {
      const dest = tx.destinationOriginId ? oMap.get(tx.destinationOriginId)?.name : '';
      return `Transferencia · ${originName} → ${dest}`;
    }
    if (tx.type === 'exchange') {
      return `Cambio USD · ${originName}`;
    }
    const cat = tx.categoryId ? cMap.get(tx.categoryId)?.name : 'Sin categoría';
    return `${cat} · ${originName}`;
  }
}
