import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  type CurrencyCode,
  formatMonthLabel,
  formatShortMonthYear,
} from '../../core/models/finance.models';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import { PrivacyService } from '../../core/services/privacy.service';
import { addMonths } from '../../core/utils/phase2-calculations';
import {
  computeCategoryBreakdown,
  computeLiquiditySeries,
  computeMonthlyEvolution,
  type StatsMode,
} from '../../core/utils/phase3-calculations';
import { AppIconComponent } from '../../shared/components/app-icon.component';
import { MoneyDisplayComponent } from '../../shared/components/money-display.component';

interface DonutSegment {
  color: string;
  dashArray: string;
  dashOffset: number;
  label: string;
}

@Component({
  selector: 'app-stats',
  standalone: true,
  imports: [RouterLink, AppIconComponent, MoneyDisplayComponent],
  template: `
    <div class="space-y-4">
      <!-- Header -->
      <div class="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 class="text-xl md:text-2xl font-bold tracking-tight">Estadísticas</h1>
          <p class="text-xs md:text-sm" style="color: var(--m3-on-surface-var)">
            Análisis mensual en modo Bruto vs. Neto (prorrateando devoluciones de grupos compartidos) y evolución histórica.
          </p>
        </div>

        <!-- Moneda -->
        <div class="flex gap-1 rounded-full p-1" style="background: var(--m3-surface-low)">
          <button
            type="button"
            (click)="currency.set('ARS')"
            class="rounded-full px-3.5 py-1.5 text-xs font-bold border-0 cursor-pointer"
            [style.background]="currency() === 'ARS' ? 'var(--m3-primary-container)' : 'transparent'"
            [style.color]="currency() === 'ARS' ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-var)'"
          >
            ARS
          </button>
          <button
            type="button"
            (click)="currency.set('USD')"
            class="rounded-full px-3.5 py-1.5 text-xs font-bold border-0 cursor-pointer"
            [style.background]="currency() === 'USD' ? 'var(--m3-usd-bg)' : 'transparent'"
            [style.color]="currency() === 'USD' ? 'var(--m3-usd-fg)' : 'var(--m3-on-surface-var)'"
          >
            USD
          </button>
        </div>
      </div>

      <!-- Selector de Mes + Switch Bruto / Neto -->
      <div class="m3-card p-3 flex items-center justify-between gap-3 flex-wrap">
        <div class="flex items-center gap-2">
          <button
            type="button"
            (click)="shiftMonth(-1)"
            class="flex h-8 w-8 items-center justify-center rounded-full border-0 cursor-pointer"
            style="background: var(--m3-surface-low); color: var(--m3-on-surface)"
          >
            <app-icon name="chevron-left" [size]="16" />
          </button>
          <span class="text-sm font-bold min-w-[130px] text-center">{{ selectedMonthLabel() }}</span>
          <button
            type="button"
            (click)="shiftMonth(1)"
            class="flex h-8 w-8 items-center justify-center rounded-full border-0 cursor-pointer"
            style="background: var(--m3-surface-low); color: var(--m3-on-surface)"
          >
            <app-icon name="chevron-right" [size]="16" />
          </button>
        </div>

        <!-- Switch Bruto vs Neto -->
        <div class="flex gap-1 rounded-full p-1" style="background: var(--m3-surface-low)">
          <button
            type="button"
            (click)="mode.set('net')"
            class="rounded-full px-3.5 py-1.5 text-xs font-bold border-0 cursor-pointer transition"
            [style.background]="mode() === 'net' ? 'var(--m3-lavender-bg)' : 'transparent'"
            [style.color]="mode() === 'net' ? 'var(--m3-lavender-fg)' : 'var(--m3-on-surface-var)'"
          >
            Neto (Consumo real)
          </button>
          <button
            type="button"
            (click)="mode.set('gross')"
            class="rounded-full px-3.5 py-1.5 text-xs font-bold border-0 cursor-pointer transition"
            [style.background]="mode() === 'gross' ? 'var(--m3-surface)' : 'transparent'"
            [style.color]="mode() === 'gross' ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-var)'"
          >
            Bruto (Caja)
          </button>
        </div>
      </div>

      <!-- KPIs del Mes -->
      <div class="grid grid-cols-2 md:grid-cols-4 gap-2.5">
        <div class="m3-card kpi-card p-3.5">
          <div class="text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">
            {{ mode() === 'net' ? 'Ingresos reales' : 'Ingresos brutos' }}
          </div>
          <div class="mt-1 kpi-money font-bold" style="color: var(--m3-positive-fg)">
            <app-money [minorUnits]="currentMonthPoint().inMinorUnits" [currency]="currency()" />
          </div>
        </div>

        <div class="m3-card kpi-card p-3.5">
          <div class="text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">
            {{ mode() === 'net' ? 'Consumo neto' : 'Salidas brutas' }}
          </div>
          <div class="mt-1 kpi-money font-bold" style="color: var(--m3-negative-fg)">
            <app-money [minorUnits]="breakdown().activeTotal" [currency]="currency()" />
          </div>
          @if (breakdown().reimbursedTotal > 0) {
            <div class="text-[10px] font-semibold" style="color: var(--m3-lavender-fg)">
              -{{ ' ' }}<app-money [minorUnits]="breakdown().reimbursedTotal" [currency]="currency()" /> devuelto
            </div>
          }
        </div>

        <div class="m3-card kpi-card p-3.5">
          <div class="text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">
            Balance del mes
          </div>
          <div
            class="mt-1 kpi-money font-bold"
            [style.color]="currentMonthPoint().balanceMinorUnits >= 0 ? 'var(--m3-positive-fg)' : 'var(--m3-negative-fg)'"
          >
            <app-money
              [minorUnits]="currentMonthPoint().balanceMinorUnits"
              [currency]="currency()"
              [showSign]="true"
            />
          </div>
        </div>

        <div class="m3-card p-3.5">
          <div class="text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">
            Tasa de ahorro
          </div>
          <div
            class="mt-1 text-base md:text-lg font-bold tabular-nums"
            [style.color]="(currentMonthPoint().savingsRatePct ?? 0) >= 0 ? 'var(--m3-positive-fg)' : 'var(--m3-negative-fg)'"
          >
            @if (currentMonthPoint().savingsRatePct !== null) {
              {{ currentMonthPoint().savingsRatePct!.toFixed(1) }}%
            } @else {
              —
            }
          </div>
        </div>
      </div>

      <!-- Distribución por Categoría -->
      <section class="m3-card p-4 md:p-5 space-y-4">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h2 class="text-sm font-bold">Distribución por categoría</h2>
            <p class="text-[11px]" style="color: var(--m3-on-surface-var)">
              {{ mode() === 'net'
                ? 'Las devoluciones a gastos y grupos se descuentan y prorratean automáticamente.'
                : 'Muestra la salida bruta real del bolsillo sin descontar devoluciones.' }}
            </p>
          </div>
          @if (selectedCategoryId() !== undefined) {
            <button
              type="button"
              (click)="selectedCategoryId.set(undefined)"
              class="text-xs font-bold bg-transparent border-0 cursor-pointer"
              style="color: var(--m3-primary)"
            >
              Cerrar detalle
            </button>
          }
        </div>

        @if (breakdown().rows.length === 0) {
          <div class="py-6 text-center text-xs" style="color: var(--m3-on-surface-var)">
            No hay egresos en {{ currency() }} registrados en {{ selectedMonthLabel() }}.
          </div>
        } @else {
          <div class="grid grid-cols-1 md:grid-cols-3 gap-5 items-center">
            <!-- Donut SVG -->
            <div class="flex flex-col items-center justify-center">
              <div class="relative h-44 w-44">
                <svg viewBox="0 0 120 120" class="h-full w-full -rotate-90">
                  <circle
                    cx="60"
                    cy="60"
                    r="44"
                    fill="none"
                    stroke="var(--m3-surface-low)"
                    stroke-width="18"
                  />
                  @for (seg of donutSegments(); track seg.label) {
                    <circle
                      cx="60"
                      cy="60"
                      r="44"
                      fill="none"
                      [attr.stroke]="seg.color"
                      stroke-width="18"
                      [attr.stroke-dasharray]="seg.dashArray"
                      [attr.stroke-dashoffset]="seg.dashOffset"
                    />
                  }
                </svg>
                <div class="absolute inset-0 flex flex-col items-center justify-center text-center px-4">
                  <span class="text-[10px] font-semibold uppercase" style="color: var(--m3-on-surface-var)">
                    {{ mode() === 'net' ? 'Neto' : 'Bruto' }}
                  </span>
                  <span class="text-sm font-bold leading-tight">
                    <app-money [minorUnits]="breakdown().activeTotal" [currency]="currency()" />
                  </span>
                </div>
              </div>
            </div>

            <!-- Barras por categoría (clicable para drill-down) -->
            <div class="md:col-span-2 space-y-2">
              @for (row of breakdown().rows; track row.categoryName) {
                <button
                  type="button"
                  (click)="toggleCategoryDrill(row.categoryId)"
                  class="w-full rounded-2xl p-2.5 text-left border-0 cursor-pointer transition"
                  [style.background]="selectedCategoryId() === row.categoryId ? 'var(--m3-surface-high)' : 'transparent'"
                  style="color: var(--m3-on-surface)"
                >
                  <div class="flex items-center justify-between gap-2 text-xs">
                    <div class="flex items-center gap-2 min-w-0">
                      <span
                        class="h-3 w-3 rounded-full shrink-0"
                        [style.background]="row.color"
                      ></span>
                      <span class="font-bold truncate">{{ row.categoryName }}</span>
                      <span class="text-[11px]" style="color: var(--m3-on-surface-var)">
                        ({{ row.transactionsCount }})
                      </span>
                    </div>
                    <div class="flex items-center gap-2 shrink-0 tabular-nums">
                      <span class="font-bold">
                        <app-money [minorUnits]="row.activeMinorUnits" [currency]="currency()" />
                      </span>
                      <span class="w-10 text-right text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">
                        {{ row.percentage.toFixed(1) }}%
                      </span>
                    </div>
                  </div>
                  <div
                    class="mt-1.5 h-2 w-full rounded-full overflow-hidden"
                    style="background: var(--m3-surface-low)"
                  >
                    <div
                      class="h-full rounded-full transition-all"
                      [style.width.%]="Math.max(2, row.percentage)"
                      [style.background]="row.color"
                    ></div>
                  </div>
                  @if (mode() === 'net' && row.reimbursedMinorUnits > 0) {
                    <div class="mt-1 text-[10px]" style="color: var(--m3-lavender-fg)">
                      Bruto: <app-money [minorUnits]="row.grossMinorUnits" [currency]="currency()" /> ·
                      Devuelto: -<app-money [minorUnits]="row.reimbursedMinorUnits" [currency]="currency()" />
                    </div>
                  }
                </button>
              }
            </div>
          </div>

          <!-- Drill-down movimientos de la categoría seleccionada -->
          @if (selectedCategoryId() !== undefined) {
            <div
              class="rounded-2xl p-3 space-y-2"
              style="background: var(--m3-surface-low); border: 1px solid var(--m3-outline)"
            >
              <div class="text-xs font-bold">
                Movimientos de {{ selectedCategoryName() }} en {{ selectedMonthLabel() }}
              </div>
              <div class="divide-y" style="border-color: var(--m3-outline)">
                @for (tx of drillTransactions(); track tx.id) {
                  <div class="flex items-center justify-between py-2 text-xs">
                    <div>
                      <span class="font-semibold">{{ tx.description }}</span>
                      <span class="ml-1.5 text-[11px]" style="color: var(--m3-on-surface-var)">
                        {{ tx.date }}
                      </span>
                    </div>
                    <strong class="tabular-nums">
                      <app-money [minorUnits]="tx.amountMinorUnits" [currency]="tx.currency" />
                    </strong>
                  </div>
                }
              </div>
            </div>
          }
        }
      </section>

      <!-- Evolución Histórica Mensual -->
      <section class="m3-card p-4 md:p-5 space-y-4">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h2 class="text-sm font-bold">Evolución mensual ({{ currency() }})</h2>
            <p class="text-[11px]" style="color: var(--m3-on-surface-var)">
              Ingresos vs. {{ mode() === 'net' ? 'Consumo neto' : 'Egresos brutos' }}. Tocá un mes para inspeccionarlo.
            </p>
          </div>
          <div class="flex gap-1">
            <button
              type="button"
              (click)="evolutionMonths.set(6)"
              class="rounded-full px-3 py-1 text-xs font-bold border-0 cursor-pointer"
              [style.background]="evolutionMonths() === 6 ? 'var(--m3-primary-container)' : 'var(--m3-surface-low)'"
              [style.color]="evolutionMonths() === 6 ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-var)'"
            >
              6m
            </button>
            <button
              type="button"
              (click)="evolutionMonths.set(12)"
              class="rounded-full px-3 py-1 text-xs font-bold border-0 cursor-pointer"
              [style.background]="evolutionMonths() === 12 ? 'var(--m3-primary-container)' : 'var(--m3-surface-low)'"
              [style.color]="evolutionMonths() === 12 ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-var)'"
            >
              12m
            </button>
          </div>
        </div>

        <!-- Gráfico de Barras Agrupadas -->
        <div class="grid gap-2 items-end pt-2" [style.gridTemplateColumns]="'repeat(' + evolution().length + ', minmax(0, 1fr))'">
          @for (pt of evolution(); track pt.year + '-' + pt.month) {
            <button
              type="button"
              (click)="selectMonth(pt.year, pt.month)"
              class="flex flex-col items-center gap-1.5 bg-transparent border-0 cursor-pointer p-1 rounded-xl transition hover:opacity-85"
              [style.background]="pt.year === selectedYear() && pt.month === selectedMonth() ? 'var(--m3-surface-low)' : 'transparent'"
              style="color: var(--m3-on-surface)"
            >
              <div class="flex items-end justify-center gap-1 h-28 w-full">
                <div
                  class="w-2.5 sm:w-3.5 rounded-t-md transition-all"
                  style="background: var(--m3-positive-fg)"
                  [style.height.%]="barHeightPct(pt.inMinorUnits, maxEvolutionValue())"
                  title="Ingresos"
                ></div>
                <div
                  class="w-2.5 sm:w-3.5 rounded-t-md transition-all"
                  style="background: var(--m3-negative-fg)"
                  [style.height.%]="barHeightPct(pt.outActiveMinorUnits, maxEvolutionValue())"
                  title="Egresos"
                ></div>
              </div>
              <span class="text-[10px] font-bold truncate">
                {{ formatShortMonth(pt.year, pt.month) }}
              </span>
            </button>
          }
        </div>

        <div class="flex items-center justify-center gap-4 text-[11px]" style="color: var(--m3-on-surface-var)">
          <span class="inline-flex items-center gap-1.5">
            <span class="h-2.5 w-2.5 rounded-sm" style="background: var(--m3-positive-fg)"></span>
            Ingresos
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="h-2.5 w-2.5 rounded-sm" style="background: var(--m3-negative-fg)"></span>
            {{ mode() === 'net' ? 'Consumo neto' : 'Egresos brutos' }}
          </span>
        </div>
      </section>

      <!-- Evolución de Liquidez -->
      <section class="m3-card p-4 md:p-5 space-y-3">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h2 class="text-sm font-bold">Evolución de liquidez (últimos 6 meses)</h2>
            <p class="text-[11px]" style="color: var(--m3-on-surface-var)">
              Saldos acumulados al cierre de cada mes en Efectivo, Digital Pesos y USD.
            </p>
          </div>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse text-xs">
            <thead>
              <tr style="color: var(--m3-on-surface-var); border-bottom: 1px solid var(--m3-outline)">
                <th class="py-2 pr-2 font-bold">Mes</th>
                <th class="py-2 px-2 font-bold text-right">Efectivo</th>
                <th class="py-2 px-2 font-bold text-right">Digital ARS</th>
                <th class="py-2 pl-2 font-bold text-right">USD</th>
              </tr>
            </thead>
            <tbody class="divide-y" style="border-color: var(--m3-outline)">
              @for (lp of liquidity(); track lp.year + '-' + lp.month) {
                <tr>
                  <td class="py-2.5 pr-2 font-bold">{{ formatShortMonth(lp.year, lp.month) }}</td>
                  <td class="py-2.5 px-2 text-right font-semibold tabular-nums" style="color: var(--m3-cash-fg)">
                    <app-money [minorUnits]="lp.cashArs" currency="ARS" />
                  </td>
                  <td class="py-2.5 px-2 text-right font-semibold tabular-nums" style="color: var(--m3-digital-fg)">
                    <app-money [minorUnits]="lp.digitalArs" currency="ARS" />
                  </td>
                  <td class="py-2.5 pl-2 text-right font-semibold tabular-nums" style="color: var(--m3-usd-fg)">
                    <app-money [minorUnits]="lp.usdDigital" currency="USD" />
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>

      <!-- Accesos rápidos relacionados -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <a
          routerLink="/tarjetas"
          class="m3-card p-3.5 flex items-center justify-between no-underline"
          style="color: var(--m3-on-surface)"
        >
          <span class="text-xs font-bold">Ver proyección futura de tarjetas</span>
          <span class="text-xs font-bold" style="color: var(--m3-primary)">Ir →</span>
        </a>
        <a
          routerLink="/fijos"
          class="m3-card p-3.5 flex items-center justify-between no-underline"
          style="color: var(--m3-on-surface)"
        >
          <span class="text-xs font-bold">Ver inflación y variación % de fijos</span>
          <span class="text-xs font-bold" style="color: var(--m3-primary)">Ir →</span>
        </a>
      </div>
    </div>
  `,
})
export class StatsComponent {
  readonly store = inject(FinanceStoreService);
  readonly privacy = inject(PrivacyService);
  readonly Math = Math;

