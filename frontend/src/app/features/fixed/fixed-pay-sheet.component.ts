import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  type FixedEntry,
  type FixedEntryStatus,
  type FixedExpense,
  formatMonthLabel,
  fromMinorUnits,
  todayIso,
  toMinorUnits,
  toNullableNumber,
} from '../../core/models/finance.models';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import {
  getFixedChargeDatesInStatement,
  getSuggestedFixedAmount,
} from '../../core/utils/phase2-calculations';
import { AppIconComponent } from '../../shared/components/app-icon.component';
import { DecimalInputDirective } from '../../shared/directives/decimal-input.directive';

export interface FixedPaySheetData {
  expense: FixedExpense;
  year: number;
  /** 1..12 para mensuales, 0 para anuales. */
  month: number;
  entry?: FixedEntry | null;
  defaultStatus?: FixedEntryStatus;
}

@Component({
  selector: 'app-fixed-pay-sheet',
  standalone: true,
  imports: [FormsModule, AppIconComponent, DecimalInputDirective],
  template: `
    <div class="px-5 pb-6 pt-3 select-none">
      <div class="mx-auto mb-3 h-1 w-10 rounded-full" style="background: var(--m3-outline)"></div>

      <!-- Header -->
      <div class="mb-4 flex items-center justify-between">
        <div>
          <h2 class="text-base font-bold" style="color: var(--m3-on-surface)">
            {{ expense.name }}
          </h2>
          <p class="text-xs" style="color: var(--m3-on-surface-var)">
            {{ periodLabel }} ·
            {{ expense.paymentMode === 'credit_card' ? 'Débito en ' + cardName() : 'Pago directo' }}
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

      <form (ngSubmit)="onSubmit()" class="space-y-4">
        <!-- Estado -->
        <div
          class="grid gap-1.5 rounded-full p-1"
          [class.grid-cols-3]="expense.paymentMode !== 'credit_card'"
          [class.grid-cols-4]="expense.paymentMode === 'credit_card'"
          style="background: var(--m3-surface-low)"
        >
          <button
            type="button"
            (click)="status.set('paid')"
            class="rounded-full py-2 text-xs font-bold border-0 cursor-pointer transition"
            [style.background]="status() === 'paid' ? 'var(--m3-positive-bg)' : 'transparent'"
            [style.color]="status() === 'paid' ? 'var(--m3-positive-fg)' : 'var(--m3-on-surface-var)'"
          >
            Pagado
          </button>
          <button
            type="button"
            (click)="status.set('pending')"
            class="rounded-full py-2 text-xs font-bold border-0 cursor-pointer transition"
            [style.background]="status() === 'pending' ? 'var(--m3-amber-bg)' : 'transparent'"
            [style.color]="status() === 'pending' ? 'var(--m3-amber-fg)' : 'var(--m3-on-surface-var)'"
          >
            Pendiente
          </button>
          @if (expense.paymentMode === 'credit_card') {
            <button
              type="button"
              (click)="status.set('deferred')"
              class="rounded-full py-2 text-xs font-bold border-0 cursor-pointer transition"
              [style.background]="status() === 'deferred' ? 'var(--m3-lavender-bg)' : 'transparent'"
              [style.color]="status() === 'deferred' ? 'var(--m3-lavender-fg)' : 'var(--m3-on-surface-var)'"
            >
              Próx. mes
            </button>
          }
          <button
            type="button"
            (click)="status.set('na')"
            class="rounded-full py-2 text-xs font-bold border-0 cursor-pointer transition"
            [style.background]="status() === 'na' ? 'var(--m3-surface)' : 'transparent'"
            [style.color]="status() === 'na' ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-var)'"
          >
            N/A
          </button>
        </div>

        <!-- Monto -->
        @if (status() !== 'na' && status() !== 'deferred') {
          <div class="rounded-2xl p-3.5" style="background: var(--m3-surface-low)">
            <label class="mb-1 block text-[11px] font-semibold uppercase tracking-wide" style="color: var(--m3-on-surface-var)">
              Monto del período ({{ expense.currency }})
            </label>
            <div class="flex items-baseline gap-2">
              <span class="text-xl font-bold" style="color: var(--m3-on-surface-var)">
                {{ expense.currency === 'USD' ? 'US$' : '$' }}
              </span>
              <input
                type="text"
                appDecimalInput
                name="amount"
                [ngModel]="amountInput()"
                (ngModelChange)="amountInput.set(parseNullable($event))"
                placeholder="0,00"
                class="w-full bg-transparent text-3xl font-bold tabular-nums outline-none border-0"
                style="color: var(--m3-on-surface)"
                autofocus
              />
            </div>
          </div>
        }

        <!-- Info si es débito en tarjeta -->
        @if (expense.paymentMode === 'credit_card') {
          <div
            class="rounded-2xl px-3.5 py-2.5 text-xs space-y-1"
            style="background: var(--m3-terracotta-bg); color: var(--m3-terracotta-fg)"
          >
            <div>
              Este gasto se debita en <strong>{{ cardName() }}</strong>. Si lo dejás en <strong>Pendiente</strong>
              con el monto actualizado, se suma automáticamente al resumen del mes y se marca pagado al liquidar la tarjeta.
            </div>
            @if (cardChargeInfo(); as info) {
              @if (info.count === 0) {
                <div class="font-bold">
                  Según el cierre de {{ cardName() }}, el cobro del día {{ expense.dueDay }} no entra en {{ periodLabel }} (pasa al resumen siguiente).
                </div>
              } @else if (info.count >= 2) {
                <div class="font-bold">
                  Atención: en {{ periodLabel }} impactan {{ info.count }} cobros ({{ info.labels.join(' y ') }}) por desplazamiento de cierre.
                </div>
              } @else {
                <div class="opacity-85">
                  Cobro día {{ expense.dueDay }} · Impacta en este resumen el {{ info.labels[0] }}.
                </div>
              }
            }
          </div>
        }

        <!-- Pago directo + creación de movimiento diario -->
        @if (expense.paymentMode === 'direct' && status() === 'paid') {
          @if (alreadyHasLinkedTransaction) {
            <div
              class="rounded-2xl px-3.5 py-2.5 text-xs flex items-center gap-2"
              style="background: var(--m3-positive-bg); color: var(--m3-positive-fg)"
            >
              <app-icon name="check-circle" [size]="16" />
              <span>Ya tiene un movimiento vinculado en el libro diario (no se duplicará).</span>
            </div>
          } @else {
            <div class="rounded-2xl p-3.5 space-y-3" style="background: var(--m3-surface-low)">
              <label class="flex items-center justify-between gap-2 cursor-pointer">
                <div>
                  <div class="text-xs font-bold">Crear movimiento en el libro diario</div>
                  <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
                    @if (isPastPeriod) {
                      Mes anterior: desactivado por defecto para marcarlo pagado sin duplicar gastos ya registrados.
                    } @else {
                      Descuenta el pago automáticamente de tu saldo sin doble carga.
                    }
                  </div>
                </div>
                <input
                  type="checkbox"
                  name="createTx"
                  [ngModel]="createTransaction()"
                  (ngModelChange)="createTransaction.set($event)"
                  class="h-4 w-4 accent-[#4357A6]"
                />
              </label>

              @if (createTransaction()) {
                <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-3 pt-1">
                  <div>
                    <label class="mb-1 block text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">
                      Fecha
                    </label>
                    <input
                      type="date"
                      name="txDate"
                      [ngModel]="transactionDate()"
                      (ngModelChange)="transactionDate.set($event)"
                      class="w-full rounded-xl px-2.5 py-2 text-xs font-semibold outline-none"
                      style="background: var(--m3-surface); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
                    />
                  </div>
                  <div>
                    <label class="mb-1 block text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">
                      Categoría
                    </label>
                    <select
                      name="txCat"
                      [ngModel]="categoryId()"
                      (ngModelChange)="categoryId.set($event)"
                      class="w-full rounded-xl px-2.5 py-2 text-xs font-semibold outline-none"
                      style="background: var(--m3-surface); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
                    >
                      @for (c of store.activeCategories(); track c.id) {
                        <option [value]="c.id">{{ c.name }}</option>
                      }
                    </select>
                  </div>
                  <div>
                    <label class="mb-1 block text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">
                      Origen
                    </label>
                    <select
                      name="txOrigin"
                      [ngModel]="originId()"
                      (ngModelChange)="originId.set($event)"
                      class="w-full rounded-xl px-2.5 py-2 text-xs font-semibold outline-none"
                      style="background: var(--m3-surface); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
                    >
                      @for (o of availableOrigins(); track o.id) {
                        <option [value]="o.id">{{ o.name }}</option>
                      }
                    </select>
                  </div>
                </div>
              }
            </div>
          }
        }

        <button
          type="submit"
          [disabled]="!canSubmit()"
          class="w-full rounded-full py-3.5 text-sm font-bold border-0 cursor-pointer disabled:opacity-40"
          style="background: var(--m3-primary); color: var(--m3-primary-fg)"
        >
          Guardar estado
        </button>
      </form>
    </div>
  `,
})
export class FixedPaySheetComponent {
  readonly store = inject(FinanceStoreService);
  private readonly sheetRef = inject(MatBottomSheetRef<FixedPaySheetComponent>);
  private readonly snack = inject(MatSnackBar);
  private readonly data = inject<FixedPaySheetData>(MAT_BOTTOM_SHEET_DATA);

