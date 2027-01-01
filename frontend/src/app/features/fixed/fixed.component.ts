import { Component, computed, inject, signal } from '@angular/core';
import { MatBottomSheet } from '@angular/material/bottom-sheet';
import { RouterLink } from '@angular/router';
import {
  type FixedEntry,
  type FixedEntryStatus,
  type FixedExpense,
  type FixedGroup,
  formatMonthLabel,
  formatShortMonthYear,
  SHORT_MONTH_NAMES,
} from '../../core/models/finance.models';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import { NumberFormatService } from '../../core/services/number-format.service';
import { PrivacyService } from '../../core/services/privacy.service';
import {
  addMonths,
  computeMonthlyVariationPercent,
  formatFixedValidityLabel,
  getDeferredFixedCarryoverMonths,
  getFixedChargeDatesInStatement,
  getSuggestedFixedAmount,
  isFixedExpenseInPeriod,
  isFixedExpenseInYear,
  pesifyUsdMinorUnits,
} from '../../core/utils/phase2-calculations';
import { AppIconComponent } from '../../shared/components/app-icon.component';
import { MoneyDisplayComponent } from '../../shared/components/money-display.component';
import { FixedExpenseSheetComponent } from './fixed-expense-sheet.component';
import { FixedPaySheetComponent } from './fixed-pay-sheet.component';

type FixedTab = 'checklist' | 'grid' | 'variation';

interface ChecklistRow {
  expense: FixedExpense;
  group: FixedGroup | null;
  entry: FixedEntry | null;
  status: FixedEntryStatus;
  amountMinorUnits: number;
  isEstimated: boolean;
  prevAmountMinorUnits: number | null;
  variationPct: number | null;
  cardName: string | null;
  chargeCount: number;
  chargeDateLabels: string[];
  skippedByCardClosing: boolean;
  validityLabel: string | null;
}

