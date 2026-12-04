import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatBottomSheet } from '@angular/material/bottom-sheet';
import { MatSnackBar } from '@angular/material/snack-bar';
import { RouterLink } from '@angular/router';
import {
  type CardPurchase,
  type CardStatementAdjustment,
  type CardStatementAdjustmentKind,
  type CreditCard,
  formatMonthLabel,
  formatShortMonthYear,
  getCardArsTaxRatePct,
  getCardDatesForMonth,
  toNullableNumber,
} from '../../core/models/finance.models';
import { ExchangeRateService } from '../../core/services/exchange-rate.service';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import { NumberFormatService } from '../../core/services/number-format.service';
import {
  addMonths,
  type CardStatementSummary,
  computeCardStatement,
  computeMonthlyProjection,
  pesifyUsdMinorUnits,
  sortCardStatements,
  type StatementFixedLine,
} from '../../core/utils/phase2-calculations';
import { AppIconComponent } from '../../shared/components/app-icon.component';
import { MoneyDisplayComponent } from '../../shared/components/money-display.component';
import { DecimalInputDirective } from '../../shared/directives/decimal-input.directive';
import { FixedPaySheetComponent } from '../fixed/fixed-pay-sheet.component';
import { CardAdjustmentSheetComponent } from './card-adjustment-sheet.component';
import { CardPurchaseSheetComponent } from './card-purchase-sheet.component';
import { PayStatementSheetComponent } from './pay-statement-sheet.component';

type CardsTab = 'statement' | 'projection' | 'purchases';