  private readonly now = new Date();
  readonly selectedYear = signal<number>(this.now.getFullYear());
  readonly selectedMonth = signal<number>(this.now.getMonth() + 1);
  readonly currency = signal<CurrencyCode>('ARS');
  readonly mode = signal<StatsMode>('net');
  readonly evolutionMonths = signal<number>(6);
  readonly selectedCategoryId = signal<string | null | undefined>(undefined);

  readonly selectedMonthLabel = computed(() =>
    formatMonthLabel(this.selectedYear(), this.selectedMonth()),
  );

  readonly breakdown = computed(() =>
    computeCategoryBreakdown(
      this.selectedYear(),
      this.selectedMonth(),
      this.currency(),
      this.mode(),
      this.store.activeTransactions(),
      this.store.activeReimbursementLinks(),
      this.store.categoriesMap(),
    ),
  );

  readonly evolution = computed(() =>
    computeMonthlyEvolution(
      this.selectedYear(),
      this.selectedMonth(),
      this.evolutionMonths(),
      this.currency(),
      this.mode(),
      this.store.activeTransactions(),
      this.store.activeReimbursementLinks(),
      this.store.categoriesMap(),
    ),
  );

  readonly currentMonthPoint = computed(() => {
    const list = this.evolution();
    return (
      list[list.length - 1] ?? {
        year: this.selectedYear(),
        month: this.selectedMonth(),
        inMinorUnits: 0,
        outGrossMinorUnits: 0,
        outNetMinorUnits: 0,
        outActiveMinorUnits: 0,
        balanceMinorUnits: 0,
        savingsRatePct: null,
      }
    );
  });

