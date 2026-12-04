import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  formatMoney,
  formatMonthLabel,
  formatShortMonthYear,
  fromMinorUnits,
  todayIso,
  toMinorUnits,
  toNullableNumber,
} from '../../core/models/finance.models';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import {
  addMonths,
  type CardStatementSummary,
  pesifyUsdMinorUnits,
} from '../../core/utils/phase2-calculations';
import { AppIconComponent } from '../../shared/components/app-icon.component';

export interface PayStatementSheetData {
  statement: CardStatementSummary;
}

@Component({
  selector: 'app-pay-statement-sheet',
  standalone: true,
  imports: [FormsModule, AppIconComponent],
  template: `
    <div class="px-5 pb-6 pt-3 select-none">
      <div class="mx-auto mb-3 h-1 w-10 rounded-full" style="background: var(--m3-outline)"></div>

      <!-- Header -->
      <div class="mb-4 flex items-center justify-between">
        <div>
          <h2 class="text-base font-bold" style="color: var(--m3-on-surface)">
            Pagar resumen · {{ statement.card.name }}
          </h2>
          <p class="text-xs" style="color: var(--m3-on-surface-var)">
            {{ monthLabel }} · {{ includedInstallments().length }} cuotas + {{ includedFixedLines().length }} fijos
            @if (deferredCount() > 0) {
              · {{ deferredCount() }} a {{ nextMonthShortLabel }}
            }
          </p>
        </div>
        <button
          type="button"
          (click)="close()"
          class="flex h-9 w-9 items-center justify-center rounded-full border-0 cursor-pointer"
          style="background: var(--m3-surface-low); color: var(--m3-on-surface-var)"
        >
          <app-icon name="x" [size]="18" />
        </button>
      </div>

      <form (ngSubmit)="onConfirm()" class="space-y-3.5">
        <!-- Control rápido: ¿Algún fijo o cuota no entró en este cierre? -->
        @if (pendingInstallments.length + pendingFixedLines.length > 0) {
          <div
            class="rounded-2xl overflow-hidden"
            style="background: var(--m3-surface-low); border: 1px solid var(--m3-outline)"
          >
            <button
              type="button"
              (click)="showItemsPicker.set(!showItemsPicker())"
              class="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left bg-transparent border-0 cursor-pointer text-xs font-semibold"
              style="color: var(--m3-on-surface)"
            >
              <span>
                ¿Algún fijo o cuota no entró en este cierre?
                @if (deferredCount() > 0) {
                  <span
                    class="ml-1 rounded-full px-2 py-0.5 text-[10px] font-bold"
                    style="background: var(--m3-amber-bg); color: var(--m3-amber-fg)"
                  >
                    {{ deferredCount() }} pasan a {{ nextMonthShortLabel }}
                  </span>
                }
              </span>
              <span class="text-[11px] font-bold" style="color: var(--m3-primary)">
                {{ showItemsPicker() ? 'Ocultar' : 'Revisar' }}
              </span>
            </button>

            @if (showItemsPicker()) {
              <div class="px-3.5 pb-3 pt-1 space-y-1.5" style="border-top: 1px solid var(--m3-outline)">
                <div class="text-[11px] mb-1" style="color: var(--m3-on-surface-var)">
                  Destildá los ítems que no entraron en el cierre: se moverán automáticamente a <strong>{{ nextMonthShortLabel }}</strong>.
                </div>

                @for (fLine of pendingFixedLines; track fLine.fixed.id) {
                  <label class="flex items-center justify-between gap-2 text-xs py-1 cursor-pointer">
                    <span class="inline-flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        [checked]="!excludedFixedIds().has(fLine.fixed.id)"
                        (change)="toggleFixedIncluded(fLine.fixed.id)"
                        class="h-4 w-4 accent-[#4357A6]"
                      />
                      <span
                        class="truncate font-semibold"
                        [class.line-through]="excludedFixedIds().has(fLine.fixed.id)"
                        [class.opacity-50]="excludedFixedIds().has(fLine.fixed.id)"
                      >
                        {{ fLine.fixed.name }}
                      </span>
                      <span
                        class="rounded-full px-1.5 py-0.5 text-[9px] font-bold shrink-0"
                        style="background: var(--m3-terracotta-bg); color: var(--m3-terracotta-fg)"
                      >
                        Fijo
                      </span>
                    </span>
                    <span class="tabular-nums font-bold shrink-0">
                      {{ fLine.fixed.currency === 'USD' ? formatUsd(fLine.effectiveAmountMinorUnits) : formatArs(fLine.effectiveAmountMinorUnits) }}
                    </span>
                  </label>
                }

                @for (line of pendingInstallments; track line.installment.id) {
                  <label class="flex items-center justify-between gap-2 text-xs py-1 cursor-pointer">
                    <span class="inline-flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        [checked]="!excludedInstallmentIds().has(line.installment.id)"
                        (change)="toggleInstallmentIncluded(line.installment.id)"
                        class="h-4 w-4 accent-[#4357A6]"
                      />
                      <span
                        class="truncate font-semibold"
                        [class.line-through]="excludedInstallmentIds().has(line.installment.id)"
                        [class.opacity-50]="excludedInstallmentIds().has(line.installment.id)"
                      >
                        {{ line.purchase.description }}
                        <span class="opacity-70">({{ line.installment.installmentNumber }}/{{ line.purchase.installmentsCount }})</span>
                      </span>
                    </span>
                    <span class="tabular-nums font-bold shrink-0">
                      {{ line.purchase.currency === 'USD' ? formatUsd(line.installment.amountMinorUnits) : formatArs(line.installment.amountMinorUnits) }}
                    </span>
                  </label>
                }
              </div>
            }
          </div>
        }

        <!-- Resumen calculado -->
        <div
          class="rounded-2xl p-3.5 space-y-1.5"
          style="background: var(--m3-digital-bg); color: var(--m3-digital-fg)"
        >
          <div class="flex items-center justify-between text-xs">
            <span>Consumos ARS incluidos (cuotas + fijos)</span>
            <strong class="tabular-nums">{{ formatArs(includedPendingArs()) }}</strong>
          </div>
          @for (adj of existingOtherPendingAdjs; track adj.id) {
            <div class="flex items-center justify-between text-xs">
              <span class="truncate pr-2">{{ adj.description }}</span>
              <strong class="tabular-nums shrink-0">
                {{ adj.currency === 'USD' ? formatSignedUsd(adj.amountMinorUnits) : formatSignedArs(adj.amountMinorUnits) }}
              </strong>
            </div>
          }
          @if (includedPendingUsd() > 0) {
            <div class="flex items-center justify-between text-xs pt-1" style="border-top: 1px solid rgba(35, 67, 125, 0.14)">
              <span>Pendiente en USD</span>
              <strong class="tabular-nums">{{ formatUsd(includedPendingUsd()) }}</strong>
            </div>
          }
        </div>

        <!-- Impuestos / Sellos (prellenado con % de la tarjeta) + Total real del banco (opcional) -->
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label class="mb-1 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
              Impuestos / Sellos ARS ($)
              @if (statement.arsTaxRatePct > 0) {
                <span class="opacity-75">({{ statement.arsTaxRatePct }}% est.)</span>
              }
            </label>
            <input
              type="number"
              inputmode="decimal"
              step="0.01"
              min="0"
              name="bankTaxes"
              [ngModel]="bankTaxesInput()"
              (ngModelChange)="onBankTaxesManualChange($event)"
              placeholder="0,00"
              class="w-full rounded-2xl px-3.5 py-2.5 text-sm font-bold tabular-nums outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            />
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
              Total ARS del resumen real (opc.)
            </label>
            <input
              type="number"
              inputmode="decimal"
              step="0.01"
              min="0"
              name="bankTotalArs"
              [ngModel]="bankStatementTotalArsInput()"
              (ngModelChange)="onBankTotalArsChange($event)"
              placeholder="Autocalcula peajes / dif."
              class="w-full rounded-2xl px-3.5 py-2.5 text-sm font-bold tabular-nums outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            />
          </div>
        </div>

        <!-- Gastos menores (peajes / diferencia) + Reintegro adicional -->
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label class="mb-1 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
              Gastos menores / Peajes ($)
            </label>
            <input
              type="number"
              inputmode="decimal"
              step="0.01"
              name="minorUntracked"
              [ngModel]="minorUntrackedInput()"
              (ngModelChange)="onMinorUntrackedManualChange($event)"
              placeholder="0,00 (puede ser -)"
              class="w-full rounded-2xl px-3.5 py-2.5 text-sm font-bold tabular-nums outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            />
            @if (minorUntrackedMinor() !== 0) {
              <input
                type="text"
                name="minorLabel"
                [ngModel]="minorUntrackedDescription()"
                (ngModelChange)="minorUntrackedDescription.set($event)"
                placeholder="Ej: Peajes / gastos menores"
                class="mt-1.5 w-full rounded-xl px-3 py-1.5 text-[11px] outline-none"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
              />
            }
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
              Reintegro adicional a favor (-$)
            </label>
            <input
              type="number"
              inputmode="decimal"
              step="0.01"
              min="0"
              name="extraCredit"
              [ngModel]="extraCreditInput()"
              (ngModelChange)="onExtraCreditChange($event)"
              placeholder="0,00"
              class="w-full rounded-2xl px-3.5 py-2.5 text-sm font-bold tabular-nums outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-positive-fg); border: 1px solid var(--m3-outline)"
            />
            @if (extraCreditMinor() > 0) {
              <input
                type="text"
                name="extraCreditDesc"
                [ngModel]="extraCreditDescription()"
                (ngModelChange)="extraCreditDescription.set($event)"
                placeholder="Ej: Reintegro impuesto USD mes ant."
                class="mt-1.5 w-full rounded-xl px-3 py-1.5 text-[11px] outline-none"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
              />
            }
          </div>
        </div>

        <!-- Pago USD (si existen consumos en USD) -->
        @if (includedPendingUsd() > 0) {
          <div class="rounded-2xl p-3.5 space-y-3" style="background: var(--m3-usd-bg); color: var(--m3-usd-fg)">
            <div class="text-xs font-bold">¿Cómo pagás los {{ formatUsd(usdAmountMinor()) }}?</div>
            <div class="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                (click)="setUsdMode('usd_account')"
                class="rounded-xl px-3 py-2 text-xs font-bold border-0 cursor-pointer transition"
                [style.background]="usdMode() === 'usd_account' ? 'var(--m3-surface)' : 'rgba(255,255,255,0.4)'"
                [style.color]="'var(--m3-usd-fg)'"
              >
                Desde cuenta USD
              </button>
              <button
                type="button"
                (click)="setUsdMode('pesified')"
                class="rounded-xl px-3 py-2 text-xs font-bold border-0 cursor-pointer transition"
                [style.background]="usdMode() === 'pesified' ? 'var(--m3-surface)' : 'rgba(255,255,255,0.4)'"
                [style.color]="'var(--m3-usd-fg)'"
              >
                Pesificado en ARS
              </button>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <div>
                <label class="mb-1 block text-[11px] font-semibold opacity-80">Monto USD</label>
                <input
                  type="number"
                  inputmode="decimal"
                  step="0.01"
                  min="0"
                  name="usdAmount"
                  [ngModel]="usdAmountInput()"
                  (ngModelChange)="onUsdAmountManualChange($event)"
                  placeholder="0,00"
                  class="w-full rounded-xl px-3 py-2 text-xs font-bold tabular-nums outline-none border-0"
                  style="background: var(--m3-surface); color: var(--m3-on-surface)"
                />
              </div>

              @if (usdMode() === 'usd_account') {
                <div>
                  <label class="mb-1 block text-[11px] font-semibold opacity-80">Cuenta USD</label>
                  <select
                    name="usdOrigin"
                    [ngModel]="usdOriginId()"
                    (ngModelChange)="usdOriginId.set($event)"
                    class="w-full rounded-xl px-2.5 py-2 text-xs font-bold outline-none border-0"
                    style="background: var(--m3-surface); color: var(--m3-on-surface)"
                  >
                    @for (o of usdOrigins(); track o.id) {
                      <option [value]="o.id">{{ o.name }}</option>
                    }
                  </select>
                </div>
              } @else {
                <div>
                  <label class="mb-1 block text-[11px] font-semibold opacity-80">Cotización ($ / US$)</label>
                  <input
                    type="number"
                    inputmode="decimal"
                    step="0.01"
                    min="0"
                    name="usdRate"
                    [ngModel]="usdRateInput()"
                    (ngModelChange)="onUsdRateChange($event)"
                    placeholder="0,00"
                    class="w-full rounded-xl px-3 py-2 text-xs font-bold tabular-nums outline-none border-0"
                    style="background: var(--m3-surface); color: var(--m3-on-surface)"
                  />
                </div>
              }
            </div>

            <!-- Impuesto / percepción a pagos en USD cuando pagás desde cuenta USD -->
            @if (usdMode() === 'usd_account') {
              <div class="pt-2 space-y-2" style="border-top: 1px solid rgba(23, 93, 87, 0.16)">
                <div class="text-[11px] font-bold">Impuesto / percepción por consumos USD (en ARS):</div>
                <div class="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    (click)="setUsdTaxMode('deducted')"
                    class="rounded-xl px-2.5 py-1.5 text-[11px] font-bold border-0 cursor-pointer transition"
                    [style.background]="usdTaxMode() === 'deducted' ? 'var(--m3-surface)' : 'rgba(255,255,255,0.4)'"
                    [style.color]="'var(--m3-usd-fg)'"
                  >
                    Descontado al pagar ($0)
                  </button>
                  <button
                    type="button"
                    (click)="setUsdTaxMode('pay_and_refund')"
                    class="rounded-xl px-2.5 py-1.5 text-[11px] font-bold border-0 cursor-pointer transition"
                    [style.background]="usdTaxMode() === 'pay_and_refund' ? 'var(--m3-surface)' : 'rgba(255,255,255,0.4)'"
                    [style.color]="'var(--m3-usd-fg)'"
                  >
                    Pago total (vuelve al cierre)
                  </button>
                </div>

                @if (usdTaxMode() === 'pay_and_refund') {
                  <div class="space-y-2">
                    <div>
                      <label class="mb-1 block text-[11px] font-semibold opacity-85">
                        Monto percepción USD pagada en ARS ($)
                      </label>
                      <input
                        type="number"
                        inputmode="decimal"
                        step="0.01"
                        min="0"
                        name="usdRefundableTax"
                        [ngModel]="usdRefundableTaxInput()"
                        (ngModelChange)="onUsdRefundableTaxChange($event)"
                        placeholder="Ej: 24500"
                        class="w-full rounded-xl px-3 py-2 text-xs font-bold tabular-nums outline-none border-0"
                        style="background: var(--m3-surface); color: var(--m3-on-surface)"
                      />
                    </div>
                    <label class="flex items-center gap-2 text-[11px] font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        name="createNextRefund"
                        [ngModel]="createNextMonthUsdTaxRefund()"
                        (ngModelChange)="createNextMonthUsdTaxRefund.set($event)"
                        class="h-3.5 w-3.5 accent-[#175D57]"
                      />
                      <span>Crear reintegro esperado en {{ nextMonthShortLabel }} automáticamente</span>
                    </label>
                  </div>
                }
              </div>
            }
          </div>
        }

        <!-- Origen ARS + Fecha -->
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label class="mb-1 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
              Pagar ARS desde
            </label>
            <select
              name="arsOrigin"
              [ngModel]="arsOriginId()"
              (ngModelChange)="arsOriginId.set($event)"
              class="w-full rounded-2xl px-3 py-2.5 text-xs font-semibold outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            >
              @for (o of store.activeOrigins(); track o.id) {
                <option [value]="o.id">{{ o.name }}</option>
              }
            </select>
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
              Fecha de pago
            </label>
            <input
              type="date"
              name="paymentDate"
              required
              [ngModel]="paymentDate()"
              (ngModelChange)="paymentDate.set($event)"
              class="w-full rounded-2xl px-3 py-2.5 text-xs font-semibold outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            />
          </div>
        </div>

        <input
          type="text"
          name="notes"
          [ngModel]="notes()"
          (ngModelChange)="notes.set($event)"
          placeholder="Nota opcional del pago..."
          class="w-full rounded-2xl px-3.5 py-2 text-xs outline-none"
          style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
        />

        <!-- Total final a registrar en libro diario -->
        <div
          class="rounded-2xl p-3.5 space-y-1.5"
          style="background: var(--m3-surface-low); border: 1px solid var(--m3-outline)"
        >
          <div class="text-[11px] font-semibold uppercase tracking-wide" style="color: var(--m3-on-surface-var)">
            Movimientos que se van a crear
          </div>
          @if (totalArsOut() > 0) {
            <div class="flex items-center justify-between text-sm font-bold">
              <span>1 salida en ARS (todo junto)</span>
              <span class="tabular-nums" style="color: var(--m3-negative-fg)">
                -{{ formatArs(totalArsOut()) }}
              </span>
            </div>
          } @else if (leftoverCreditArs() < 0) {
            <div class="flex items-center justify-between text-xs font-bold" style="color: var(--m3-positive-fg)">
              <span>Sin salida ARS · Saldo a favor pasa a {{ nextMonthShortLabel }}</span>
              <span class="tabular-nums">{{ formatArs(leftoverCreditArs()) }}</span>
            </div>
          }
          @if (usdMode() === 'usd_account' && usdAmountMinor() > 0) {
            <div class="flex items-center justify-between text-sm font-bold">
              <span>1 salida en USD</span>
              <span class="tabular-nums" style="color: var(--m3-negative-fg)">
                -{{ formatUsd(usdAmountMinor()) }}
              </span>
            </div>
          }
          <div class="pt-1 text-[11px] space-y-0.5" style="color: var(--m3-on-surface-var)">
            <div>
              Se liquidarán {{ includedInstallments().length }} cuotas, {{ includedFixedLines().length }} fijos y los ajustes de {{ monthLabel }}.
            </div>
            @if (deferredCount() > 0) {
              <div style="color: var(--m3-amber-fg)">
                {{ deferredCount() }} ítem(s) no incluidos pasarán automáticamente a {{ nextMonthShortLabel }}.
              </div>
            }
            @if (usdMode() === 'usd_account' && usdTaxMode() === 'pay_and_refund' && usdRefundableTaxMinor() > 0 && createNextMonthUsdTaxRefund()) {
              <div style="color: var(--m3-positive-fg)">
                Se creará un reintegro esperado de -{{ formatArs(usdRefundableTaxMinor()) }} en {{ nextMonthShortLabel }}.
              </div>
            }
          </div>
        </div>

        <button
          type="submit"
          [disabled]="!canSubmit()"
          class="w-full rounded-full py-3.5 text-sm font-bold border-0 cursor-pointer disabled:opacity-40"
          style="background: var(--m3-positive-fg); color: #FFFFFF"
        >
          Confirmar pago de resumen
        </button>
      </form>
    </div>
  `,
})
export class PayStatementSheetComponent {
  readonly store = inject(FinanceStoreService);
  private readonly sheetRef = inject(MatBottomSheetRef<PayStatementSheetComponent>);
  private readonly snack = inject(MatSnackBar);
  private readonly data = inject<PayStatementSheetData>(MAT_BOTTOM_SHEET_DATA);