@Component({
  selector: 'app-cards',
  standalone: true,
  imports: [FormsModule, RouterLink, AppIconComponent, MoneyDisplayComponent, DecimalInputDirective],
  template: `
    <div class="space-y-4">
      <!-- Header -->
      <div class="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 class="text-xl md:text-2xl font-bold tracking-tight">Tarjetas y Cuotas</h1>
          <p class="text-xs md:text-sm" style="color: var(--m3-on-surface-var)">
            Resúmenes mensuales, fijos debitados en tarjeta y proyección futura pesificada.
          </p>
        </div>
        <button
          type="button"
          (click)="openNewPurchase()"
          [disabled]="store.activeCreditCards().length === 0"
          class="inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-bold border-0 cursor-pointer disabled:opacity-40"
          style="background: var(--m3-primary); color: var(--m3-primary-fg)"
        >
          <app-icon name="plus" [size]="16" />
          Nueva compra
        </button>
      </div>

      <!-- Banner Cotización USD 1h -->
      <div
        class="rounded-[20px] px-4 py-3 flex items-center justify-between gap-3 flex-wrap"
        style="background: var(--m3-usd-bg); color: var(--m3-usd-fg)"
      >
        <div class="flex items-center gap-3 min-w-0">
          <div
            class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
            style="background: rgba(255,255,255,0.45)"
          >
            <app-icon name="dollar" [size]="18" />
          </div>
          <div class="min-w-0">
            <div class="text-xs font-bold tabular-nums">
              @if (dollarRate().sell > 0) {
                Dólar {{ dollarRate().label }}: $ {{ numberFormat.formatRate(dollarRate().sell) }}
              } @else {
                Cotización USD sin cargar
              }
            </div>
            <div class="text-[11px] opacity-80 truncate">
              {{ dollarRate().isManual ? 'Valor manual fijo' : 'API 1h · Actualizado ' + fx.formatAge(dollarRate().fetchedAtUtc) }}
              @if (fx.lastError()) {
                · {{ fx.lastError() }}
              }
            </div>
          </div>
        </div>
        <div class="flex items-center gap-2">
          <a
            routerLink="/configuracion"
            class="rounded-full px-3 py-1.5 text-[11px] font-bold no-underline"
            style="background: rgba(255,255,255,0.35); color: inherit"
          >
            Cambiar tipo
          </a>
          <button
            type="button"
            (click)="fx.refresh(true)"
            class="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold border-0 cursor-pointer"
            style="background: rgba(255,255,255,0.55); color: inherit"
          >
            <app-icon name="refresh" [size]="13" />
            Refrescar
          </button>
        </div>
      </div>

      <!-- Tabs -->
      <div class="grid grid-cols-3 gap-1 rounded-full p-1" style="background: var(--m3-surface-low)">
        <button
          type="button"
          (click)="activeTab.set('statement')"
          class="rounded-full py-2 text-xs font-bold border-0 cursor-pointer transition"
          [style.background]="activeTab() === 'statement' ? 'var(--m3-surface)' : 'transparent'"
          [style.color]="activeTab() === 'statement' ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-var)'"
        >
          Resumen del mes
        </button>
        <button
          type="button"
          (click)="activeTab.set('projection')"
          class="rounded-full py-2 text-xs font-bold border-0 cursor-pointer transition"
          [style.background]="activeTab() === 'projection' ? 'var(--m3-surface)' : 'transparent'"
          [style.color]="activeTab() === 'projection' ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-var)'"
        >
          Proyección
        </button>
        <button
          type="button"
          (click)="activeTab.set('purchases')"
          class="rounded-full py-2 text-xs font-bold border-0 cursor-pointer transition"
          [style.background]="activeTab() === 'purchases' ? 'var(--m3-surface)' : 'transparent'"
          [style.color]="activeTab() === 'purchases' ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-var)'"
        >
          Compras ({{ store.activeCardPurchases().length }})
        </button>
      </div>

      <!-- TAB 1: RESUMEN DEL MES -->
      @if (activeTab() === 'statement') {
        <!-- Selector de Mes -->
        <div class="m3-card p-3 flex items-center justify-between">
          <button
            type="button"
            (click)="shiftMonth(-1)"
            class="flex h-9 w-9 items-center justify-center rounded-full border-0 cursor-pointer"
            style="background: var(--m3-surface-low); color: var(--m3-on-surface)"
            title="Mes anterior"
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
            title="Mes siguiente"
          >
            <app-icon name="chevron-right" [size]="18" />
          </button>
        </div>

        <!-- Resumen Consolidado del Mes -->
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div class="m3-card p-4">
            <div class="text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">
              Total ARS del mes
            </div>
            <div class="mt-1 text-lg font-bold">
              <app-money [minorUnits]="consolidatedMonth().totalArs" currency="ARS" />
            </div>
            @if (consolidatedMonth().pendingArs > 0) {
              <div class="mt-0.5 text-[11px] font-semibold" style="color: var(--m3-amber-fg)">
                Pendiente: <app-money [minorUnits]="consolidatedMonth().pendingArs" currency="ARS" />
              </div>
            } @else if (consolidatedMonth().totalArs > 0) {
              <div class="mt-0.5 text-[11px] font-semibold" style="color: var(--m3-positive-fg)">
                Pagado ✓
              </div>
            }
          </div>

          <div class="m3-card p-4">
            <div class="text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">
              Total USD del mes
            </div>
            <div class="mt-1 text-lg font-bold" style="color: var(--m3-usd-fg)">
              <app-money [minorUnits]="consolidatedMonth().totalUsd" currency="USD" />
            </div>
            @if (consolidatedMonth().pendingUsd > 0) {
              <div class="mt-0.5 text-[11px] font-semibold" style="color: var(--m3-amber-fg)">
                Pendiente: <app-money [minorUnits]="consolidatedMonth().pendingUsd" currency="USD" />
              </div>
            } @else if (consolidatedMonth().totalUsd > 0) {
              <div class="mt-0.5 text-[11px] font-semibold" style="color: var(--m3-positive-fg)">
                Pagado ✓
              </div>
            }
          </div>

          <div
            class="rounded-[22px] p-4"
            style="background: var(--m3-terracotta-bg); color: var(--m3-terracotta-fg)"
          >
            <div class="text-[11px] font-semibold opacity-85">Total Pesificado estimado</div>
            <div class="mt-1 text-lg font-bold">
              <app-money [minorUnits]="consolidatedMonth().totalPesifiedArs" currency="ARS" />
            </div>
            <div class="mt-0.5 text-[11px] opacity-80">
              Pendiente: <app-money [minorUnits]="consolidatedMonth().pendingPesifiedArs" currency="ARS" />
            </div>
          </div>
        </div>

        <!-- Cards por Tarjeta -->
        @if (statements().length === 0) {
          <div class="m3-card p-6 text-center space-y-2">
            <p class="text-sm font-bold">No tenés tarjetas activas</p>
            <p class="text-xs" style="color: var(--m3-on-surface-var)">
              Configurá tus tarjetas de crédito para cargar compras en cuotas y resúmenes.
            </p>
            <a
              routerLink="/configuracion"
              class="inline-block rounded-full px-4 py-2 text-xs font-bold no-underline"
              style="background: var(--m3-primary-container); color: var(--m3-on-primary-container)"
            >
              Ir a Configuración
            </a>
          </div>
        } @else {
          <div class="space-y-4">
            @for (stmt of statements(); track stmt.card.id) {
              <div class="m3-card overflow-hidden">
                <!-- Header Tarjeta -->
                @if (stmt.isFullyPaid) {
                  <button
                    type="button"
                    (click)="togglePaidStatement(stmt)"
                    [attr.aria-expanded]="isStatementExpanded(stmt)"
                    class="w-full p-4 flex items-center justify-between gap-3 flex-wrap text-left bg-transparent border-0 cursor-pointer hover:opacity-90 transition"
                    [style.border-bottom]="isStatementExpanded(stmt) ? '1px solid var(--m3-outline)' : 'none'"
                    style="color: var(--m3-on-surface)"
                    [title]="isStatementExpanded(stmt) ? 'Minimizar resumen pagado' : 'Expandir detalle del resumen pagado'"
                  >
                    <div class="flex items-center gap-3 min-w-0">
                      <span
                        class="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-white opacity-80"
                        [style.background]="stmt.card.color"
                      >
                        <app-icon name="card" [size]="19" />
                      </span>
                      <div class="min-w-0">
                        <div class="flex items-center gap-2 flex-wrap">
                          <span class="text-sm font-bold">{{ stmt.card.name }}</span>
                          <span
                            class="rounded-full px-2.5 py-0.5 text-[10px] font-bold"
                            style="background: var(--m3-positive-bg); color: var(--m3-positive-fg)"
                          >
                            Pagado ✓
                          </span>
                        </div>
                        <div class="mt-0.5 text-[11px]" style="color: var(--m3-on-surface-var)">
                          Cierre día {{ cardDates(stmt.card).closingDay }} · Vence día {{ cardDates(stmt.card).dueDay }}
                          · {{ isStatementExpanded(stmt) ? 'Tocá para minimizar' : 'Tocá para ver detalle' }}
                        </div>
                      </div>
                    </div>

                    <div class="flex items-center gap-2.5 shrink-0 ml-auto">
                      <div class="text-right">
                        <div class="text-base font-bold">
                          <app-money [minorUnits]="stmt.totalArs" currency="ARS" />
                        </div>
                        @if (stmt.totalUsd > 0) {
                          <div class="text-xs font-bold" style="color: var(--m3-usd-fg)">
                            + <app-money [minorUnits]="stmt.totalUsd" currency="USD" />
                            @if (stmt.dollarRateUsed > 0) {
                              <span class="font-normal opacity-80">
                                (≈ <app-money [minorUnits]="stmt.totalPesifiedArs" currency="ARS" />)
                              </span>
                            }
                          </div>
                        }
                      </div>
                      <span
                        class="flex h-7 w-7 items-center justify-center rounded-full transition-transform duration-200"
                        [style.transform]="isStatementExpanded(stmt) ? 'rotate(90deg)' : 'rotate(0deg)'"
                        style="background: var(--m3-surface-low); color: var(--m3-on-surface-var)"
                      >
                        <app-icon name="chevron-right" [size]="15" />
                      </span>
                    </div>
                  </button>
                } @else {
                  <div
                    class="p-4 flex items-center justify-between gap-3 flex-wrap"
                    style="border-bottom: 1px solid var(--m3-outline)"
                  >
                    <div class="flex items-center gap-3">
                      <span
                        class="flex h-10 w-10 items-center justify-center rounded-2xl text-white"
                        [style.background]="stmt.card.color"
                      >
                        <app-icon name="card" [size]="19" />
                      </span>
                      <div>
                        <div class="flex items-center gap-2 flex-wrap">
                          <span class="text-sm font-bold">{{ stmt.card.name }}</span>
                          @if (stmt.hasItems) {
                            <span
                              class="rounded-full px-2.5 py-0.5 text-[10px] font-bold"
                              style="background: var(--m3-amber-bg); color: var(--m3-amber-fg)"
                            >
                              Pendiente ({{ stmt.pendingCount }})
                            </span>
                          } @else {
                            <span
                              class="rounded-full px-2.5 py-0.5 text-[10px] font-semibold"
                              style="background: var(--m3-surface-low); color: var(--m3-on-surface-var)"
                            >
                              Sin consumos
                            </span>
                          }
                        </div>
                        <button
                          type="button"
                          (click)="openEditCardDates(stmt.card)"
                          class="mt-0.5 inline-flex items-center gap-1 text-[11px] bg-transparent border-0 cursor-pointer p-0 hover:underline"
                          style="color: var(--m3-on-surface-var)"
                          title="Editar cierre y vencimiento de este mes"
                        >
                          <span>
                            Cierre día {{ cardDates(stmt.card).closingDay }} · Vence día {{ cardDates(stmt.card).dueDay }}
                            · Consumos {{ stmt.billingWindow.startInclusive.shortLabel }}–{{ stmt.billingWindow.endInclusive.shortLabel }}
                            @if (stmt.arsTaxRatePct > 0) {
                              · Imp. {{ stmt.arsTaxRatePct }}%
                            }
                          </span>
                          @if (cardDates(stmt.card).isOverride) {
                            <span
                              class="rounded-full px-1.5 py-0.2 text-[9px] font-bold"
                              style="background: var(--m3-primary-container); color: var(--m3-on-primary-container)"
                            >
                              mes
                            </span>
                          }
                          <app-icon name="edit" [size]="11" />
                        </button>
                      </div>
                    </div>

                    <div class="text-right">
                      <div class="text-base font-bold">
                        <app-money [minorUnits]="stmt.totalArs" currency="ARS" />
                      </div>
                      @if (stmt.totalUsd > 0) {
                        <div class="text-xs font-bold" style="color: var(--m3-usd-fg)">
                          + <app-money [minorUnits]="stmt.totalUsd" currency="USD" />
                          @if (stmt.dollarRateUsed > 0) {
                            <span class="font-normal opacity-80">
                              (≈ <app-money [minorUnits]="stmt.totalPesifiedArs" currency="ARS" />)
                            </span>
                          }
                        </div>
                      }
                    </div>
                  </div>
                }

                <!-- Editor rápido de cierre y vencimiento variable (solo para tarjetas no pagadas) -->
                @if (!stmt.isFullyPaid && editingDatesCardId() === stmt.card.id) {
                  <div
                    class="px-4 py-3 space-y-2.5 text-xs"
                    style="background: var(--m3-surface-low); border-bottom: 1px solid var(--m3-outline)"
                  >
                    <div class="flex items-center justify-between">
                      <span class="font-bold">
                        Fechas de cierre y vencimiento ({{ selectedMonthLabel() }})
                      </span>
                      <button
                        type="button"
                        (click)="editingDatesCardId.set(null)"
                        class="text-[11px] font-semibold bg-transparent border-0 cursor-pointer"
                        style="color: var(--m3-on-surface-var)"
                      >
                        Cerrar
                      </button>
                    </div>
                    <div class="grid grid-cols-3 gap-2">
                      <div>
                        <label class="mb-1 block text-[10px] font-semibold" style="color: var(--m3-on-surface-var)">
                          Día de cierre (1-31)
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="31"
                          [ngModel]="editClosingDay()"
                          (ngModelChange)="editClosingDay.set(parseNullable($event))"
                          placeholder="28"
                          class="w-full rounded-xl px-3 py-1.5 text-xs font-bold tabular-nums outline-none"
                          style="background: var(--m3-surface); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
                        />
                      </div>
                      <div>
                        <label class="mb-1 block text-[10px] font-semibold" style="color: var(--m3-on-surface-var)">
                          Día de vencimiento
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="31"
                          [ngModel]="editDueDay()"
                          (ngModelChange)="editDueDay.set(parseNullable($event))"
                          placeholder="10"
                          class="w-full rounded-xl px-3 py-1.5 text-xs font-bold tabular-nums outline-none"
                          style="background: var(--m3-surface); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
                        />
                      </div>
                      <div>
                        <label class="mb-1 block text-[10px] font-semibold" style="color: var(--m3-on-surface-var)">
                          Impuesto ARS (%)
                        </label>
                        <input
                          type="text"
                          appDecimalInput
                          [ngModel]="editTaxRatePct()"
                          (ngModelChange)="editTaxRatePct.set(parseNullable($event))"
                          placeholder="1"
                          class="w-full rounded-xl px-3 py-1.5 text-xs font-bold tabular-nums outline-none"
                          style="background: var(--m3-surface); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
                        />
                      </div>
                    </div>
                    <div class="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        (click)="saveCardDates(stmt.card.id, false)"
                        class="rounded-full px-3.5 py-1.5 text-[11px] font-bold border-0 cursor-pointer"
                        style="background: var(--m3-primary); color: var(--m3-primary-fg)"
                      >
                        Guardar solo para {{ selectedMonthLabel() }}
                      </button>
                      <button
                        type="button"
                        (click)="saveCardDates(stmt.card.id, true)"
                        class="rounded-full px-3.5 py-1.5 text-[11px] font-bold border-0 cursor-pointer"
                        style="background: var(--m3-surface); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
                      >
                        Actualizar habitual
                      </button>
                    </div>
                  </div>
                }

                <!-- Cuerpo del resumen (colapsable cuando la tarjeta ya está pagada) -->
                @if (isStatementExpanded(stmt)) {
                <!-- Lista de ítems del resumen -->
                @if (!stmt.hasItems) {
                  <div class="px-4 py-5 text-center text-xs" style="color: var(--m3-on-surface-var)">
                    No hay cuotas ni fijos cargados para {{ stmt.card.name }} en {{ selectedMonthLabel() }}.
                  </div>
                } @else {
                  <div class="divide-y" style="border-color: var(--m3-outline)">
                    <!-- Cuotas -->
                    @for (line of stmt.installments; track line.installment.id) {
                      <div class="flex items-center justify-between gap-3 px-4 py-3">
                        <button
                          type="button"
                          (click)="openEditPurchase(line.purchase)"
                          class="flex items-center gap-3 min-w-0 text-left bg-transparent border-0 cursor-pointer p-0 flex-1"
                          style="color: var(--m3-on-surface)"
                        >
                          <div
                            class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[11px] font-bold"
                            [style.background]="line.installment.status === 'paid' ? 'var(--m3-positive-bg)' : 'var(--m3-surface-low)'"
                            [style.color]="line.installment.status === 'paid' ? 'var(--m3-positive-fg)' : 'var(--m3-on-surface-var)'"
                          >
                            {{ line.installment.installmentNumber }}/{{ line.purchase.installmentsCount }}
                          </div>
                          <div class="min-w-0">
                            <div class="flex items-center gap-1.5 flex-wrap">
                              <span
                                class="truncate text-sm font-semibold"
                                [class.line-through]="line.installment.status === 'paid'"
                                [class.opacity-60]="line.installment.status === 'paid'"
                              >
                                {{ line.purchase.description }}
                              </span>
                              @if (line.purchase.isReimbursable) {
                                <span
                                  class="rounded-full px-2 py-0.5 text-[10px] font-bold"
                                  style="background: var(--m3-lavender-bg); color: var(--m3-lavender-fg)"
                                >
                                  Reembolsable
                                </span>
                              }
                            </div>
                            <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
                              {{ categoryName(line.purchase.categoryId) }}
                              @if (line.purchase.notes) {
                                · {{ line.purchase.notes }}
                              }
                            </div>
                          </div>
                        </button>

                        <div class="flex items-center gap-1.5 shrink-0">
                          <div
                            class="text-sm font-bold"
                            [style.color]="line.purchase.currency === 'USD' ? 'var(--m3-usd-fg)' : 'var(--m3-on-surface)'"
                          >
                            <app-money
                              [minorUnits]="line.installment.amountMinorUnits"
                              [currency]="line.purchase.currency"
                            />
                          </div>
                          @if (line.installment.status === 'pending') {
                            <button
                              type="button"
                              (click)="deferInstallment(line.installment.id, line.purchase.description)"
                              class="flex h-7 w-7 items-center justify-center rounded-full border-0 cursor-pointer"
                              style="background: var(--m3-surface-low); color: var(--m3-on-surface-var)"
                              title="No entró en este cierre: pasar al próximo mes"
                            >
                              <app-icon name="chevron-right" [size]="14" />
                            </button>
                          }
                          <button
                            type="button"
                            (click)="store.toggleInstallmentStatus(line.installment.id)"
                            class="flex h-7 w-7 items-center justify-center rounded-full border-0 cursor-pointer"
                            [style.background]="line.installment.status === 'paid' ? 'var(--m3-positive-bg)' : 'var(--m3-surface-low)'"
                            [style.color]="line.installment.status === 'paid' ? 'var(--m3-positive-fg)' : 'var(--m3-on-surface-var)'"
                            [title]="line.installment.status === 'paid' ? 'Marcar pendiente' : 'Marcar pagada'"
                          >
                            <app-icon name="check" [size]="14" />
                          </button>
                        </div>
                      </div>
                    }

                    <!-- Fijos con débito automático en esta tarjeta -->
                    @for (fLine of stmt.fixedItems; track fLine.fixed.id) {
                      <div class="flex items-center justify-between gap-2 px-4 py-3">
                        <button
                          type="button"
                          (click)="openFixedAmountSheet(fLine)"
                          class="flex flex-1 items-center gap-3 min-w-0 text-left bg-transparent border-0 cursor-pointer p-0 hover:opacity-85 transition"
                          style="color: var(--m3-on-surface)"
                        >
                          <div
                            class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                            [style.background]="fLine.status === 'paid' ? 'var(--m3-positive-bg)' : 'var(--m3-terracotta-bg)'"
                            [style.color]="fLine.status === 'paid' ? 'var(--m3-positive-fg)' : 'var(--m3-terracotta-fg)'"
                          >
                            <app-icon name="calendar" [size]="15" />
                          </div>
                          <div class="min-w-0">
                            <div class="flex items-center gap-1.5 flex-wrap">
                              <span
                                class="truncate text-sm font-semibold"
                                [class.line-through]="fLine.status === 'paid'"
                                [class.opacity-60]="fLine.status === 'paid'"
                              >
                                {{ fLine.fixed.name }}
                              </span>
                              <span
                                class="rounded-full px-2 py-0.5 text-[10px] font-bold"
                                style="background: var(--m3-terracotta-bg); color: var(--m3-terracotta-fg)"
                              >
                                Fijo TC
                              </span>
                              @if (fLine.chargeCount >= 2) {
                                <span
                                  class="rounded-full px-2 py-0.5 text-[10px] font-bold"
                                  style="background: var(--m3-amber-bg); color: var(--m3-amber-fg)"
                                >
                                  x{{ fLine.chargeCount }} cobros
                                </span>
                              }
                              @if (fLine.isEstimated) {
                                <span class="text-[10px]" style="color: var(--m3-on-surface-var)">
                                  (est. · tocá para ajustar)
                                </span>
                              }
                            </div>
                            <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
                              @if (fLine.chargeDateLabels.length > 0) {
                                Cobro día {{ fLine.fixed.dueDay }} · Impacta {{ fLine.chargeDateLabels.join(' y ') }}
                              } @else {
                                Débito automático mensual
                                @if (fLine.fixed.dueDay) {
                                  · Día {{ fLine.fixed.dueDay }}
                                }
                              }
                            </div>
                          </div>
                        </button>

                        <div class="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            (click)="openFixedAmountSheet(fLine)"
                            class="text-sm font-bold bg-transparent border-0 cursor-pointer p-0"
                            [style.color]="fLine.fixed.currency === 'USD' ? 'var(--m3-usd-fg)' : 'var(--m3-on-surface)'"
                          >
                            @if (fLine.effectiveAmountMinorUnits > 0) {
                              <app-money
                                [minorUnits]="fLine.effectiveAmountMinorUnits"
                                [currency]="fLine.fixed.currency"
                              />
                            } @else {
                              <span class="text-xs font-semibold" style="color: var(--m3-amber-fg)">
                                Cargar monto
                              </span>
                            }
                          </button>
                          @if (fLine.status === 'pending') {
                            <button
                              type="button"
                              (click)="deferFixed(fLine.fixed.id, fLine.fixed.name)"
                              class="flex h-7 w-7 items-center justify-center rounded-full border-0 cursor-pointer"
                              style="background: var(--m3-surface-low); color: var(--m3-on-surface-var)"
                              title="No entró en este cierre: pasar al próximo mes"
                            >
                              <app-icon name="chevron-right" [size]="14" />
                            </button>
                          }
                        </div>
                      </div>
                    }

                    <!-- Ajustes y variaciones del resumen (sellos, percepción USD, reintegros, peajes) -->
                    @for (adj of stmt.adjustments; track adj.id) {
                      <button
                        type="button"
                        (click)="openEditAdjustment(stmt.card, adj)"
                        class="flex w-full items-center justify-between gap-3 px-4 py-3 text-left bg-transparent border-0 cursor-pointer hover:opacity-85 transition"
                        style="color: var(--m3-on-surface)"
                      >
                        <div class="flex items-center gap-3 min-w-0">
                          <div
                            class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-bold"
                            [style.background]="adjustmentBg(adj)"
                            [style.color]="adjustmentFg(adj)"
                          >
                            {{ adj.amountMinorUnits < 0 ? '-' : '+' }}
                          </div>
                          <div class="min-w-0">
                            <div class="flex items-center gap-1.5 flex-wrap">
                              <span
                                class="truncate text-sm font-semibold"
                                [class.line-through]="adj.status === 'paid'"
                                [class.opacity-60]="adj.status === 'paid'"
                              >
                                {{ adj.description }}
                              </span>
                              <span
                                class="rounded-full px-2 py-0.5 text-[10px] font-bold"
                                [style.background]="adjustmentBg(adj)"
                                [style.color]="adjustmentFg(adj)"
                              >
                                {{ adjustmentKindLabel(adj.kind) }}
                              </span>
                            </div>
                            @if (adj.notes) {
                              <div class="text-[11px] truncate" style="color: var(--m3-on-surface-var)">
                                {{ adj.notes }}
                              </div>
                            }
                          </div>
                        </div>

                        <div
                          class="text-sm font-bold shrink-0"
                          [style.color]="adj.amountMinorUnits < 0 ? 'var(--m3-positive-fg)' : adj.currency === 'USD' ? 'var(--m3-usd-fg)' : 'var(--m3-on-surface)'"
                        >
                          <app-money
                            [minorUnits]="adj.amountMinorUnits"
                            [currency]="adj.currency"
                            [showSign]="true"
                          />
                        </div>
                      </button>
                    }

                    <!-- Impuesto ARS estimado automático (ej. 1% sellos) -->
                    @if (stmt.estimatedArsTaxMinorUnits > 0) {
                      <button
                        type="button"
                        (click)="openNewAdjustment(stmt.card, 'tax', stmt.estimatedArsTaxMinorUnits, 'Impuesto sellos (' + stmt.arsTaxRatePct + '%)')"
                        class="flex w-full items-center justify-between gap-3 px-4 py-3 text-left bg-transparent border-0 cursor-pointer hover:opacity-85 transition"
                        style="color: var(--m3-on-surface)"
                      >
                        <div class="flex items-center gap-3 min-w-0">
                          <div
                            class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[11px] font-bold"
                            style="background: var(--m3-amber-bg); color: var(--m3-amber-fg)"
                          >
                            %
                          </div>
                          <div class="min-w-0">
                            <div class="flex items-center gap-1.5 flex-wrap">
                              <span class="truncate text-sm font-semibold">
                                Impuesto / Sellos ARS ({{ stmt.arsTaxRatePct }}%)
                              </span>
                              <span
                                class="rounded-full px-2 py-0.5 text-[10px] font-bold"
                                style="background: var(--m3-amber-bg); color: var(--m3-amber-fg)"
                              >
                                Estimado
                              </span>
                            </div>
                            <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
                              Calculado sobre consumos ARS · tocá para fijar el monto real
                            </div>
                          </div>
                        </div>

                        <div class="text-sm font-bold shrink-0" style="color: var(--m3-amber-fg)">
                          <app-money
                            [minorUnits]="stmt.estimatedArsTaxMinorUnits"
                            currency="ARS"
                            [showSign]="true"
                          />
                        </div>
                      </button>
                    }
                  </div>
                }

                <!-- Fijos TC fuera de este cierre (por fecha de cierre o diferidos manualmente) -->
                @if (stmt.skippedFixedItems.length > 0) {
                  <div
                    class="px-4 py-2.5 space-y-1.5 text-[11px]"
                    style="background: var(--m3-surface-low); border-top: 1px solid var(--m3-outline); color: var(--m3-on-surface-var)"
                  >
                    <div class="font-bold uppercase tracking-wide text-[10px]">
                      Fuera de este cierre ({{ stmt.billingWindow.startInclusive.shortLabel }}–{{ stmt.billingWindow.endInclusive.shortLabel }})
                    </div>
                    @for (sk of stmt.skippedFixedItems; track sk.fixed.id) {
                      <div class="flex items-center justify-between gap-2 flex-wrap">
                        <span>
                          <strong>{{ sk.fixed.name }}</strong>
                          @if (sk.reason === 'deferred') {
                            (no entró · diferido)
                          } @else if (sk.chargeDay) {
                            (cobro día {{ sk.chargeDay }})
                          }
                          · pasa a <strong>{{ formatShortMonth(sk.nextStatement.year, sk.nextStatement.month) }}</strong>
                        </span>
                        <div class="flex items-center gap-3">
                          @if (sk.reason === 'deferred') {
                            <button
                              type="button"
                              (click)="undoDeferFixed(sk.fixed.id)"
                              class="text-[11px] font-bold bg-transparent border-0 cursor-pointer p-0"
                              style="color: var(--m3-amber-fg)"
                            >
                              Volver a incluir
                            </button>
                          }
                          <button
                            type="button"
                            (click)="jumpToMonth(sk.nextStatement.year, sk.nextStatement.month)"
                            class="text-[11px] font-bold bg-transparent border-0 cursor-pointer p-0"
                            style="color: var(--m3-primary)"
                          >
                            Ver {{ formatShortMonth(sk.nextStatement.year, sk.nextStatement.month) }} →
                          </button>
                        </div>
                      </div>
                    }
                  </div>
                }

                <!-- Footer Acciones Tarjeta -->
                <div
                  class="px-4 py-3 flex items-center justify-between gap-2 flex-wrap"
                  style="background: var(--m3-surface-low)"
                >
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      (click)="openNewPurchase(stmt.card.id)"
                      class="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold border-0 cursor-pointer"
                      style="background: var(--m3-surface); color: var(--m3-on-surface)"
                    >
                      <app-icon name="plus" [size]="14" />
                      Compra
                    </button>
                    <button
                      type="button"
                      (click)="openNewAdjustment(stmt.card)"
                      class="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold border-0 cursor-pointer"
                      style="background: var(--m3-surface); color: var(--m3-on-surface)"
                    >
                      <app-icon name="plus" [size]="14" />
                      Ajuste / Reintegro
                    </button>
                  </div>

                  @if (stmt.pendingCount > 0) {
                    <button
                      type="button"
                      (click)="openPayStatement(stmt)"
                      class="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold border-0 cursor-pointer"
                      style="background: var(--m3-positive-fg); color: #FFFFFF"
                    >
                      <app-icon name="check-circle" [size]="15" />
                      Pagar Resumen
                    </button>
                  } @else if (stmt.isFullyPaid) {
                    <span class="inline-flex items-center gap-1 text-xs font-bold" style="color: var(--m3-positive-fg)">
                      <app-icon name="check-circle" [size]="15" />
                      Resumen liquidado
                    </span>
                  }
                </div>
                }
              </div>
            }
          </div>
        }
      }

      <!-- TAB 2: PROYECCIÓN FUTURA -->
      @if (activeTab() === 'projection') {
        <div class="m3-card p-4 space-y-3">
          <div class="flex items-center justify-between gap-3 flex-wrap">
            <div class="flex items-center gap-1.5">
              @for (h of horizonOptions; track h) {
                <button
                  type="button"
                  (click)="projectionMonths.set(h)"
                  class="rounded-full px-3 py-1.5 text-xs font-bold border-0 cursor-pointer"
                  [style.background]="projectionMonths() === h ? 'var(--m3-primary-container)' : 'var(--m3-surface-low)'"
                  [style.color]="projectionMonths() === h ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-var)'"
                >
                  {{ h }}m
                </button>
              }
            </div>

            <label class="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                [ngModel]="includeFixedInProjection()"
                (ngModelChange)="includeFixedInProjection.set($event)"
                class="h-4 w-4 accent-[#4357A6]"
              />
              Incluir fijos TC recurrentes
            </label>
          </div>

          <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
            Tocá cualquier mes para ver el detalle del resumen. Podés ingresar una cotización manual en un mes futuro para simular escenarios.
          </div>
        </div>

        <!-- Tabla Desktop / Cards Mobile -->
        <div class="m3-card overflow-hidden">
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse text-xs">
              <thead>
                <tr style="background: var(--m3-surface-low); color: var(--m3-on-surface-var)">
                  <th class="px-3.5 py-2.5 font-bold">Mes</th>
                  @for (card of store.activeCreditCards(); track card.id) {
                    <th class="hidden md:table-cell px-3 py-2.5 font-bold text-right">
                      <span class="inline-flex items-center gap-1.5">
                        <span class="h-2 w-2 rounded-full" [style.background]="card.color"></span>
                        {{ card.name }}
                      </span>
                    </th>
                  }
                  <th class="px-3 py-2.5 font-bold text-right">ARS</th>
                  <th class="px-3 py-2.5 font-bold text-right">USD</th>
                  <th class="hidden sm:table-cell px-3 py-2.5 font-bold text-right">Dólar sim.</th>
                  <th class="px-3.5 py-2.5 font-bold text-right">Pesificado</th>
                </tr>
              </thead>
              <tbody class="divide-y" style="border-color: var(--m3-outline)">
                @for (row of projectionRows(); track row.key) {
                  <tr class="hover:opacity-90">
                    <td class="px-3.5 py-3">
                      <button
                        type="button"
                        (click)="jumpToMonth(row.year, row.month)"
                        class="text-left bg-transparent border-0 cursor-pointer p-0"
                        style="color: var(--m3-on-surface)"
                      >
                        <div class="font-bold flex items-center gap-1.5">
                          <span>{{ formatShortMonth(row.year, row.month) }}</span>
                          @if (row.isFullyPaid) {
                            <span
                              class="rounded-full px-1.5 py-0.5 text-[9px] font-bold"
                              style="background: var(--m3-positive-bg); color: var(--m3-positive-fg)"
                            >
                              ✓
                            </span>
                          }
                        </div>
                        <div
                          class="mt-1 h-1.5 w-20 rounded-full overflow-hidden"
                          style="background: var(--m3-surface-low)"
                        >
                          <div
                            class="h-full rounded-full"
                            [style.width.%]="projectionBarPct(row.totalPesifiedArs)"
                            [style.background]="row.isFullyPaid ? 'var(--m3-positive-fg)' : 'var(--m3-primary)'"
                          ></div>
                        </div>
                      </button>
                    </td>

                    @for (c of row.byCard; track c.cardId) {
                      <td class="hidden md:table-cell px-3 py-3 text-right tabular-nums">
                        @if (c.totalPesifiedArs > 0) {
                          <app-money [minorUnits]="c.totalPesifiedArs" currency="ARS" />
                        } @else {
                          <span style="color: var(--m3-on-surface-var)">—</span>
                        }
                      </td>
                    }

                    <td class="px-3 py-3 text-right font-semibold tabular-nums">
                      @if (row.totalArs > 0) {
                        <app-money [minorUnits]="row.totalArs" currency="ARS" />
                      } @else {
                        <span style="color: var(--m3-on-surface-var)">—</span>
                      }
                    </td>

                    <td class="px-3 py-3 text-right font-semibold tabular-nums" style="color: var(--m3-usd-fg)">
                      @if (row.totalUsd > 0) {
                        <app-money [minorUnits]="row.totalUsd" currency="USD" />
                      } @else {
                        <span style="color: var(--m3-on-surface-var)">—</span>
                      }
                    </td>

                    <td class="hidden sm:table-cell px-3 py-3 text-right">
                      @if (row.totalUsd > 0) {
                        <input
                          type="text"
                          appDecimalInput
                          [ngModel]="monthRateOverrides()[row.key] ?? null"
                          (ngModelChange)="setMonthOverride(row.key, $event)"
                          [placeholder]="dollarRate().sell > 0 ? numberFormat.formatRate(dollarRate().sell) : 'Auto'"
                          class="w-24 rounded-xl px-2 py-1 text-right text-[11px] font-semibold tabular-nums outline-none"
                          style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
                          title="Override manual de dólar para simular este mes"
                        />
                      } @else {
                        <span style="color: var(--m3-on-surface-var)">—</span>
                      }
                    </td>

                    <td class="px-3.5 py-3 text-right font-bold tabular-nums">
                      @if (row.totalPesifiedArs > 0) {
                        <app-money [minorUnits]="row.totalPesifiedArs" currency="ARS" />
                      } @else {
                        <span style="color: var(--m3-on-surface-var)">$ 0</span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>
      }

      <!-- TAB 3: TODAS LAS COMPRAS -->
      @if (activeTab() === 'purchases') {
        <div class="m3-card p-3 flex items-center gap-2 flex-wrap">
          <input
            type="search"
            [ngModel]="purchaseSearch()"
            (ngModelChange)="purchaseSearch.set($event)"
            placeholder="Buscar compra..."
            class="flex-1 min-w-[160px] rounded-2xl px-3.5 py-2 text-xs outline-none"
            style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
          />
          <select
            [ngModel]="purchaseCardFilter()"
            (ngModelChange)="purchaseCardFilter.set($event)"
            class="rounded-2xl px-3 py-2 text-xs font-semibold outline-none"
            style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
          >
            <option value="">Todas las tarjetas</option>
            @for (card of store.creditCards(); track card.id) {
              @if (!card.deletedAtUtc) {
                <option [value]="card.id">
                  {{ card.name }}{{ card.archived ? ' (archivada)' : '' }}
                </option>
              }
            }
          </select>
        </div>

        @if (filteredPurchases().length === 0) {
          <div class="m3-card p-6 text-center space-y-2">
            <p class="text-sm font-bold">Todavía no cargaste compras en cuotas</p>
            <p class="text-xs" style="color: var(--m3-on-surface-var)">
              Usá <strong>+ Nueva compra</strong> para cargar consumos en 1 pago o N cuotas en ARS o USD.
            </p>
          </div>
        } @else {
          <div class="m3-card divide-y" style="border-color: var(--m3-outline)">
            @for (item of filteredPurchases(); track item.purchase.id) {
              <button
                type="button"
                (click)="openEditPurchase(item.purchase)"
                class="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left bg-transparent border-0 cursor-pointer hover:opacity-85 transition"
                style="color: var(--m3-on-surface)"
              >
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-2 flex-wrap">
                    <span
                      class="h-2.5 w-2.5 rounded-full shrink-0"
                      [style.background]="item.cardColor"
                    ></span>
                    <span class="truncate text-sm font-bold">{{ item.purchase.description }}</span>
                    @if (item.purchase.isReimbursable) {
                      <span
                        class="rounded-full px-2 py-0.5 text-[10px] font-bold"
                        style="background: var(--m3-lavender-bg); color: var(--m3-lavender-fg)"
                      >
                        Reembolsable
                      </span>
                    }
                  </div>
                  <div class="mt-0.5 text-[11px]" style="color: var(--m3-on-surface-var)">
                    {{ item.cardName }} · {{ item.rangeLabel }} · {{ item.paidCount }}/{{ item.purchase.installmentsCount }} pagadas
                  </div>
                  <div
                    class="mt-1.5 h-1.5 w-32 rounded-full overflow-hidden"
                    style="background: var(--m3-surface-low)"
                  >
                    <div
                      class="h-full rounded-full"
                      [style.width.%]="(item.paidCount / item.purchase.installmentsCount) * 100"
                      style="background: var(--m3-positive-fg)"
                    ></div>
                  </div>
                </div>
                <div class="text-right shrink-0">
                  <div
                    class="text-sm font-bold"
                    [style.color]="item.purchase.currency === 'USD' ? 'var(--m3-usd-fg)' : 'var(--m3-on-surface)'"
                  >
                    <app-money
                      [minorUnits]="item.purchase.totalAmountMinorUnits"
                      [currency]="item.purchase.currency"
                    />
                  </div>
                  <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
                    {{ item.purchase.installmentsCount }} {{ item.purchase.installmentsCount === 1 ? 'pago' : 'cuotas' }}
                  </div>
                </div>
              </button>
            }
          </div>
        }
      }
    </div>
  `,
})
export class CardsComponent {
  readonly store = inject(FinanceStoreService);
  readonly fx = inject(ExchangeRateService);
  readonly numberFormat = inject(NumberFormatService);
  private readonly bottomSheet = inject(MatBottomSheet);
  private readonly snack = inject(MatSnackBar);
  readonly String = String;