@Component({
  selector: 'app-fixed',
  standalone: true,
  imports: [RouterLink, AppIconComponent, MoneyDisplayComponent],
  template: `
    <div class="space-y-4">
      <!-- Header -->
      <div class="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 class="text-xl md:text-2xl font-bold tracking-tight">Fijos Mensuales y Anuales</h1>
          <p class="text-xs md:text-sm" style="color: var(--m3-on-surface-var)">
            Servicios, impuestos y suscripciones con pago directo o débito automático en tarjeta.
          </p>
        </div>
        <button
          type="button"
          (click)="openNewFixed('monthly')"
          class="inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-bold border-0 cursor-pointer"
          style="background: var(--m3-primary); color: var(--m3-primary-fg)"
        >
          <app-icon name="plus" [size]="16" />
          Nuevo fijo
        </button>
      </div>

      <!-- Tabs -->
      <div class="grid grid-cols-3 gap-1 rounded-full p-1" style="background: var(--m3-surface-low)">
        <button
          type="button"
          (click)="activeTab.set('checklist')"
          class="rounded-full py-2 text-xs font-bold border-0 cursor-pointer transition"
          [style.background]="activeTab() === 'checklist' ? 'var(--m3-surface)' : 'transparent'"
          [style.color]="activeTab() === 'checklist' ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-var)'"
        >
          Checklist mes
        </button>
        <button
          type="button"
          (click)="activeTab.set('grid')"
          class="rounded-full py-2 text-xs font-bold border-0 cursor-pointer transition"
          [style.background]="activeTab() === 'grid' ? 'var(--m3-surface)' : 'transparent'"
          [style.color]="activeTab() === 'grid' ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-var)'"
        >
          Grilla 12m
        </button>
        <button
          type="button"
          (click)="activeTab.set('variation')"
          class="rounded-full py-2 text-xs font-bold border-0 cursor-pointer transition"
          [style.background]="activeTab() === 'variation' ? 'var(--m3-surface)' : 'transparent'"
          [style.color]="activeTab() === 'variation' ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-var)'"
        >
          Anuales & Var %
        </button>
      </div>

      <!-- ================================================================ -->
      <!-- TAB 1: CHECKLIST MENSUAL                                         -->
      <!-- ================================================================ -->
      @if (activeTab() === 'checklist') {
        <!-- Selector de Mes -->
        <div class="m3-card p-3 flex items-center justify-between">
          <button
            type="button"
            (click)="shiftMonth(-1)"
            class="flex h-9 w-9 items-center justify-center rounded-full border-0 cursor-pointer"
            style="background: var(--m3-surface-low); color: var(--m3-on-surface)"
          >
            <app-icon name="chevron-left" [size]="18" />
          </button>
          <div class="text-center">
            <div class="text-sm font-bold">{{ selectedMonthLabel() }}</div>
            @if (!isCurrentMonthSelected()) {
              <button
                type="button"
                (click)="goToCurrentMonth()"
                class="text-[11px] font-semibold bg-transparent border-0 cursor-pointer"
                style="color: var(--m3-primary)"
              >
                Volver al mes actual
              </button>
            }
          </div>
          <button
            type="button"
            (click)="shiftMonth(1)"
            class="flex h-9 w-9 items-center justify-center rounded-full border-0 cursor-pointer"
            style="background: var(--m3-surface-low); color: var(--m3-on-surface)"
          >
            <app-icon name="chevron-right" [size]="18" />
          </button>
        </div>

        <!-- KPIs del Mes -->
        <div class="grid grid-cols-3 gap-2">
          <div class="m3-card kpi-card p-3">
            <div class="text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">
              Total mes (ARS)
            </div>
            <div class="mt-1 kpi-money font-bold">
              <app-money [minorUnits]="monthSummary().totalArs" currency="ARS" />
            </div>
            @if (monthSummary().totalUsd > 0) {
              <div class="text-[11px] font-semibold" style="color: var(--m3-usd-fg)">
                + <app-money [minorUnits]="monthSummary().totalUsd" currency="USD" />
              </div>
            }
          </div>

          <div class="m3-card p-3.5">
            <div class="text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">
              Progreso
            </div>
            <div class="mt-1 text-base font-bold tabular-nums">
              {{ paidRows().length }} / {{ pendingRows().length + paidRows().length }}
            </div>
            <div
              class="text-[11px] font-semibold"
              [style.color]="pendingRows().length === 0 ? 'var(--m3-positive-fg)' : 'var(--m3-amber-fg)'"
            >
              {{ pendingRows().length === 0 ? 'Todo al día' : pendingRows().length + ' pendientes' }}
            </div>
          </div>

          <div class="m3-card p-3.5">
            <div class="text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">
              Var. vs mes ant.
            </div>
            <div
              class="mt-1 text-base font-bold tabular-nums"
              [style.color]="variationColor(monthSummary().variationPct)"
            >
              {{ formatVariation(monthSummary().variationPct) }}
            </div>
            <div class="text-[10px]" style="color: var(--m3-on-surface-var)">
              Fijos ARS
            </div>
          </div>
        </div>

        @if (allMonthlyExpenses().length === 0) {
          <div class="m3-card p-6 text-center space-y-3">
            <div
              class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl"
              style="background: var(--m3-amber-bg); color: var(--m3-amber-fg)"
            >
              <app-icon name="calendar" [size]="22" />
            </div>
            <div>
              <p class="text-sm font-bold">Todavía no cargaste gastos fijos</p>
              <p class="mt-1 text-xs" style="color: var(--m3-on-surface-var)">
                Cargá tus servicios (Alquiler, Luz, Expensas), impuestos (Monotributo) o suscripciones en tarjeta (Seguro Auto, Max, Claude, ChatGPT+).
              </p>
            </div>
            <button
              type="button"
              (click)="openNewFixed('monthly')"
              class="rounded-full px-4 py-2 text-xs font-bold border-0 cursor-pointer"
              style="background: var(--m3-primary-container); color: var(--m3-on-primary-container)"
            >
              + Crear primer gasto fijo
            </button>
          </div>
        } @else if (checklistRows().length === 0) {
          <div class="m3-card p-6 text-center space-y-2">
            <p class="text-sm font-bold">Sin gastos fijos vigentes en {{ selectedMonthLabel() }}</p>
            <p class="text-xs" style="color: var(--m3-on-surface-var)">
              Tus gastos fijos tienen vigencia en otros períodos. Cambiá de mes o editá sus fechas desde la grilla 12m.
            </p>
          </div>
        } @else {
          <!-- Pendientes -->
          @if (pendingRows().length > 0) {
            <section class="space-y-2">
              <div class="flex items-center justify-between px-1">
                <h2 class="text-xs font-bold uppercase tracking-wide" style="color: var(--m3-amber-fg)">
                  Pendientes ({{ pendingRows().length }})
                </h2>
                <span class="text-[11px]" style="color: var(--m3-on-surface-var)">
                  Ordenados por vencimiento
                </span>
              </div>

              <div class="m3-card divide-y" style="border-color: var(--m3-outline)">
                @for (row of pendingRows(); track row.expense.id) {
                  <div class="flex items-center justify-between gap-3 px-4 py-3.5">
                    <button
                      type="button"
                      (click)="openEditFixed(row.expense)"
                      class="flex items-start gap-3 min-w-0 flex-1 text-left bg-transparent border-0 cursor-pointer p-0"
                      style="color: var(--m3-on-surface)"
                    >
                      <span
                        class="mt-1.5 h-2.5 w-2.5 rounded-full shrink-0"
                        [style.background]="row.group?.color ?? '#4357A6'"
                      ></span>
                      <div class="min-w-0">
                        <div class="flex items-center gap-1.5 flex-wrap">
                          <span class="truncate text-sm font-bold">{{ row.expense.name }}</span>
                          @if (row.expense.paymentMode === 'credit_card') {
                            <span
                              class="rounded-full px-2 py-0.5 text-[10px] font-bold"
                              style="background: var(--m3-terracotta-bg); color: var(--m3-terracotta-fg)"
                            >
                              {{ row.cardName }}
                            </span>
                            @if (row.chargeCount >= 2) {
                              <span
                                class="rounded-full px-2 py-0.5 text-[10px] font-bold"
                                style="background: var(--m3-amber-bg); color: var(--m3-amber-fg)"
                              >
                                x{{ row.chargeCount }} cobros
                              </span>
                            }
                          }
                          @if (row.variationPct !== null) {
                            <span
                              class="rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums"
                              [style.background]="row.variationPct > 0 ? 'var(--m3-negative-bg)' : 'var(--m3-positive-bg)'"
                              [style.color]="row.variationPct > 0 ? 'var(--m3-negative-fg)' : 'var(--m3-positive-fg)'"
                            >
                              {{ formatVariation(row.variationPct) }}
                            </span>
                          }
                        </div>
                        <div class="mt-0.5 text-[11px]" style="color: var(--m3-on-surface-var)">
                          {{ row.group?.name ?? 'Sin grupo' }}
                          @if (row.expense.paymentMode === 'credit_card' && row.chargeDateLabels.length > 0) {
                            · Cobro día {{ row.expense.dueDay }} (impacta {{ row.chargeDateLabels.join(' y ') }})
                          } @else if (row.expense.dueDay) {
                            · {{ row.expense.paymentMode === 'credit_card' ? 'Cobro' : 'Vence' }} día {{ row.expense.dueDay }}
                          }
                          @if (row.validityLabel) {
                            · {{ row.validityLabel }}
                          }
                          @if (row.expense.notes) {
                            · {{ row.expense.notes }}
                          }
                        </div>
                      </div>
                    </button>

                    <div class="flex items-center gap-2 shrink-0">
                      <div class="text-right">
                        @if (row.amountMinorUnits > 0) {
                          <div
                            class="text-sm font-bold"
                            [style.color]="row.expense.currency === 'USD' ? 'var(--m3-usd-fg)' : 'var(--m3-on-surface)'"
                          >
                            <app-money
                              [minorUnits]="row.amountMinorUnits"
                              [currency]="row.expense.currency"
                            />
                          </div>
                          @if (row.isEstimated) {
                            <div class="text-[10px]" style="color: var(--m3-on-surface-var)">estimado</div>
                          }
                        } @else {
                          <div class="text-xs" style="color: var(--m3-on-surface-var)">Sin monto</div>
                        }
                      </div>

                      @if (row.expense.paymentMode === 'direct') {
                        <button
                          type="button"
                          (click)="openPaySheet(row, 'paid')"
                          class="rounded-full px-3 py-1.5 text-xs font-bold border-0 cursor-pointer"
                          style="background: var(--m3-positive-bg); color: var(--m3-positive-fg)"
                        >
                          Pagar
                        </button>
                      } @else {
                        <button
                          type="button"
                          (click)="openPaySheet(row, 'pending')"
                          class="rounded-full px-3 py-1.5 text-xs font-bold border-0 cursor-pointer"
                          style="background: var(--m3-surface-low); color: var(--m3-on-surface)"
                          title="Actualizar monto del mes o cambiar estado"
                        >
                          Monto
                        </button>
                      }
                    </div>
                  </div>
                }
              </div>
            </section>
          }

          <!-- Pagados -->
          @if (paidRows().length > 0) {
            <section class="space-y-2">
              <h2 class="px-1 text-xs font-bold uppercase tracking-wide" style="color: var(--m3-positive-fg)">
                Pagados ({{ paidRows().length }})
              </h2>
              <div class="m3-card divide-y" style="border-color: var(--m3-outline)">
                @for (row of paidRows(); track row.expense.id) {
                  <button
                    type="button"
                    (click)="openPaySheet(row, 'paid')"
                    class="flex w-full items-center justify-between gap-3 px-4 py-3 text-left bg-transparent border-0 cursor-pointer hover:opacity-85 transition"
                    style="color: var(--m3-on-surface)"
                  >
                    <div class="flex items-center gap-3 min-w-0">
                      <div
                        class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                        style="background: var(--m3-positive-bg); color: var(--m3-positive-fg)"
                      >
                        <app-icon name="check" [size]="15" />
                      </div>
                      <div class="min-w-0">
                        <div class="flex items-center gap-1.5 flex-wrap">
                          <span class="truncate text-sm font-semibold">{{ row.expense.name }}</span>
                          @if (row.expense.paymentMode === 'credit_card') {
                            <span
                              class="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                              style="background: var(--m3-terracotta-bg); color: var(--m3-terracotta-fg)"
                            >
                              {{ row.cardName }}
                            </span>
                          } @else if (row.entry?.linkedTransactionId) {
                            <span
                              class="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                              style="background: var(--m3-surface-low); color: var(--m3-on-surface-var)"
                            >
                              En libro ✓
                            </span>
                          }
                        </div>
                        <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
                          {{ row.group?.name ?? 'Sin grupo' }}
                          @if (row.validityLabel) {
                            · {{ row.validityLabel }}
                          }
                          @if (row.variationPct !== null) {
                            · {{ formatVariation(row.variationPct) }} vs mes ant.
                          }
                        </div>
                      </div>
                    </div>

                    <div
                      class="text-sm font-bold shrink-0"
                      [style.color]="row.expense.currency === 'USD' ? 'var(--m3-usd-fg)' : 'var(--m3-positive-fg)'"
                    >
                      <app-money [minorUnits]="row.amountMinorUnits" [currency]="row.expense.currency" />
                    </div>
                  </button>
                }
              </div>
            </section>
          }

          <!-- N/A o diferidos del mes -->
          @if (naRows().length > 0) {
            <section class="space-y-2">
              <h2 class="px-1 text-xs font-bold uppercase tracking-wide" style="color: var(--m3-on-surface-var)">
                No aplica / Pasa al próximo mes ({{ naRows().length }})
              </h2>
              <div class="m3-card divide-y" style="border-color: var(--m3-outline)">
                @for (row of naRows(); track row.expense.id) {
                  <button
                    type="button"
                    (click)="openPaySheet(row, row.status)"
                    class="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left bg-transparent border-0 cursor-pointer opacity-75 hover:opacity-100"
                    style="color: var(--m3-on-surface)"
                  >
                    <div class="min-w-0">
                      <span class="text-xs font-semibold">{{ row.expense.name }}</span>
                      @if (row.status === 'deferred') {
                        <span class="ml-1.5 text-[10px]" style="color: var(--m3-on-surface-var)">
                          · No entró en cierre de {{ row.cardName }} (pasa al mes sig.)
                        </span>
                      } @else if (row.skippedByCardClosing) {
                        <span class="ml-1.5 text-[10px]" style="color: var(--m3-on-surface-var)">
                          · Sin cobro por cierre de {{ row.cardName }} (pasa al mes sig.)
                        </span>
                      }
                    </div>
                    <span
                      class="rounded-full px-2.5 py-0.5 text-[10px] font-bold shrink-0"
                      [style.background]="row.status === 'deferred' ? 'var(--m3-lavender-bg)' : 'var(--m3-surface-low)'"
                      [style.color]="row.status === 'deferred' ? 'var(--m3-lavender-fg)' : 'var(--m3-on-surface-var)'"
                    >
                      {{ row.status === 'deferred' ? 'Próx. mes' : row.skippedByCardClosing ? 'Cierre TC' : 'N/A' }}
                    </span>
                  </button>
                }
              </div>
            </section>
          }
        }
      }

      <!-- ================================================================ -->
      <!-- TAB 2: GRILLA ANUAL 12 MESES                                     -->
      <!-- ================================================================ -->
      @if (activeTab() === 'grid') {
        <!-- Selector de Año + Totales Anuales -->
        <div class="m3-card p-3 flex items-center justify-between gap-3 flex-wrap">
          <div class="flex items-center gap-2">
            <button
              type="button"
              (click)="selectedYear.set(selectedYear() - 1)"
              class="flex h-8 w-8 items-center justify-center rounded-full border-0 cursor-pointer"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface)"
            >
              <app-icon name="chevron-left" [size]="16" />
            </button>
            <span class="text-sm font-bold tabular-nums px-2">{{ selectedYear() }}</span>
            <button
              type="button"
              (click)="selectedYear.set(selectedYear() + 1)"
              class="flex h-8 w-8 items-center justify-center rounded-full border-0 cursor-pointer"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface)"
            >
              <app-icon name="chevron-right" [size]="16" />
            </button>
          </div>

          <div class="flex items-center gap-4 text-xs flex-wrap">
            <div>
              <span style="color: var(--m3-on-surface-var)">Mensuales {{ selectedYear() }}: </span>
              <strong class="tabular-nums">
                <app-money [minorUnits]="annualGridData().yearMonthlyTotalArs" currency="ARS" />
              </strong>
            </div>
            <div>
              <span style="color: var(--m3-on-surface-var)">Anuales: </span>
              <strong class="tabular-nums">
                <app-money [minorUnits]="annualGridData().yearAnnualItemsTotalArs" currency="ARS" />
              </strong>
            </div>
            <div
              class="rounded-full px-3 py-1 font-bold"
              style="background: var(--m3-primary-container); color: var(--m3-on-primary-container)"
            >
              Total {{ selectedYear() }}:
              <app-money
                [minorUnits]="annualGridData().yearMonthlyTotalArs + annualGridData().yearAnnualItemsTotalArs"
                currency="ARS"
              />
            </div>
          </div>
        </div>

        <!-- Leyenda -->
        <div class="flex items-center gap-3 px-1 text-[11px] flex-wrap" style="color: var(--m3-on-surface-var)">
          <span class="inline-flex items-center gap-1.5">
            <span class="h-2.5 w-2.5 rounded-full" style="background: var(--m3-positive-fg)"></span>
            Pagado
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="h-2.5 w-2.5 rounded-full" style="background: var(--m3-amber-fg)"></span>
            Pendiente
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="h-2.5 w-2.5 rounded-full" style="background: var(--m3-outline)"></span>
            N/A o sin cargar
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="font-bold">·</span>
            Fuera de vigencia
          </span>
          <span>· Tocá cualquier celda para actualizar estado/monto</span>
        </div>

        <!-- Matriz 12 meses -->
        <div class="m3-card overflow-hidden">
          <div class="overflow-x-auto">
            <table class="w-full border-collapse text-[11px]">
              <thead>
                <tr style="background: var(--m3-surface-low); color: var(--m3-on-surface-var)">
                  <th class="sticky left-0 z-10 px-3 py-2.5 text-left font-bold min-w-[155px]" style="background: var(--m3-surface-low)">
                    Gasto fijo
                  </th>
                  @for (mName of monthShortNames; track mName; let idx = $index) {
                    <th class="px-2 py-2.5 text-center font-bold min-w-[66px]">{{ mName }}</th>
                  }
                  <th class="px-3 py-2.5 text-right font-bold min-w-[82px]">Total</th>
                </tr>
              </thead>

              <tbody>
                @for (grp of annualGridData().groups; track grp.id) {
                  <!-- Header de Grupo -->
                  <tr style="background: var(--m3-surface-high)">
                    <td
                      class="sticky left-0 z-10 px-3 py-1.5 font-bold"
                      style="background: var(--m3-surface-high)"
                    >
                      <span class="inline-flex items-center gap-1.5">
                        <span class="h-2 w-2 rounded-full" [style.background]="grp.color"></span>
                        {{ grp.name }}
                      </span>
                    </td>
                    @for (mTotal of grp.monthlySubtotalsArs; track $index) {
                      <td class="px-1.5 py-1.5 text-center font-bold tabular-nums opacity-80">
                        @if (mTotal > 0) {
                          {{ formatCompactCell(mTotal, 'ARS') }}
                        } @else {
                          ·
                        }
                      </td>
                    }
                    <td class="px-3 py-1.5 text-right font-bold tabular-nums">
                      <app-money [minorUnits]="grp.yearSubtotalArs" currency="ARS" />
                    </td>
                  </tr>

                  <!-- Filas de Fijos del Grupo -->
                  @for (row of grp.rows; track row.expense.id) {
                    <tr class="border-t" style="border-color: var(--m3-outline)">
                      <td
                        class="sticky left-0 z-10 px-3 py-2 font-semibold"
                        style="background: var(--m3-surface)"
                      >
                        <button
                          type="button"
                          (click)="openEditFixed(row.expense)"
                          class="text-left bg-transparent border-0 cursor-pointer p-0 flex items-center gap-1.5 max-w-[155px]"
                          style="color: var(--m3-on-surface)"
                        >
                          <span class="truncate" [class.opacity-50]="!row.expense.active">
                            {{ row.expense.name }}
                          </span>
                          @if (row.expense.paymentMode === 'credit_card') {
                            <span
                              class="rounded px-1 text-[9px] font-bold shrink-0"
                              style="background: var(--m3-terracotta-bg); color: var(--m3-terracotta-fg)"
                            >
                              TC
                            </span>
                          }
                        </button>
                      </td>

                      @for (cell of row.cells; track cell.month) {
                        <td class="p-1 text-center">
                          <button
                            type="button"
                            (click)="openGridCellSheet(row.expense, cell.month, cell.entry)"
                            class="w-full rounded-lg px-1 py-1.5 text-[10px] font-bold tabular-nums border-0 cursor-pointer transition hover:opacity-80"
                            [style.background]="cellBg(cell.status)"
                            [style.color]="cellFg(cell.status)"
                            [title]="row.expense.name + ' · ' + monthShortNames[cell.month - 1] + ' ' + selectedYear() + (cell.status === 'outside' ? ' (fuera de vigencia)' : '')"
                          >
                            @if (cell.status === 'outside') {
                              ·
                            } @else if (cell.status === 'na') {
                              N/A
                            } @else if (cell.status === 'deferred') {
                              →
                            } @else if (cell.amountMinorUnits != null && cell.amountMinorUnits > 0) {
                              {{ formatCompactCell(cell.amountMinorUnits, row.expense.currency) }}
                            } @else if (cell.status === 'paid') {
                              ✓
                            } @else {
                              —
                            }
                          </button>
                        </td>
                      }

                      <td class="px-3 py-2 text-right font-bold tabular-nums">
                        <app-money [minorUnits]="row.yearTotal" [currency]="row.expense.currency" />
                      </td>
                    </tr>
                  }
                }

                <!-- Fila Total Mensual ARS -->
                <tr class="border-t-2 font-bold" style="border-color: var(--m3-outline); background: var(--m3-surface-low)">
                  <td
                    class="sticky left-0 z-10 px-3 py-2.5"
                    style="background: var(--m3-surface-low)"
                  >
                    Total Mensual (ARS)
                  </td>
                  @for (tot of annualGridData().monthTotalsArs; track $index) {
                    <td class="px-1.5 py-2.5 text-center tabular-nums">
                      @if (tot > 0) {
                        {{ formatCompactCell(tot, 'ARS') }}
                      } @else {
                        —
                      }
                    </td>
                  }
                  <td class="px-3 py-2.5 text-right tabular-nums">
                    <app-money [minorUnits]="annualGridData().yearMonthlyTotalArs" currency="ARS" />
                  </td>
                </tr>

                <!-- Fila Variación % Mensual -->
                <tr class="border-t" style="border-color: var(--m3-outline)">
                  <td
                    class="sticky left-0 z-10 px-3 py-2 font-semibold"
                    style="background: var(--m3-surface); color: var(--m3-on-surface-var)"
                  >
                    Variación % mensual
                  </td>
                  @for (v of annualGridData().monthVariations; track $index) {
                    <td
                      class="px-1 py-2 text-center font-bold tabular-nums"
                      [style.color]="variationColor(v)"
                    >
                      {{ formatVariation(v) }}
                    </td>
                  }
                  <td class="px-3 py-2 text-right text-[10px]" style="color: var(--m3-on-surface-var)">
                    pesos
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      }

      <!-- ================================================================ -->
      <!-- TAB 3: GASTOS ANUALES + VARIACIÓN % / INFLACIÓN                  -->
      <!-- ================================================================ -->
      @if (activeTab() === 'variation') {
        <div class="m3-card p-3 flex items-center justify-between">
          <span class="text-xs font-bold" style="color: var(--m3-on-surface-var)">Año analizado</span>
          <div class="flex items-center gap-2">
            <button
              type="button"
              (click)="selectedYear.set(selectedYear() - 1)"
              class="flex h-8 w-8 items-center justify-center rounded-full border-0 cursor-pointer"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface)"
            >
              <app-icon name="chevron-left" [size]="16" />
            </button>
            <span class="text-sm font-bold tabular-nums px-2">{{ selectedYear() }}</span>
            <button
              type="button"
              (click)="selectedYear.set(selectedYear() + 1)"
              class="flex h-8 w-8 items-center justify-center rounded-full border-0 cursor-pointer"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface)"
            >
              <app-icon name="chevron-right" [size]="16" />
            </button>
          </div>
        </div>

        <!-- Bloque Gastos Anuales (ARBA, Aguas, Tasas) -->
        <section class="space-y-2">
          <div class="flex items-center justify-between px-1">
            <div>
              <h2 class="text-sm font-bold">Gastos Anuales ({{ selectedYear() }})</h2>
              <p class="text-[11px]" style="color: var(--m3-on-surface-var)">
                Impuestos o pagos que se realizan una vez al año (ej: ARBA, Aguas, Tasas).
              </p>
            </div>
            <button
              type="button"
              (click)="openNewFixed('annual')"
              class="rounded-full px-3 py-1.5 text-xs font-bold border-0 cursor-pointer"
              style="background: var(--m3-primary-container); color: var(--m3-on-primary-container)"
            >
              + Nuevo anual
            </button>
          </div>

          @if (annualExpenseRows().length === 0) {
            <div class="m3-card p-5 text-center text-xs" style="color: var(--m3-on-surface-var)">
              No cargaste gastos anuales todavía.
            </div>
          } @else {
            <div class="m3-card divide-y" style="border-color: var(--m3-outline)">
              @for (item of annualExpenseRows(); track item.expense.id) {
                <div class="flex items-center justify-between gap-3 px-4 py-3.5">
                  <button
                    type="button"
                    (click)="openEditFixed(item.expense)"
                    class="text-left bg-transparent border-0 cursor-pointer p-0 min-w-0 flex-1"
                    style="color: var(--m3-on-surface)"
                  >
                    <div class="flex items-center gap-2">
                      <span class="text-sm font-bold truncate">{{ item.expense.name }}</span>
                      <span
                        class="rounded-full px-2 py-0.5 text-[10px] font-bold"
                        [style.background]="cellBg(item.status)"
                        [style.color]="cellFg(item.status)"
                      >
                        {{ item.status === 'paid' ? 'Pagado' : item.status === 'na' ? 'N/A' : 'Pendiente' }}
                      </span>
                    </div>
                    @if (item.validityLabel || item.expense.notes) {
                      <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
                        @if (item.validityLabel) {
                          {{ item.validityLabel }}
                        }
                        @if (item.validityLabel && item.expense.notes) {
                          ·
                        }
                        @if (item.expense.notes) {
                          {{ item.expense.notes }}
                        }
                      </div>
                    }
                  </button>

                  <div class="flex items-center gap-2 shrink-0">
                    <div class="text-sm font-bold">
                      <app-money [minorUnits]="item.amountMinorUnits" [currency]="item.expense.currency" />
                    </div>
                    <button
                      type="button"
                      (click)="openGridCellSheet(item.expense, 0, item.entry)"
                      class="rounded-full px-3 py-1.5 text-xs font-bold border-0 cursor-pointer"
                      style="background: var(--m3-surface-low); color: var(--m3-on-surface)"
                    >
                      {{ item.status === 'paid' ? 'Editar' : 'Pagar' }}
                    </button>
                  </div>
                </div>
              }
            </div>
          }
        </section>

        <!-- Inflación / Variación % por ítem -->
        <section class="space-y-2">
          <div class="px-1">
            <h2 class="text-sm font-bold">Variación e inflación de Fijos ({{ selectedYear() }})</h2>
            <p class="text-[11px]" style="color: var(--m3-on-surface-var)">
              Comparativa entre último mes registrado vs. mes previo y acumulado del año.
            </p>
          </div>

          @if (inflationRows().length === 0) {
            <div class="m3-card p-5 text-center text-xs" style="color: var(--m3-on-surface-var)">
              Cargá montos en al menos dos meses para ver la variación porcentual de cada gasto fijo.
            </div>
          } @else {
            <div class="m3-card divide-y" style="border-color: var(--m3-outline)">
              @for (inf of inflationRows(); track inf.expense.id) {
                <div class="flex items-center justify-between gap-3 px-4 py-3">
                  <div class="min-w-0">
                    <div class="text-sm font-bold truncate">{{ inf.expense.name }}</div>
                    <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
                      {{ monthShortNames[inf.firstMonth - 1] }}:
                      <app-money [minorUnits]="inf.firstAmount" [currency]="inf.expense.currency" />
                      →
                      {{ monthShortNames[inf.lastMonth - 1] }}:
                      <app-money [minorUnits]="inf.lastAmount" [currency]="inf.expense.currency" />
                    </div>
                  </div>
                  <div class="text-right shrink-0 space-y-0.5">
                    <div
                      class="text-xs font-bold tabular-nums"
                      [style.color]="variationColor(inf.lastStepPct)"
                    >
                      Último mes: {{ formatVariation(inf.lastStepPct) }}
                    </div>
                    <div
                      class="text-[11px] font-semibold tabular-nums"
                      [style.color]="variationColor(inf.ytdPct)"
                    >
                      Acum. {{ selectedYear() }}: {{ formatVariation(inf.ytdPct) }}
                    </div>
                  </div>
                </div>
              }
            </div>
          }
        </section>
      }

      <!-- Link rápido a Tarjetas -->
      @if (creditCardFixedCount() > 0) {
        <div
          class="rounded-[20px] px-4 py-3 flex items-center justify-between gap-2 flex-wrap text-xs"
          style="background: var(--m3-terracotta-bg); color: var(--m3-terracotta-fg)"
        >
          <span>
            Tenés <strong>{{ creditCardFixedCount() }}</strong> fijos con débito automático en tarjeta. Se liquidan juntos al pagar el resumen.
          </span>
          <a routerLink="/tarjetas" class="font-bold no-underline" style="color: inherit">
            Ir a Tarjetas →
          </a>
        </div>
      }
    </div>
  `,
})
export class FixedComponent {
  readonly store = inject(FinanceStoreService);
  readonly privacy = inject(PrivacyService);
  readonly numberFormat = inject(NumberFormatService);
  private readonly bottomSheet = inject(MatBottomSheet);