  readonly statement = this.data.statement;
  readonly monthLabel = formatMonthLabel(this.statement.year, this.statement.month);
  readonly nextMonthShortLabel = (() => {
    const next = addMonths(this.statement.year, this.statement.month, 1);
    return formatShortMonthYear(next.year, next.month);
  })();

  readonly pendingInstallments = this.statement.installments.filter(
    (l) => l.installment.status === 'pending',
  );
  readonly pendingFixedLines = this.statement.fixedItems.filter(
    (l) => l.status === 'pending',
  );
  private readonly pendingAdjustments = this.statement.adjustments.filter(
    (a) => a.status === 'pending',
  );
  private readonly existingPendingTaxArs = this.pendingAdjustments
    .filter((a) => a.kind === 'tax' && a.currency === 'ARS')
    .reduce((sum, a) => sum + a.amountMinorUnits, 0);
  readonly existingOtherPendingAdjs = this.pendingAdjustments.filter(
    (a) => !(a.kind === 'tax' && a.currency === 'ARS'),
  );
  private readonly existingOtherPendingArs = this.existingOtherPendingAdjs
    .filter((a) => a.currency === 'ARS')
    .reduce((sum, a) => sum + a.amountMinorUnits, 0);
  private readonly existingOtherPendingUsd = this.existingOtherPendingAdjs
    .filter((a) => a.currency === 'USD')
    .reduce((sum, a) => sum + a.amountMinorUnits, 0);