  private readonly now = new Date();
  readonly activeTab = signal<CardsTab>('statement');
  readonly selectedYear = signal<number>(this.now.getFullYear());
  readonly selectedMonth = signal<number>(this.now.getMonth() + 1);

  readonly horizonOptions = [6, 12, 18, 24];
  readonly projectionMonths = signal<number>(12);
  readonly includeFixedInProjection = signal<boolean>(true);
  readonly monthRateOverrides = signal<Record<string, number>>({});

  readonly purchaseSearch = signal<string>('');
  readonly purchaseCardFilter = signal<string>('');

  readonly editingDatesCardId = signal<string | null>(null);
  readonly editClosingDay = signal<number | null>(28);
  readonly editDueDay = signal<number | null>(10);
  readonly editTaxRatePct = signal<number | null>(1);
  readonly expandedPaidKeys = signal<Set<string>>(new Set());

  parseNullable(val: unknown): number | null {
    return toNullableNumber(val);
  }

  readonly dollarRate = computed(() => this.store.effectiveDollarRate());

  readonly selectedMonthLabel = computed(() =>
    formatMonthLabel(this.selectedYear(), this.selectedMonth()),
  );

  readonly isCurrentMonthSelected = computed(
    () =>
      this.selectedYear() === this.now.getFullYear() &&
      this.selectedMonth() === this.now.getMonth() + 1,
  );