  readonly maxEvolutionValue = computed(() =>
    this.evolution().reduce(
      (m, pt) => Math.max(m, pt.inMinorUnits, pt.outActiveMinorUnits),
      0,
    ),
  );

  readonly liquidity = computed(() =>
    computeLiquiditySeries(
      this.selectedYear(),
      this.selectedMonth(),
      6,
      this.store.activeTransactions(),
      this.store.originsMap(),
    ),
  );

  readonly donutSegments = computed<DonutSegment[]>(() => {
    const rows = this.breakdown().rows.filter((r) => r.activeMinorUnits > 0);
    const total = this.breakdown().activeTotal;
    if (total <= 0) return [];
    const circumference = 2 * Math.PI * 44;
    let accumulated = 0;

    return rows.map((row) => {
      const length = (row.activeMinorUnits / total) * circumference;
      const offset = -accumulated;
      accumulated += length;
      return {
        color: row.color,
        dashArray: `${length} ${circumference - length}`,
        dashOffset: offset,
        label: row.categoryName,
      };
    });
  });

  readonly selectedCategoryName = computed(() => {
    const id = this.selectedCategoryId();
    if (id === undefined) return '';
    if (id === null) return 'Sin categoría';
    return this.store.categoriesMap().get(id)?.name ?? 'Categoría';
  });