  private readonly now = new Date();
  readonly monthShortNames = SHORT_MONTH_NAMES;

  readonly activeTab = signal<FixedTab>('checklist');
  readonly selectedYear = signal<number>(this.now.getFullYear());
  readonly selectedMonth = signal<number>(this.now.getMonth() + 1);

  readonly selectedMonthLabel = computed(() =>
    formatMonthLabel(this.selectedYear(), this.selectedMonth()),
  );

  readonly isCurrentMonthSelected = computed(
    () =>
      this.selectedYear() === this.now.getFullYear() &&
      this.selectedMonth() === this.now.getMonth() + 1,
  );

  readonly allMonthlyExpenses = computed(() =>
    this.store.activeFixedExpenses().filter((f) => f.frequency === 'monthly'),
  );

  readonly creditCardFixedCount = computed(
    () =>
      this.allMonthlyExpenses().filter((f) => f.active && f.paymentMode === 'credit_card').length,
  );

  readonly checklistRows = computed<ChecklistRow[]>(() => {
    const year = this.selectedYear();
    const month = this.selectedMonth();
    const prev = addMonths(year, month, -1);
    const groupsMap = this.store.fixedGroupsMap();
    const cardsMap = this.store.creditCardsMap();
    const allEntries = this.store.activeFixedEntries();

    const currEntryMap = new Map(
      allEntries
        .filter((e) => e.year === year && e.month === month)
        .map((e) => [e.fixedExpenseId, e]),
    );
    const prevEntryMap = new Map(
      allEntries
        .filter((e) => e.year === prev.year && e.month === prev.month && e.status !== 'na')
        .map((e) => [e.fixedExpenseId, e]),
    );

    const rows: ChecklistRow[] = [];
    for (const expense of this.allMonthlyExpenses()) {
      const entry = currEntryMap.get(expense.id) ?? null;
      if (!expense.active && !entry) continue;

      const inPeriod = isFixedExpenseInPeriod(expense, year, month);
      const deferredCarry =
        expense.paymentMode === 'credit_card'
          ? getDeferredFixedCarryoverMonths(expense.id, year, month, allEntries)
          : [];
      if (!inPeriod && !entry && deferredCarry.length === 0) continue;

      const card =
        expense.paymentMode === 'credit_card' && expense.creditCardId
          ? (cardsMap.get(expense.creditCardId) ?? null)
          : null;
      const hasCardChargeDay =
        card != null && expense.dueDay != null && expense.dueDay >= 1 && expense.dueDay <= 31;
      const chargesInWindow =
        inPeriod && hasCardChargeDay
          ? getFixedChargeDatesInStatement(card!, year, month, expense.dueDay!)
          : [];
      const baseChargeCount = inPeriod ? (hasCardChargeDay ? chargesInWindow.length : 1) : 0;
      const chargeCount = baseChargeCount + deferredCarry.length;
      const chargeDateLabels = [
        ...chargesInWindow.map((c) => c.shortLabel),
        ...deferredCarry.map((d) => `dif. ${formatShortMonthYear(d.year, d.month)}`),
      ];
      const skippedByCardClosing = inPeriod && hasCardChargeDay && chargeCount === 0 && !entry;

      const status: FixedEntryStatus = skippedByCardClosing
        ? 'na'
        : (entry?.status ?? 'pending');
      const hasExact = entry?.amountMinorUnits != null && entry.amountMinorUnits > 0;
      const unitSuggested = getSuggestedFixedAmount(expense, allEntries, year, month, card);
      const amount = hasExact
        ? entry!.amountMinorUnits!
        : status === 'na' || status === 'deferred'
          ? 0
          : unitSuggested * Math.max(chargeCount, 1);

      const prevEntry = prevEntryMap.get(expense.id) ?? null;
      const prevAmt = prevEntry?.amountMinorUnits ?? null;
      const variationPct =
        hasExact && prevAmt != null
          ? computeMonthlyVariationPercent(prevAmt, entry!.amountMinorUnits!)
          : null;

      rows.push({
        expense,
        group: expense.groupId ? (groupsMap.get(expense.groupId) ?? null) : null,
        entry,
        status,
        amountMinorUnits: amount,
        isEstimated: !hasExact && amount > 0,
        prevAmountMinorUnits: prevAmt,
        variationPct,
        cardName: card?.name ?? (expense.creditCardId ? 'Tarjeta' : null),
        chargeCount,
        chargeDateLabels,
        skippedByCardClosing,
        validityLabel: formatFixedValidityLabel(expense),
      });
    }

    return rows.sort(
      (a, b) =>
        (a.expense.dueDay ?? 99) - (b.expense.dueDay ?? 99) ||
        a.expense.name.localeCompare(b.expense.name),
    );
  });