  readonly statements = computed(() => {
    const year = this.selectedYear();
    const month = this.selectedMonth();
    const rate = this.dollarRate().sell;
    const purchases = this.store.activeCardPurchases();
    const installments = this.store.activeCardInstallments();
    const fixedExpenses = this.store.activeFixedExpenses();
    const fixedEntries = this.store.activeFixedEntries();
    const adjustments = this.store.activeCardStatementAdjustments();

    const computedStatements = this.store
      .creditCards()
      .filter((c) => !c.deletedAtUtc)
      .map((card) =>
        computeCardStatement(
          card,
          year,
          month,
          purchases,
          installments,
          fixedExpenses,
          fixedEntries,
          rate,
          !card.archived,
          adjustments,
        ),
      )
      .filter((stmt) => !stmt.card.archived || stmt.hasItems);

    return sortCardStatements(computedStatements);
  });

  readonly consolidatedMonth = computed(() => {
    let totalArs = 0;
    let totalUsd = 0;
    let pendingArs = 0;
    let pendingUsd = 0;
    for (const s of this.statements()) {
      totalArs += s.totalArs;
      totalUsd += s.totalUsd;
      pendingArs += s.pendingArs;
      pendingUsd += s.pendingUsd;
    }
    const rate = this.dollarRate().sell;
    return {
      totalArs,
      totalUsd,
      pendingArs,
      pendingUsd,
      totalPesifiedArs: totalArs + pesifyUsdMinorUnits(totalUsd, rate),
      pendingPesifiedArs: pendingArs + pesifyUsdMinorUnits(pendingUsd, rate),
    };
  });

