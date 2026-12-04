import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  type CardStatementAdjustment,
  type CardStatementAdjustmentKind,
  type CreditCard,
  type CurrencyCode,
  formatMonthLabel,
  formatShortMonthYear,
  fromMinorUnits,
  toMinorUnits,
  toNullableNumber,
} from '../../core/models/finance.models';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import { addMonths } from '../../core/utils/phase2-calculations';
import { AppIconComponent } from '../../shared/components/app-icon.component';
import { DecimalInputDirective } from '../../shared/directives/decimal-input.directive';

export interface CardAdjustmentSheetData {
  card: CreditCard;
  year: number;
  month: number;
  adjustment?: CardStatementAdjustment;
  defaultKind?: CardStatementAdjustmentKind;
  defaultAmountMinorUnits?: number;
  defaultDescription?: string;
}

@Component({
  selector: 'app-card-adjustment-sheet',
  standalone: true,
  imports: [FormsModule, AppIconComponent, DecimalInputDirective],
  template: `
    <div class="px-5 pb-6 pt-3 select-none">
      <div class="mx-auto mb-3 h-1 w-10 rounded-full" style="background: var(--m3-outline)"></div>

      <!-- Header -->
      <div class="mb-4 flex items-center justify-between">
        <div>
          <h2 class="text-base font-bold" style="color: var(--m3-on-surface)">
            {{ isEdit ? 'Editar ajuste de resumen' : 'Nuevo ajuste de resumen' }}
          </h2>
          <p class="text-xs" style="color: var(--m3-on-surface-var)">
            {{ data.card.name }} · {{ monthLabel }}
          </p>
        </div>
        <div class="flex items-center gap-1">
          @if (isEdit) {
            <button
              type="button"
              (click)="onDelete()"
              class="flex h-9 w-9 items-center justify-center rounded-full border-0 cursor-pointer"
              style="background: var(--m3-negative-bg); color: var(--m3-negative-fg)"
              title="Eliminar ajuste"
            >
              <app-icon name="trash" [size]="17" />
            </button>
          }
          <button
            type="button"
            (click)="close()"
            class="flex h-9 w-9 items-center justify-center rounded-full border-0 cursor-pointer"
            style="background: var(--m3-surface-low); color: var(--m3-on-surface-var)"
            title="Cerrar"
          >
            <app-icon name="x" [size]="18" />
          </button>
        </div>
      </div>

      <form (ngSubmit)="onSubmit()" class="space-y-4">
        <!-- Tipo de ajuste -->
        <div>
          <label class="mb-1.5 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
            Tipo de variación
          </label>
          <div class="grid grid-cols-2 gap-1.5">
            @for (opt of kindOptions; track opt.value) {
              <button
                type="button"
                (click)="selectKind(opt.value)"
                class="rounded-2xl p-2.5 text-left transition cursor-pointer"
                [style.background]="kind() === opt.value ? opt.activeBg : 'var(--m3-surface-low)'"
                [style.color]="kind() === opt.value ? opt.activeFg : 'var(--m3-on-surface)'"
                [style.border]="kind() === opt.value ? '1.5px solid ' + opt.activeFg : '1px solid var(--m3-outline)'"
              >
                <div class="text-xs font-bold">{{ opt.label }}</div>
                <div class="text-[10px] opacity-80">{{ opt.hint }}</div>
              </button>
            }
          </div>
        </div>

        <!-- Monto + Moneda -->
        <div class="rounded-2xl p-3.5" style="background: var(--m3-surface-low)">
          <div class="mb-2 flex items-center justify-between gap-2">
            <span class="text-[11px] font-bold uppercase tracking-wide" [style.color]="signColor()">
              {{ signBadge() }}
            </span>
            <div class="flex gap-1">
              @if (kind() === 'minor_untracked') {
                <button
                  type="button"
                  (click)="minorSign.set(minorSign() === 1 ? -1 : 1)"
                  class="rounded-full px-2.5 py-1 text-[11px] font-bold border-0 cursor-pointer"
                  style="background: var(--m3-surface); color: var(--m3-on-surface)"
                >
                  {{ minorSign() === 1 ? '+ Suma' : '- Resta' }}
                </button>
              }
              <button
                type="button"
                (click)="currency.set('ARS')"
                class="rounded-full px-3 py-1 text-xs font-bold border-0 cursor-pointer"
                [style.background]="currency() === 'ARS' ? 'var(--m3-primary-container)' : 'var(--m3-surface)'"
                [style.color]="currency() === 'ARS' ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-var)'"
              >
                ARS
              </button>
              <button
                type="button"
                (click)="currency.set('USD')"
                class="rounded-full px-3 py-1 text-xs font-bold border-0 cursor-pointer"
                [style.background]="currency() === 'USD' ? 'var(--m3-usd-bg)' : 'var(--m3-surface)'"
                [style.color]="currency() === 'USD' ? 'var(--m3-usd-fg)' : 'var(--m3-on-surface-var)'"
              >
                USD
              </button>
            </div>
          </div>

          <div class="flex items-baseline gap-2">
            <span class="text-xl font-bold" [style.color]="signColor()">
              {{ effectiveSign() < 0 ? '-' : '+' }}{{ currency() === 'USD' ? 'US$' : '$' }}
            </span>
            <input
              type="text"
              appDecimalInput
              required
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

        <!-- Auto-reintegro mes siguiente para percepción USD -->
        @if (kind() === 'usd_tax_refundable') {
          <label
            class="flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 cursor-pointer"
            style="background: var(--m3-lavender-bg); color: var(--m3-lavender-fg)"
          >
            <div>
              <div class="text-xs font-bold">
                Crear reintegro esperado en {{ nextMonthShortLabel }}
              </div>
              <div class="text-[11px] opacity-85">
                Descuenta automáticamente este monto del próximo resumen para que no te olvides de controlarlo.
              </div>
            </div>
            <input
              type="checkbox"
              name="createRefund"
              [ngModel]="createNextMonthRefund()"
              (ngModelChange)="createNextMonthRefund.set($event)"
              class="h-4 w-4 accent-[#4357A6]"
            />
          </label>
        }

        <!-- Descripción + chips rápidos -->
        <div>
          <label class="mb-1 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
            Descripción
          </label>
          <input
            type="text"
            name="description"
            required
            [ngModel]="description()"
            (ngModelChange)="description.set($event)"
            [placeholder]="descriptionPlaceholder()"
            class="w-full rounded-2xl px-3.5 py-2.5 text-sm font-medium outline-none"
            style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
          />
          <div class="mt-2 flex flex-wrap gap-1.5">
            @for (chip of quickDescriptions(); track chip) {
              <button
                type="button"
                (click)="description.set(chip)"
                class="rounded-full px-2.5 py-1 text-[11px] font-semibold border-0 cursor-pointer"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface-var)"
              >
                {{ chip }}
              </button>
            }
          </div>
        </div>

        <!-- Nota opcional -->
        <input
          type="text"
          name="notes"
          [ngModel]="notes()"
          (ngModelChange)="notes.set($event)"
          placeholder="Nota opcional..."
          class="w-full rounded-2xl px-3.5 py-2 text-xs outline-none"
          style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
        />

        <button
          type="submit"
          [disabled]="!canSubmit()"
          class="w-full rounded-full py-3.5 text-sm font-bold border-0 cursor-pointer disabled:opacity-40"
          style="background: var(--m3-primary); color: var(--m3-primary-fg)"
        >
          {{ isEdit ? 'Guardar cambios' : 'Agregar ajuste al resumen' }}
        </button>
      </form>
    </div>
  `,
})
export class CardAdjustmentSheetComponent {
  readonly store = inject(FinanceStoreService);
  private readonly sheetRef = inject(MatBottomSheetRef<CardAdjustmentSheetComponent>);
  private readonly snack = inject(MatSnackBar);
  readonly data = inject<CardAdjustmentSheetData>(MAT_BOTTOM_SHEET_DATA);