  readonly showItemsPicker = signal<boolean>(false);
  readonly excludedInstallmentIds = signal<Set<string>>(new Set());
  readonly excludedFixedIds = signal<Set<string>>(new Set());

  readonly includedInstallments = computed(() => {
    const excluded = this.excludedInstallmentIds();
    return this.pendingInstallments.filter((l) => !excluded.has(l.installment.id));
  });

  readonly includedFixedLines = computed(() => {
    const excluded = this.excludedFixedIds();
    return this.pendingFixedLines.filter((l) => !excluded.has(l.fixed.id));
  });

  readonly deferredCount = computed(
    () => this.excludedInstallmentIds().size + this.excludedFixedIds().size,
  );

  readonly includedPendingArs = computed(() => {
    let sum = 0;
    for (const l of this.includedInstallments()) {
      if (l.purchase.currency === 'ARS') sum += l.installment.amountMinorUnits;
    }
    for (const l of this.includedFixedLines()) {
      if (l.fixed.currency === 'ARS') sum += l.effectiveAmountMinorUnits;
    }
    return sum;
  });

  readonly includedPendingUsd = computed(() => {
    let sum = this.existingOtherPendingUsd;
    for (const l of this.includedInstallments()) {
      if (l.purchase.currency === 'USD') sum += l.installment.amountMinorUnits;
    }
    for (const l of this.includedFixedLines()) {
      if (l.fixed.currency === 'USD') sum += l.effectiveAmountMinorUnits;
    }
    return Math.max(0, sum);
  });