  readonly expense = this.data.expense;
  readonly year = this.data.year;
  readonly month = this.data.month;
  readonly existingEntry = this.data.entry ?? null;
  readonly alreadyHasLinkedTransaction = Boolean(this.existingEntry?.linkedTransactionId);

  readonly periodLabel =
    this.month === 0 ? `Anual ${this.year}` : formatMonthLabel(this.year, this.month);

  readonly cardName = computed(() =>
    this.expense.creditCardId
      ? (this.store.creditCardsMap().get(this.expense.creditCardId)?.name ?? 'Tarjeta')
      : 'Tarjeta',
  );

  readonly cardChargeInfo = computed(() => {
    if (
      this.expense.paymentMode !== 'credit_card' ||
      !this.expense.creditCardId ||
      this.month === 0 ||
      this.expense.dueDay == null ||
      this.expense.dueDay < 1 ||
      this.expense.dueDay > 31
    ) {
      return null;
    }
    const card = this.store.creditCardsMap().get(this.expense.creditCardId);
    if (!card) return null;
    const hits = getFixedChargeDatesInStatement(card, this.year, this.month, this.expense.dueDay);
    return { count: hits.length, labels: hits.map((h) => h.shortLabel) };
  });

  private readonly initialAmountMinor = (() => {
    if (this.existingEntry?.amountMinorUnits != null) {
      return this.existingEntry.amountMinorUnits;
    }
    const card = this.expense.creditCardId
      ? (this.store.creditCardsMap().get(this.expense.creditCardId) ?? null)
      : null;
    const unit = getSuggestedFixedAmount(
      this.expense,
      this.store.activeFixedEntries(),
      this.year,
      this.month === 0 ? 12 : this.month,
      card,
    );
    if (
      card &&
      this.expense.paymentMode === 'credit_card' &&
      this.month > 0 &&
      this.expense.dueDay != null
    ) {
      const count = getFixedChargeDatesInStatement(
        card,
        this.year,
        this.month,
        this.expense.dueDay,
      ).length;
      return unit * Math.max(count, 1);
    }
    return unit;
  })();