  readonly isEdit = Boolean(this.data.adjustment);
  readonly monthLabel = formatMonthLabel(this.data.year, this.data.month);
  readonly nextMonthShortLabel = (() => {
    const next = addMonths(this.data.year, this.data.month, 1);
    return formatShortMonthYear(next.year, next.month);
  })();

  readonly kindOptions: {
    value: CardStatementAdjustmentKind;
    label: string;
    hint: string;
    activeBg: string;
    activeFg: string;
  }[] = [
    {
      value: 'credit',
      label: 'Reintegro / Crédito',
      hint: 'Resta del resumen (-)',
      activeBg: 'var(--m3-positive-bg)',
      activeFg: 'var(--m3-positive-fg)',
    },
    {
      value: 'tax',
      label: 'Impuesto / Sellos',
      hint: '1% sellos, IVA, etc. (+)',
      activeBg: 'var(--m3-amber-bg)',
      activeFg: 'var(--m3-amber-fg)',
    },
    {
      value: 'usd_tax_refundable',
      label: 'Imp. USD a recuperar',
      hint: 'Se paga hoy, vuelve al cierre',
      activeBg: 'var(--m3-lavender-bg)',
      activeFg: 'var(--m3-lavender-fg)',
    },
    {
      value: 'minor_untracked',
      label: 'Gastos menores',
      hint: 'Peajes / montos chicos',
      activeBg: 'var(--m3-primary-container)',
      activeFg: 'var(--m3-on-primary-container)',
    },
  ];