  readonly usdOrigins = computed(() => {
    const list = this.store.digitalOrigins();
    const withUsd = list.filter((o) => o.supportsUsd);
    return withUsd.length ? withUsd : list;
  });

  private bankTaxesManuallyEdited = false;
  private usdAmountManuallyEdited = false;

  private computeDefaultTaxMinor(consumptionsArs: number): number {
    if (this.existingPendingTaxArs > 0) return this.existingPendingTaxArs;
    if (consumptionsArs <= 0 || this.statement.arsTaxRatePct <= 0) return 0;
    return Math.round((consumptionsArs * this.statement.arsTaxRatePct) / 100);
  }

  readonly bankTaxesInput = signal<number | null>(
    (() => {
      const initial = this.computeDefaultTaxMinor(this.statement.pendingConsumptionsArs);
      return initial > 0 ? fromMinorUnits(initial) : null;
    })(),
  );
  readonly bankStatementTotalArsInput = signal<number | null>(null);
  readonly minorUntrackedInput = signal<number | null>(null);
  readonly minorUntrackedDescription = signal<string>('Peajes / gastos menores');
  readonly extraCreditInput = signal<number | null>(null);
  readonly extraCreditDescription = signal<string>('Reintegro');

  readonly usdMode = signal<'usd_account' | 'pesified' | 'none'>(
    this.statement.pendingUsd > 0 ? 'usd_account' : 'none',
  );
  readonly usdAmountInput = signal<number | null>(
    this.statement.pendingUsd > 0 ? fromMinorUnits(this.statement.pendingUsd) : null,
  );
  readonly usdRateInput = signal<number | null>(
    this.statement.dollarRateUsed || this.store.effectiveDollarRate().sell || null,
  );
  readonly usdTaxMode = signal<'deducted' | 'pay_and_refund'>('deducted');
  readonly usdRefundableTaxInput = signal<number | null>(null);
  readonly createNextMonthUsdTaxRefund = signal<boolean>(true);