  readonly status = signal<FixedEntryStatus>(
    this.data.defaultStatus ?? this.existingEntry?.status ?? 'paid',
  );
  readonly amountInput = signal<number | null>(
    this.initialAmountMinor > 0 ? fromMinorUnits(this.initialAmountMinor) : null,
  );

  parseNullable(val: unknown): number | null {
    return toNullableNumber(val);
  }
  readonly isPastPeriod = (() => {
    const now = new Date();
    const cy = now.getFullYear();
    const cm = now.getMonth() + 1;
    return this.year < cy || (this.year === cy && this.month > 0 && this.month < cm);
  })();

  readonly createTransaction = signal<boolean>(
    this.expense.paymentMode === 'direct' && !this.alreadyHasLinkedTransaction && !this.isPastPeriod,
  );
  readonly transactionDate = signal<string>(todayIso());
  readonly categoryId = signal<string | null>(
    this.expense.defaultCategoryId ??
      this.store.activeCategories().find((c) => c.name.toLowerCase().includes('impuesto'))?.id ??
      this.store.activeCategories()[0]?.id ??
      null,
  );
  readonly originId = signal<string>(
    this.expense.defaultOriginId ??
      this.store.digitalOrigins()[0]?.id ??
      this.store.activeOrigins()[0]?.id ??
      '',
  );

  readonly availableOrigins = computed(() => {
    const list = this.store.activeOrigins();
    return this.expense.currency === 'USD' ? list.filter((o) => o.kind !== 'cash') : list;
  });

  readonly canSubmit = computed(() => {
    if (this.status() === 'na' || this.status() === 'deferred') return true;
    const amt = Number(this.amountInput() ?? 0);
    if (this.status() === 'paid' && this.expense.paymentMode === 'direct' && this.createTransaction()) {
      return amt > 0 && Boolean(this.originId());
    }
    return amt >= 0;
  });

  async onSubmit(): Promise<void> {
    if (!this.canSubmit()) return;
    const st = this.status();
    const rawAmt = this.amountInput();
    const minor = rawAmt != null && Number(rawAmt) >= 0 ? toMinorUnits(Number(rawAmt)) : null;

    if (st === 'paid' && this.expense.paymentMode === 'direct') {
      const result = await this.store.payDirectFixedExpense({
        fixedExpenseId: this.expense.id,
        year: this.year,
        month: this.month,
        amountMinorUnits: minor ?? 0,
        createTransaction: this.createTransaction(),
        transactionDate: this.transactionDate(),
        categoryId: this.categoryId(),
        originId: this.originId(),
      });
      this.snack.open(
        result.transaction ? 'Fijo pagado y movimiento creado' : 'Fijo marcado como pagado',
        'OK',
        { duration: 2400 },
      );
    } else {
      await this.store.saveFixedEntry({
        fixedExpenseId: this.expense.id,
        year: this.year,
        month: this.month,
        status: st,
        amountMinorUnits:
          st === 'na'
            ? (this.existingEntry?.amountMinorUnits ?? null)
            : st === 'deferred'
              ? null
              : minor,
      });
      this.snack.open(
        st === 'deferred' ? 'Fijo pasado al próximo resumen' : 'Estado del gasto fijo actualizado',
        'OK',
        { duration: 2200 },
      );
    }
    this.sheetRef.dismiss(true);
  }

  close(): void {
    this.sheetRef.dismiss();
  }
}