  readonly drillTransactions = computed(() => {
    const catId = this.selectedCategoryId();
    if (catId === undefined) return [];
    const prefix = `${this.selectedYear()}-${String(this.selectedMonth()).padStart(2, '0')}`;
    return this.store
      .activeTransactions()
      .filter(
        (t) =>
          t.type === 'out' &&
          t.currency === this.currency() &&
          t.date.startsWith(prefix) &&
          t.categoryId === catId,
      );
  });

  shiftMonth(delta: number): void {
    const next = addMonths(this.selectedYear(), this.selectedMonth(), delta);
    this.selectedYear.set(next.year);
    this.selectedMonth.set(next.month);
    this.selectedCategoryId.set(undefined);
  }

  selectMonth(year: number, month: number): void {
    this.selectedYear.set(year);
    this.selectedMonth.set(month);
    this.selectedCategoryId.set(undefined);
  }

  toggleCategoryDrill(catId: string | null): void {
    this.selectedCategoryId.set(this.selectedCategoryId() === catId ? undefined : catId);
  }

  barHeightPct(value: number, max: number): number {
    if (max <= 0 || value <= 0) return 2;
    return Math.max(4, Math.round((value / max) * 100));
  }

  formatShortMonth(year: number, month: number): string {
    return formatShortMonthYear(year, month);
  }
}