  readonly pendingRows = computed(() =>
    this.checklistRows().filter((r) => r.status === 'pending'),
  );
  readonly paidRows = computed(() => this.checklistRows().filter((r) => r.status === 'paid'));
  readonly naRows = computed(() =>
    this.checklistRows().filter((r) => r.status === 'na' || r.status === 'deferred'),
  );

  readonly monthSummary = computed(() => {
    const year = this.selectedYear();
    const month = this.selectedMonth();
    const prev = addMonths(year, month, -1);
    const rows = this.checklistRows().filter(
      (r) => r.status !== 'na' && r.status !== 'deferred',
    );

    let totalArs = 0;
    let totalUsd = 0;
    for (const r of rows) {
      if (r.expense.currency === 'USD') totalUsd += r.amountMinorUnits;
      else totalArs += r.amountMinorUnits;
    }

    // Total ARS del mes anterior (solo registros exactos en ARS)
    const expMap = new Map(this.allMonthlyExpenses().map((e) => [e.id, e]));
    let prevArs = 0;
    for (const entry of this.store.activeFixedEntries()) {
      if (
        entry.year !== prev.year ||
        entry.month !== prev.month ||
        entry.status === 'na' ||
        entry.status === 'deferred'
      ) {
        continue;
      }
      const exp = expMap.get(entry.fixedExpenseId);
      if (exp && exp.currency === 'ARS' && entry.amountMinorUnits) {
        prevArs += entry.amountMinorUnits;
      }
    }

    return {
      totalArs,
      totalUsd,
      variationPct: prevArs > 0 && totalArs > 0 ? computeMonthlyVariationPercent(prevArs, totalArs) : null,
    };
  });

