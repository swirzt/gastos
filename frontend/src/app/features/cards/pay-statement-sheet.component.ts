import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  formatMoney,
  formatMonthLabel,
  fromMinorUnits,
  todayIso,
  toMinorUnits,
  toNullableNumber,
} from '../../core/models/finance.models';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import {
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
            {{ monthLabel }} · {{ pendingInstallmentsCount }} cuotas + {{ pendingFixedCount }} fijos pendientes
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

      <form (ngSubmit)="onConfirm()" class="space-y-4">
        <!-- Resumen calculado -->
        <div
          class="rounded-2xl p-3.5 space-y-2"
          style="background: var(--m3-digital-bg); color: var(--m3-digital-fg)"
        >
          <div class="flex items-center justify-between text-xs">
            <span>Pendiente en ARS (cuotas + fijos TC)</span>
            <strong class="tabular-nums">{{ formatArs(statement.pendingArs) }}</strong>
          </div>
          @if (statement.pendingUsd > 0) {
            <div class="flex items-center justify-between text-xs">
              <span>Pendiente en USD</span>
              <strong class="tabular-nums">{{ formatUsd(statement.pendingUsd) }}</strong>
            </div>
          }
        </div>

        <!-- Monto ARS editable + Impuestos/Sellos -->
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label class="mb-1 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
              Consumos ARS a pagar ($)
            </label>
            <input
              type="number"
              inputmode="decimal"
              step="0.01"
              min="0"
              name="arsAmount"
              [ngModel]="arsAmountInput()"
              (ngModelChange)="arsAmountInput.set(parseNullable($event))"
              placeholder="0,00"
              class="w-full rounded-2xl px-3.5 py-2.5 text-sm font-bold tabular-nums outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            />
          </div>
          <div>
            <label class="mb-1 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
              Impuestos / Sellos bancarios ($)
            </label>
            <input
              type="number"
              inputmode="decimal"
              step="0.01"
              min="0"
              name="bankTaxes"
              [ngModel]="bankTaxesInput()"
              (ngModelChange)="bankTaxesInput.set(parseNullable($event))"
              placeholder="0,00"
              class="w-full rounded-2xl px-3.5 py-2.5 text-sm font-bold tabular-nums outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            />
          </div>
        </div>

        <!-- Pago USD (si existen consumos en USD) -->
        @if (statement.pendingUsd > 0) {
          <div class="rounded-2xl p-3.5 space-y-3" style="background: var(--m3-usd-bg); color: var(--m3-usd-fg)">
            <div class="text-xs font-bold">¿Cómo pagás los {{ formatUsd(usdAmountMinor()) }}?</div>
            <div class="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                (click)="usdMode.set('usd_account')"
                class="rounded-xl px-3 py-2 text-xs font-bold border-0 cursor-pointer transition"
                [style.background]="usdMode() === 'usd_account' ? 'var(--m3-surface)' : 'rgba(255,255,255,0.4)'"
                [style.color]="'var(--m3-usd-fg)'"
              >
                Desde cuenta USD
              </button>
              <button
                type="button"
                (click)="usdMode.set('pesified')"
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
                  (ngModelChange)="usdAmountInput.set(parseNullable($event))"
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
                    (ngModelChange)="usdRateInput.set(parseNullable($event))"
                    placeholder="0,00"
                    class="w-full rounded-xl px-3 py-2 text-xs font-bold tabular-nums outline-none border-0"
                    style="background: var(--m3-surface); color: var(--m3-on-surface)"
                  />
                </div>
              }
            </div>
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
          class="rounded-2xl p-3.5 space-y-1"
          style="background: var(--m3-surface-low); border: 1px solid var(--m3-outline)"
        >
          <div class="text-[11px] font-semibold uppercase tracking-wide" style="color: var(--m3-on-surface-var)">
            Movimientos que se van a crear
          </div>
          @if (totalArsOut() > 0) {
            <div class="flex items-center justify-between text-sm font-bold">
              <span>Salida en ARS</span>
              <span class="tabular-nums" style="color: var(--m3-negative-fg)">
                -{{ formatArs(totalArsOut()) }}
              </span>
            </div>
          }
          @if (usdMode() === 'usd_account' && usdAmountMinor() > 0) {
            <div class="flex items-center justify-between text-sm font-bold">
              <span>Salida en USD</span>
              <span class="tabular-nums" style="color: var(--m3-negative-fg)">
                -{{ formatUsd(usdAmountMinor()) }}
              </span>
            </div>
          }
          <div class="pt-1 text-[11px]" style="color: var(--m3-on-surface-var)">
            Se marcarán como pagadas todas las cuotas y los gastos fijos vinculados a esta tarjeta en {{ monthLabel }}.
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
  readonly pendingInstallmentsCount = this.statement.installments.filter(
    (l) => l.installment.status === 'pending',
  ).length;
  readonly pendingFixedCount = this.statement.fixedItems.filter(
    (l) => l.status === 'pending',
  ).length;

  readonly usdOrigins = computed(() => {
    const list = this.store.digitalOrigins();
    const withUsd = list.filter((o) => o.supportsUsd);
    return withUsd.length ? withUsd : list;
  });

  readonly arsAmountInput = signal<number | null>(
    this.statement.pendingArs > 0 ? fromMinorUnits(this.statement.pendingArs) : null,
  );
  readonly bankTaxesInput = signal<number | null>(null);
  readonly usdMode = signal<'usd_account' | 'pesified' | 'none'>(
    this.statement.pendingUsd > 0 ? 'usd_account' : 'none',
  );
  readonly usdAmountInput = signal<number | null>(
    this.statement.pendingUsd > 0 ? fromMinorUnits(this.statement.pendingUsd) : null,
  );
  readonly usdRateInput = signal<number | null>(
    this.statement.dollarRateUsed || this.store.effectiveDollarRate().sell || null,
  );

  parseNullable(val: unknown): number | null {
    return toNullableNumber(val);
  }
  readonly paymentDate = signal<string>(todayIso());
  readonly arsOriginId = signal<string>(this.pickDefaultArsOrigin());
  readonly usdOriginId = signal<string>(this.pickDefaultUsdOrigin());
  readonly notes = signal<string>('');

  readonly usdAmountMinor = computed(() =>
    toMinorUnits(Math.max(0, Number(this.usdAmountInput() ?? 0))),
  );

  readonly totalArsOut = computed(() => {
    const baseArs = toMinorUnits(Math.max(0, Number(this.arsAmountInput() ?? 0)));
    const taxes = toMinorUnits(Math.max(0, Number(this.bankTaxesInput() ?? 0)));
    const pesified =
      this.usdMode() === 'pesified'
        ? pesifyUsdMinorUnits(this.usdAmountMinor(), Number(this.usdRateInput() ?? 0))
        : 0;
    return baseArs + taxes + pesified;
  });

  readonly canSubmit = computed(() => {
    if (!this.paymentDate()) return false;
    if (this.totalArsOut() > 0 && !this.arsOriginId()) return false;
    if (this.usdMode() === 'usd_account' && this.usdAmountMinor() > 0 && !this.usdOriginId()) {
      return false;
    }
    return true;
  });

  formatArs(minor: number): string {
    return formatMoney(minor, 'ARS');
  }

  formatUsd(minor: number): string {
    return formatMoney(minor, 'USD');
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
      arsAmountMinorUnits: toMinorUnits(Math.max(0, Number(this.arsAmountInput() ?? 0))),
      bankTaxesArsMinorUnits: toMinorUnits(Math.max(0, Number(this.bankTaxesInput() ?? 0))),
      usdPaymentMode: this.statement.pendingUsd > 0 ? this.usdMode() : 'none',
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