  readonly paymentDate = signal<string>(todayIso());
  readonly arsOriginId = signal<string>(this.pickDefaultArsOrigin());
  readonly usdOriginId = signal<string>(this.pickDefaultUsdOrigin());
  readonly notes = signal<string>('');

  readonly usdAmountMinor = computed(() =>
    toMinorUnits(Math.max(0, Number(this.usdAmountInput() ?? 0))),
  );

  readonly bankTaxesMinor = computed(() =>
    toMinorUnits(Math.max(0, Number(this.bankTaxesInput() ?? 0))),
  );

  readonly usdRefundableTaxMinor = computed(() =>
    this.usdMode() === 'usd_account' && this.usdTaxMode() === 'pay_and_refund'
      ? toMinorUnits(Math.max(0, Number(this.usdRefundableTaxInput() ?? 0)))
      : 0,
  );

  readonly extraCreditMinor = computed(() =>
    toMinorUnits(Math.max(0, Number(this.extraCreditInput() ?? 0))),
  );

  readonly minorUntrackedMinor = computed(() =>
    toMinorUnits(Number(this.minorUntrackedInput() ?? 0)),
  );

  readonly pesifiedUsdArs = computed(() =>
    this.includedPendingUsd() > 0 && this.usdMode() === 'pesified'
      ? pesifyUsdMinorUnits(this.usdAmountMinor(), Number(this.usdRateInput() ?? 0))
      : 0,
  );