  /** Matriz anual de 12 meses agrupada por FixedGroup. */
  readonly annualGridData = computed(() => {
    const year = this.selectedYear();
    const rate = this.store.effectiveDollarRate().sell;
    const entries = this.store.activeFixedEntries().filter((e) => e.year === year);
    const entryByKey = new Map<string, FixedEntry>();
    for (const e of entries) {
      entryByKey.set(`${e.fixedExpenseId}:${e.month}`, e);
    }

    const monthlyExpenses = this.allMonthlyExpenses();
    const groupsList = this.store.activeFixedGroups();
    const groupedMap = new Map<string, FixedExpense[]>();
    const ungrouped: FixedExpense[] = [];

    for (const exp of monthlyExpenses) {
      const hasAnyEntryInYear = Array.from({ length: 12 }, (_, idx) => idx + 1).some((m) =>
        entryByKey.has(`${exp.id}:${m}`),
      );
      if ((!exp.active || !isFixedExpenseInYear(exp, year)) && !hasAnyEntryInYear) continue;

      if (exp.groupId && groupsList.some((g) => g.id === exp.groupId)) {
        const list = groupedMap.get(exp.groupId) ?? [];
        list.push(exp);
        groupedMap.set(exp.groupId, list);
      } else {
        ungrouped.push(exp);
      }
    }

    const monthTotalsArs = Array<number>(12).fill(0);
    const buildGroupBlock = (id: string, name: string, color: string, exps: FixedExpense[]) => {
      const monthlySubtotalsArs = Array<number>(12).fill(0);
      const rows = exps.map((expense) => {
        let yearTotal = 0;
        const cells = Array.from({ length: 12 }, (_, idx) => {
          const month = idx + 1;
          const entry = entryByKey.get(`${expense.id}:${month}`) ?? null;
          const inPeriod = isFixedExpenseInPeriod(expense, year, month);
          const status: FixedEntryStatus | 'empty' | 'outside' = entry
            ? entry.status
            : inPeriod
              ? 'empty'
              : 'outside';
          const amt =
            entry?.status !== 'na' && entry?.status !== 'deferred'
              ? (entry?.amountMinorUnits ?? null)
              : null;
          if (amt != null && amt > 0) {
            yearTotal += amt;
            const arsAmt =
              expense.currency === 'USD' ? pesifyUsdMinorUnits(amt, rate) : amt;
            monthlySubtotalsArs[idx] += arsAmt;
            monthTotalsArs[idx] += arsAmt;
          }
          return { month, entry, status, amountMinorUnits: amt };
        });
        return { expense, cells, yearTotal };
      });
      const yearSubtotalArs = monthlySubtotalsArs.reduce((s, n) => s + n, 0);
      return { id, name, color, rows, monthlySubtotalsArs, yearSubtotalArs };
    };

    const groups = groupsList
      .map((g) => buildGroupBlock(g.id, g.name, g.color, groupedMap.get(g.id) ?? []))
      .filter((g) => g.rows.length > 0);

    if (ungrouped.length > 0) {
      groups.push(buildGroupBlock('__ungrouped', 'Otros fijos', '#4E6E75', ungrouped));
    }

    const monthVariations = monthTotalsArs.map((curr, idx) => {
      if (idx === 0) return null;
      const prev = monthTotalsArs[idx - 1];
      if (prev <= 0 || curr <= 0) return null;
      return computeMonthlyVariationPercent(prev, curr);
    });

    const yearMonthlyTotalArs = monthTotalsArs.reduce((s, n) => s + n, 0);

    // Gastos anuales del mismo año
    let yearAnnualItemsTotalArs = 0;
    for (const exp of this.store.activeFixedExpenses()) {
      if (exp.frequency !== 'annual') continue;
      const e = entryByKey.get(`${exp.id}:0`);
      if (e && e.status !== 'na' && e.amountMinorUnits) {
        yearAnnualItemsTotalArs +=
          exp.currency === 'USD' ? pesifyUsdMinorUnits(e.amountMinorUnits, rate) : e.amountMinorUnits;
      }
    }

    return {
      groups,
      monthTotalsArs,
      monthVariations,
      yearMonthlyTotalArs,
      yearAnnualItemsTotalArs,
    };
  });