  readonly kind = signal<CardStatementAdjustmentKind>(
    this.data.adjustment?.kind ?? this.data.defaultKind ?? 'credit',
  );
  readonly currency = signal<CurrencyCode>(this.data.adjustment?.currency ?? 'ARS');
  readonly minorSign = signal<1 | -1>(
    this.data.adjustment && this.data.adjustment.amountMinorUnits < 0 ? -1 : 1,
  );
  readonly amountInput = signal<number | null>(
    this.data.adjustment
      ? fromMinorUnits(Math.abs(this.data.adjustment.amountMinorUnits))
      : this.data.defaultAmountMinorUnits != null && this.data.defaultAmountMinorUnits !== 0
        ? fromMinorUnits(Math.abs(this.data.defaultAmountMinorUnits))
        : null,
  );
  readonly description = signal<string>(
    this.data.adjustment?.description ?? this.data.defaultDescription ?? '',
  );
  readonly notes = signal<string>(this.data.adjustment?.notes ?? '');
  readonly createNextMonthRefund = signal<boolean>(true);

  readonly effectiveSign = computed<1 | -1>(() => {
    const k = this.kind();
    if (k === 'credit') return -1;
    if (k === 'minor_untracked') return this.minorSign();
    return 1;
  });

  readonly signBadge = computed(() =>
    this.effectiveSign() < 0 ? 'Crédito / resta del resumen' : 'Cargo / suma al resumen',
  );

  readonly signColor = computed(() =>
    this.effectiveSign() < 0 ? 'var(--m3-positive-fg)' : 'var(--m3-amber-fg)',
  );

  readonly descriptionPlaceholder = computed(() => {
    switch (this.kind()) {
      case 'credit':
        return 'Ej: Reintegro impuesto USD mes anterior, Promo banco...';
      case 'tax':
        return 'Ej: Impuesto sellos 1%, Mantenimiento...';
      case 'usd_tax_refundable':
        return 'Ej: Percepción RG consumos USD';
      case 'minor_untracked':
        return 'Ej: Peajes / gastos menores sin detallar';
    }
  });

  readonly quickDescriptions = computed(() => {
    switch (this.kind()) {
      case 'credit':
        return ['Reintegro impuesto USD', 'Reintegro promo banco', 'Saldo a favor'];
      case 'tax':
        return ['Impuesto sellos 1%', 'Impuestos / Sellos', 'IVA / Comisiones'];
      case 'usd_tax_refundable':
        return ['Percepción impuesto USD', 'Impuesto USD a recuperar'];
      case 'minor_untracked':
        return ['Peajes', 'Gastos menores / Peajes', 'Diferencia centavos'];
    }
  });

  readonly canSubmit = computed(() => {
    const val = Number(this.amountInput() ?? 0);
    return Number.isFinite(val) && val > 0 && Boolean(this.description().trim());
  });

  parseNullable(val: unknown): number | null {
    return toNullableNumber(val);
  }

  selectKind(next: CardStatementAdjustmentKind): void {
    this.kind.set(next);
    if (next === 'minor_untracked') {
      this.minorSign.set(1);
    }
  }

  async onSubmit(): Promise<void> {
    if (!this.canSubmit()) return;
    const absMinor = toMinorUnits(Math.abs(Number(this.amountInput() ?? 0)));
    const signedMinor = this.effectiveSign() < 0 ? -absMinor : absMinor;

    await this.store.saveCardStatementAdjustment({
      id: this.data.adjustment?.id,
      creditCardId: this.data.card.id,
      statementYear: this.data.year,
      statementMonth: this.data.month,
      kind: this.kind(),
      description: this.description(),
      currency: this.currency(),
      amountMinorUnits: signedMinor,
      notes: this.notes(),
      createNextMonthRefund:
        this.kind() === 'usd_tax_refundable' && this.createNextMonthRefund(),
    });

    this.snack.open(
      this.isEdit ? 'Ajuste actualizado' : 'Ajuste agregado al resumen',
      'OK',
      { duration: 2200 },
    );
    this.sheetRef.dismiss(true);
  }

  async onDelete(): Promise<void> {
    const id = this.data.adjustment?.id;
    if (!id) return;
    await this.store.deleteCardStatementAdjustment(id);
    this.snack.open('Ajuste eliminado', 'OK', { duration: 2000 });
    this.sheetRef.dismiss(true);
  }

  close(): void {
    this.sheetRef.dismiss();
  }
}