  readonly netArsBeforeClamp = computed(() => {
    return (
      this.includedPendingArs() +
      this.existingOtherPendingArs +
      this.bankTaxesMinor() +
      this.usdRefundableTaxMinor() -
      this.extraCreditMinor() +
      this.minorUntrackedMinor() +
      this.pesifiedUsdArs()
    );
  });

  readonly totalArsOut = computed(() => Math.max(0, this.netArsBeforeClamp()));
  readonly leftoverCreditArs = computed(() =>
    this.netArsBeforeClamp() < 0 ? this.netArsBeforeClamp() : 0,
  );

  readonly canSubmit = computed(() => {
    if (!this.paymentDate()) return false;
    if (this.totalArsOut() > 0 && !this.arsOriginId()) return false;
    if (
      this.includedPendingUsd() > 0 &&
      this.usdMode() === 'usd_account' &&
      this.usdAmountMinor() > 0 &&
      !this.usdOriginId()
    ) {
      return false;
    }
    return true;
  });

  parseNullable(val: unknown): number | null {
    return toNullableNumber(val);
  }

  toggleInstallmentIncluded(id: string): void {
    const next = new Set(this.excludedInstallmentIds());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.excludedInstallmentIds.set(next);
    this.syncDerivedDefaultsAfterInclusionChange();
  }