  readonly annualExpenseRows = computed(() => {
    const year = this.selectedYear();
    const entries = new Map(
      this.store
        .activeFixedEntries()
        .filter((e) => e.year === year && e.month === 0)
        .map((e) => [e.fixedExpenseId, e]),
    );

    return this.store
      .activeFixedExpenses()
      .filter(
        (f) =>
          f.frequency === 'annual' &&
          (entries.has(f.id) || (f.active && isFixedExpenseInPeriod(f, year, 0))),
      )
      .map((expense) => {
        const entry = entries.get(expense.id) ?? null;
        return {
          expense,
          entry,
          validityLabel: formatFixedValidityLabel(expense),
          status: (entry?.status ?? 'pending') as FixedEntryStatus,
          amountMinorUnits:
            entry?.status === 'na' || entry?.status === 'deferred'
              ? 0
              : (entry?.amountMinorUnits ?? expense.defaultAmountMinorUnits ?? 0),
        };
      });
  });

  readonly inflationRows = computed(() => {
    const year = this.selectedYear();
    const yearEntries = this.store
      .activeFixedEntries()
      .filter(
        (e) =>
          e.year === year &&
          e.month >= 1 &&
          e.month <= 12 &&
          e.status !== 'na' &&
          e.status !== 'deferred' &&
          e.amountMinorUnits != null &&
          e.amountMinorUnits > 0,
      );

    const byExpense = new Map<string, FixedEntry[]>();
    for (const e of yearEntries) {
      const list = byExpense.get(e.fixedExpenseId) ?? [];
      list.push(e);
      byExpense.set(e.fixedExpenseId, list);
    }

    const result: {
      expense: FixedExpense;
      firstMonth: number;
      firstAmount: number;
      lastMonth: number;
      lastAmount: number;
      lastStepPct: number | null;
      ytdPct: number | null;
    }[] = [];

    for (const expense of this.allMonthlyExpenses()) {
      const list = (byExpense.get(expense.id) ?? []).sort((a, b) => a.month - b.month);
      if (list.length < 2) continue;
      const first = list[0];
      const prev = list[list.length - 2];
      const last = list[list.length - 1];
      result.push({
        expense,
        firstMonth: first.month,
        firstAmount: first.amountMinorUnits!,
        lastMonth: last.month,
        lastAmount: last.amountMinorUnits!,
        lastStepPct: computeMonthlyVariationPercent(prev.amountMinorUnits, last.amountMinorUnits),
        ytdPct: computeMonthlyVariationPercent(first.amountMinorUnits, last.amountMinorUnits),
      });
    }

    return result.sort((a, b) => (b.ytdPct ?? -999) - (a.ytdPct ?? -999));
  });