  readonly projectionRows = computed(() => {
    return computeMonthlyProjection(
      this.store.activeCreditCards(),
      this.now.getFullYear(),
      this.now.getMonth() + 1,
      this.projectionMonths(),
      this.store.activeCardPurchases(),
      this.store.activeCardInstallments(),
      this.store.activeFixedExpenses(),
      this.store.activeFixedEntries(),
      this.dollarRate().sell,
      this.monthRateOverrides(),
      this.includeFixedInProjection(),
      this.store.activeCardStatementAdjustments(),
    );
  });

  readonly maxProjectionPesified = computed(() => {
    return this.projectionRows().reduce((max, r) => Math.max(max, r.totalPesifiedArs), 0);
  });

  readonly filteredPurchases = computed(() => {
    const q = this.purchaseSearch().trim().toLowerCase();
    const cardFilter = this.purchaseCardFilter();
    const cardsMap = this.store.creditCardsMap();
    const installments = this.store.activeCardInstallments();

    const paidByPurchase = new Map<string, number>();
    for (const inst of installments) {
      if (inst.status === 'paid') {
        paidByPurchase.set(inst.purchaseId, (paidByPurchase.get(inst.purchaseId) ?? 0) + 1);
      }
    }

    return this.store
      .activeCardPurchases()
      .filter((p) => (!cardFilter ? true : p.creditCardId === cardFilter))
      .filter((p) =>
        !q
          ? true
          : p.description.toLowerCase().includes(q) || (p.notes?.toLowerCase().includes(q) ?? false),
      )
      .map((p) => {
        const card = cardsMap.get(p.creditCardId);
        const start = formatShortMonthYear(p.firstStatementYear, p.firstStatementMonth);
        const endDate = addMonths(p.firstStatementYear, p.firstStatementMonth, p.installmentsCount - 1);
        const rangeLabel =
          p.installmentsCount === 1
            ? start
            : `${start} → ${formatShortMonthYear(endDate.year, endDate.month)}`;
        return {
          purchase: p,
          cardName: card?.name ?? 'Tarjeta',
          cardColor: card?.color ?? '#4357A6',
          paidCount: paidByPurchase.get(p.id) ?? 0,
          rangeLabel,
        };
      });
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

  jumpToMonth(year: number, month: number): void {
    this.selectedYear.set(year);
    this.selectedMonth.set(month);
    this.activeTab.set('statement');
  }

  setMonthOverride(key: string, value: number | string | null): void {
    const num = Number(value);
    const current = { ...this.monthRateOverrides() };
    if (Number.isFinite(num) && num > 0) {
      current[key] = num;
    } else {
      delete current[key];
    }
    this.monthRateOverrides.set(current);
  }

  projectionBarPct(pesified: number): number {
    const max = this.maxProjectionPesified();
    if (max <= 0 || pesified <= 0) return 0;
    return Math.max(4, Math.round((pesified / max) * 100));
  }

  formatShortMonth(year: number, month: number): string {
    return formatShortMonthYear(year, month);
  }

  categoryName(catId: string | null): string {
    if (!catId) return 'Sin categoría';
    return this.store.categoriesMap().get(catId)?.name ?? 'Categoría';
  }

  openNewPurchase(defaultCardId?: string): void {
    this.bottomSheet.open(CardPurchaseSheetComponent, {
      panelClass: 'gastos-bottom-sheet',
      data: {
        defaultCardId,
        defaultYear: this.selectedYear(),
        defaultMonth: this.selectedMonth(),
      },
    });
  }

  openEditPurchase(purchase: CardPurchase): void {
    this.bottomSheet.open(CardPurchaseSheetComponent, {
      panelClass: 'gastos-bottom-sheet',
      data: { purchase },
    });
  }

  openPayStatement(statement: CardStatementSummary): void {
    this.bottomSheet.open(PayStatementSheetComponent, {
      panelClass: 'gastos-bottom-sheet',
      data: { statement },
    });
  }

  openFixedAmountSheet(line: StatementFixedLine): void {
    this.bottomSheet.open(FixedPaySheetComponent, {
      panelClass: 'gastos-bottom-sheet',
      data: {
        expense: line.fixed,
        year: this.selectedYear(),
        month: this.selectedMonth(),
        entry: line.entry,
        defaultStatus: line.status,
      },
    });
  }

  cardDates(card: CreditCard): { closingDay: number; dueDay: number; isOverride: boolean } {
    return getCardDatesForMonth(card, this.selectedYear(), this.selectedMonth());
  }

  private statementExpandKey(stmt: CardStatementSummary): string {
    return `${stmt.year}-${stmt.month}:${stmt.card.id}`;
  }

  isStatementExpanded(stmt: CardStatementSummary): boolean {
    if (!stmt.isFullyPaid) return true;
    return this.expandedPaidKeys().has(this.statementExpandKey(stmt));
  }

  togglePaidStatement(stmt: CardStatementSummary): void {
    const key = this.statementExpandKey(stmt);
    const next = new Set(this.expandedPaidKeys());
    if (next.has(key)) next.delete(key);
    else next.add(key);
    this.expandedPaidKeys.set(next);
  }

  openEditCardDates(card: CreditCard): void {
    if (this.editingDatesCardId() === card.id) {
      this.editingDatesCardId.set(null);
      return;
    }
    const d = this.cardDates(card);
    this.editingDatesCardId.set(card.id);
    this.editClosingDay.set(d.closingDay);
    this.editDueDay.set(d.dueDay);
    this.editTaxRatePct.set(getCardArsTaxRatePct(card));
  }

  async saveCardDates(cardId: string, applyAsDefault: boolean): Promise<void> {
    const card = this.store.creditCardsMap().get(cardId);
    const fallback = card ? this.cardDates(card) : { closingDay: 28, dueDay: 10 };
    await this.store.saveCardStatementDates(
      cardId,
      this.selectedYear(),
      this.selectedMonth(),
      this.editClosingDay() ?? fallback.closingDay,
      this.editDueDay() ?? fallback.dueDay,
      applyAsDefault,
    );
    const nextTax = this.editTaxRatePct();
    if (card && nextTax !== null && nextTax !== getCardArsTaxRatePct(card)) {
      await this.store.saveCardTaxRate(cardId, nextTax);
    }
    this.editingDatesCardId.set(null);
  }

  openNewAdjustment(
    card: CreditCard,
    defaultKind?: CardStatementAdjustmentKind,
    defaultAmountMinorUnits?: number,
    defaultDescription?: string,
  ): void {
    this.bottomSheet.open(CardAdjustmentSheetComponent, {
      panelClass: 'gastos-bottom-sheet',
      data: {
        card,
        year: this.selectedYear(),
        month: this.selectedMonth(),
        defaultKind,
        defaultAmountMinorUnits,
        defaultDescription,
      },
    });
  }

  openEditAdjustment(card: CreditCard, adjustment: CardStatementAdjustment): void {
    this.bottomSheet.open(CardAdjustmentSheetComponent, {
      panelClass: 'gastos-bottom-sheet',
      data: {
        card,
        year: this.selectedYear(),
        month: this.selectedMonth(),
        adjustment,
      },
    });
  }

  async deferFixed(fixedExpenseId: string, name: string): Promise<void> {
    await this.store.deferFixedToNextStatement(
      fixedExpenseId,
      this.selectedYear(),
      this.selectedMonth(),
    );
    const next = addMonths(this.selectedYear(), this.selectedMonth(), 1);
    this.snack.open(
      `"${name}" pasó a ${formatShortMonthYear(next.year, next.month)}`,
      'OK',
      { duration: 2400 },
    );
  }

  async undoDeferFixed(fixedExpenseId: string): Promise<void> {
    await this.store.undoDeferFixed(fixedExpenseId, this.selectedYear(), this.selectedMonth());
    this.snack.open('Fijo vuelto a incluir en este resumen', 'OK', { duration: 2000 });
  }

  async deferInstallment(installmentId: string, description: string): Promise<void> {
    await this.store.deferCardInstallmentToNextMonth(installmentId);
    const next = addMonths(this.selectedYear(), this.selectedMonth(), 1);
    this.snack.open(
      `"${description}" pasó a ${formatShortMonthYear(next.year, next.month)}`,
      'OK',
      { duration: 2400 },
    );
  }

  adjustmentKindLabel(kind: CardStatementAdjustmentKind): string {
    switch (kind) {
      case 'tax':
        return 'Impuesto';
      case 'usd_tax_refundable':
        return 'Imp. USD a recuperar';
      case 'credit':
        return 'Reintegro';
      case 'minor_untracked':
        return 'Gastos menores';
    }
  }

  adjustmentBg(adj: CardStatementAdjustment): string {
    if (adj.amountMinorUnits < 0 || adj.kind === 'credit') return 'var(--m3-positive-bg)';
    if (adj.kind === 'usd_tax_refundable') return 'var(--m3-lavender-bg)';
    if (adj.kind === 'tax') return 'var(--m3-amber-bg)';
    return 'var(--m3-primary-container)';
  }

  adjustmentFg(adj: CardStatementAdjustment): string {
    if (adj.amountMinorUnits < 0 || adj.kind === 'credit') return 'var(--m3-positive-fg)';
    if (adj.kind === 'usd_tax_refundable') return 'var(--m3-lavender-fg)';
    if (adj.kind === 'tax') return 'var(--m3-amber-fg)';
    return 'var(--m3-on-primary-container)';
  }
}