  toggleFixedIncluded(fixedId: string): void {
    const next = new Set(this.excludedFixedIds());
    if (next.has(fixedId)) next.delete(fixedId);
    else next.add(fixedId);
    this.excludedFixedIds.set(next);
    this.syncDerivedDefaultsAfterInclusionChange();
  }

  private syncDerivedDefaultsAfterInclusionChange(): void {
    if (!this.bankTaxesManuallyEdited) {
      const nextTax = this.computeDefaultTaxMinor(this.includedPendingArs());
      this.bankTaxesInput.set(nextTax > 0 ? fromMinorUnits(nextTax) : null);
    }
    if (!this.usdAmountManuallyEdited) {
      const nextUsd = this.includedPendingUsd();
      this.usdAmountInput.set(nextUsd > 0 ? fromMinorUnits(nextUsd) : null);
      if (nextUsd === 0) this.usdMode.set('none');
      else if (this.usdMode() === 'none') this.usdMode.set('usd_account');
    }
    if (this.bankStatementTotalArsInput() != null) {
      this.recomputeMinorFromBankTotal(this.bankStatementTotalArsInput());
    }
  }

  onBankTaxesManualChange(val: unknown): void {
    this.bankTaxesManuallyEdited = true;
    this.bankTaxesInput.set(toNullableNumber(val));
    if (this.bankStatementTotalArsInput() != null) {
      this.recomputeMinorFromBankTotal(this.bankStatementTotalArsInput());
    }
  }

  onBankTotalArsChange(val: unknown): void {
    const parsed = toNullableNumber(val);
    this.bankStatementTotalArsInput.set(parsed);
    this.recomputeMinorFromBankTotal(parsed);
  }

  private recomputeMinorFromBankTotal(bankTotalArs: number | null): void {
    if (bankTotalArs == null) return;
    const bankMinor = toMinorUnits(Math.max(0, bankTotalArs));
    const expectedWithoutMinor =
      this.includedPendingArs() +
      this.existingOtherPendingArs +
      this.bankTaxesMinor() +
      this.usdRefundableTaxMinor() -
      this.extraCreditMinor() +
      this.pesifiedUsdArs();
    const diff = bankMinor - expectedWithoutMinor;
    this.minorUntrackedInput.set(diff === 0 ? null : fromMinorUnits(diff));
  }

  onMinorUntrackedManualChange(val: unknown): void {
    this.bankStatementTotalArsInput.set(null);
    this.minorUntrackedInput.set(toNullableNumber(val));
  }

  onExtraCreditChange(val: unknown): void {
    this.extraCreditInput.set(toNullableNumber(val));
    if (this.bankStatementTotalArsInput() != null) {
      this.recomputeMinorFromBankTotal(this.bankStatementTotalArsInput());
    }
  }