  shiftMonth(delta: number): void {
    const next = addMonths(this.selectedYear(), this.selectedMonth(), delta);
    this.selectedYear.set(next.year);
    this.selectedMonth.set(next.month);
  }

  goToCurrentMonth(): void {
    this.selectedYear.set(this.now.getFullYear());
    this.selectedMonth.set(this.now.getMonth() + 1);
  }

  formatVariation(pct: number | null): string {
    if (pct === null) return '—';
    const sign = pct > 0 ? '+' : '';
    return `${sign}${pct.toFixed(1)}%`;
  }

  variationColor(pct: number | null): string {
    if (pct === null || Math.abs(pct) < 0.05) return 'var(--m3-on-surface-var)';
    return pct > 0 ? 'var(--m3-negative-fg)' : 'var(--m3-positive-fg)';
  }

  cellBg(status: FixedEntryStatus | 'empty' | 'outside'): string {
    if (status === 'paid') return 'var(--m3-positive-bg)';
    if (status === 'pending') return 'var(--m3-amber-bg)';
    if (status === 'deferred') return 'var(--m3-lavender-bg)';
    if (status === 'outside') return 'transparent';
    return 'var(--m3-surface-low)';
  }

  cellFg(status: FixedEntryStatus | 'empty' | 'outside'): string {
    if (status === 'paid') return 'var(--m3-positive-fg)';
    if (status === 'pending') return 'var(--m3-amber-fg)';
    if (status === 'deferred') return 'var(--m3-lavender-fg)';
    if (status === 'outside') return 'var(--m3-outline)';
    return 'var(--m3-on-surface-var)';
  }