  onUsdAmountManualChange(val: unknown): void {
    this.usdAmountManuallyEdited = true;
    this.usdAmountInput.set(toNullableNumber(val));
    if (this.bankStatementTotalArsInput() != null) {
      this.recomputeMinorFromBankTotal(this.bankStatementTotalArsInput());
    }
  }

  onUsdRateChange(val: unknown): void {
    this.usdRateInput.set(toNullableNumber(val));
    if (this.bankStatementTotalArsInput() != null) {
      this.recomputeMinorFromBankTotal(this.bankStatementTotalArsInput());
    }
  }

  setUsdMode(mode: 'usd_account' | 'pesified'): void {
    this.usdMode.set(mode);
    if (this.bankStatementTotalArsInput() != null) {
      this.recomputeMinorFromBankTotal(this.bankStatementTotalArsInput());
    }
  }

  setUsdTaxMode(mode: 'deducted' | 'pay_and_refund'): void {
    this.usdTaxMode.set(mode);
    if (mode === 'deducted') {
      this.usdRefundableTaxInput.set(null);
    }
    if (this.bankStatementTotalArsInput() != null) {
      this.recomputeMinorFromBankTotal(this.bankStatementTotalArsInput());
    }
  }

  onUsdRefundableTaxChange(val: unknown): void {
    this.usdRefundableTaxInput.set(toNullableNumber(val));
    if (this.bankStatementTotalArsInput() != null) {
      this.recomputeMinorFromBankTotal(this.bankStatementTotalArsInput());
    }
  }

  formatArs(minor: number): string {
    return formatMoney(minor, 'ARS');
  }

  formatSignedArs(minor: number): string {
    return formatMoney(minor, 'ARS', true);
  }

  formatUsd(minor: number): string {
    return formatMoney(minor, 'USD');
  }

  formatSignedUsd(minor: number): string {
    return formatMoney(minor, 'USD', true);
  }

  async onConfirm(): Promise<void> {
    if (!this.canSubmit()) return;
    await this.store.payCardStatement({
      creditCardId: this.statement.card.id,
      year: this.statement.year,
      month: this.statement.month,
      paymentDate: this.paymentDate(),
      arsOriginId: this.arsOriginId(),
      usdOriginId: this.usdMode() === 'usd_account' ? this.usdOriginId() : null,
      arsAmountMinorUnits: this.includedPendingArs(),
      bankTaxesArsMinorUnits: this.bankTaxesMinor(),
      usdRefundableTaxArsMinorUnits: this.usdRefundableTaxMinor(),
      createNextMonthUsdTaxRefund: this.createNextMonthUsdTaxRefund(),
      extraCreditArsMinorUnits: this.extraCreditMinor(),
      extraCreditDescription: this.extraCreditDescription(),
      minorUntrackedArsMinorUnits: this.minorUntrackedMinor(),
      minorUntrackedDescription: this.minorUntrackedDescription(),
      excludedInstallmentIds: [...this.excludedInstallmentIds()],
      excludedFixedExpenseIds: [...this.excludedFixedIds()],
      usdPaymentMode: this.includedPendingUsd() > 0 ? this.usdMode() : 'none',
      usdAmountMinorUnits: this.usdAmountMinor(),
      usdPesifiedRate: Number(this.usdRateInput() ?? 0),
      notes: this.notes(),
    });
    this.snack.open(`Resumen de ${this.statement.card.name} pagado`, 'OK', { duration: 2800 });
    this.sheetRef.dismiss(true);
  }

  close(): void {
    this.sheetRef.dismiss();
  }

  private pickDefaultArsOrigin(): string {
    const nameLower = this.statement.card.name.toLowerCase();
    const digital = this.store.digitalOrigins();
    const match = digital.find((o) => nameLower.includes(o.name.toLowerCase()));
    return match?.id ?? digital[0]?.id ?? this.store.activeOrigins()[0]?.id ?? '';
  }

  private pickDefaultUsdOrigin(): string {
    const list = this.usdOrigins();
    const nameLower = this.statement.card.name.toLowerCase();
    const match = list.find((o) => nameLower.includes(o.name.toLowerCase()));
    return match?.id ?? list[0]?.id ?? '';
  }
}