  formatCompactCell(minorUnits: number, currency: 'ARS' | 'USD'): string {
    if (this.privacy.hidden()) return '••••';
    const val = minorUnits / 100;
    const prefix = currency === 'USD' ? 'U$' : '$';
    const dec = this.numberFormat.config().decimalSeparator;
    if (val >= 1_000_000) return `${prefix}${(val / 1_000_000).toFixed(1).replace('.', dec)}M`;
    if (val >= 10_000) return `${prefix}${Math.round(val / 1000)}k`;
    if (val >= 1_000) return `${prefix}${(val / 1000).toFixed(1).replace('.', dec)}k`;
    return `${prefix}${val.toFixed(2).replace('.', dec)}`;
  }

  openNewFixed(defaultFrequency: 'monthly' | 'annual'): void {
    this.bottomSheet.open(FixedExpenseSheetComponent, {
      panelClass: 'gastos-bottom-sheet',
      data: { defaultFrequency },
    });
  }

  openEditFixed(expense: FixedExpense): void {
    this.bottomSheet.open(FixedExpenseSheetComponent, {
      panelClass: 'gastos-bottom-sheet',
      data: { expense },
    });
  }

  openPaySheet(row: ChecklistRow, defaultStatus: FixedEntryStatus): void {
    this.bottomSheet.open(FixedPaySheetComponent, {
      panelClass: 'gastos-bottom-sheet',
      data: {
        expense: row.expense,
        year: this.selectedYear(),
        month: this.selectedMonth(),
        entry: row.entry,
        defaultStatus,
      },
    });
  }

  openGridCellSheet(expense: FixedExpense, month: number, entry: FixedEntry | null): void {
    this.bottomSheet.open(FixedPaySheetComponent, {
      panelClass: 'gastos-bottom-sheet',
      data: {
        expense,
        year: this.selectedYear(),
        month,
        entry,
        defaultStatus: entry?.status ?? 'paid',
      },
    });
  }
}
