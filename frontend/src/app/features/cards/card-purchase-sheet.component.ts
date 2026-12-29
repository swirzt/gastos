import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  type CardPurchase,
  type CurrencyCode,
  formatMoney,
  formatShortMonthYear,
  fromMinorUnits,
  todayIso,
  toMinorUnits,
  toNullableNumber,
} from '../../core/models/finance.models';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import {
  addMonths,
  buildInstallmentAmounts,
  suggestFirstStatementMonth,
} from '../../core/utils/phase2-calculations';
import { AppIconComponent } from '../../shared/components/app-icon.component';
import { DecimalInputDirective } from '../../shared/directives/decimal-input.directive';

export interface CardPurchaseSheetData {
  purchase?: CardPurchase;
  defaultCardId?: string;
  defaultYear?: number;
  defaultMonth?: number;
}

@Component({
  selector: 'app-card-purchase-sheet',
  standalone: true,
  imports: [FormsModule, AppIconComponent, DecimalInputDirective],
  template: `
    <div class="px-5 pb-6 pt-3 select-none">
      <div class="mx-auto mb-3 h-1 w-10 rounded-full" style="background: var(--m3-outline)"></div>

      <!-- Header -->
      <div class="mb-4 flex items-center justify-between">
        <h2 class="text-base font-bold" style="color: var(--m3-on-surface)">
          {{ isEdit ? 'Editar compra en tarjeta' : 'Nueva compra en tarjeta' }}
        </h2>
        <div class="flex items-center gap-1">
          @if (isEdit) {
            <button
              type="button"
              (click)="onDelete()"
              class="flex h-9 w-9 items-center justify-center rounded-full border-0 cursor-pointer"
              style="background: var(--m3-negative-bg); color: var(--m3-negative-fg)"
              title="Eliminar compra"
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
        <!-- Tarjeta -->
        <div>
          <label class="mb-1.5 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
            Tarjeta de crédito
          </label>
          <div class="flex flex-wrap gap-1.5">
            @for (card of store.activeCreditCards(); track card.id) {
              <button
                type="button"
                (click)="selectCard(card.id)"
                class="inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold transition cursor-pointer"
                [style.background]="creditCardId() === card.id ? 'var(--m3-primary-container)' : 'var(--m3-surface-low)'"
                [style.color]="creditCardId() === card.id ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-var)'"
                [style.border]="creditCardId() === card.id ? '1.5px solid var(--m3-primary)' : '1px solid transparent'"
              >
                <span class="h-2.5 w-2.5 rounded-full" [style.background]="card.color"></span>
                {{ card.name }}
              </button>
            }
          </div>
        </div>

        <!-- Monto + Moneda + Modo total/cuota -->
        <div class="rounded-2xl p-3.5" style="background: var(--m3-surface-low)">
          <div class="mb-2 flex items-center justify-between gap-2 flex-wrap">
            <div class="flex gap-1">
              <button
                type="button"
                (click)="inputMode.set('total')"
                class="rounded-full px-2.5 py-1 text-[11px] font-bold border-0 cursor-pointer"
                [style.background]="inputMode() === 'total' ? 'var(--m3-surface)' : 'transparent'"
                [style.color]="inputMode() === 'total' ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-var)'"
              >
                Monto total
              </button>
              <button
                type="button"
                (click)="inputMode.set('per_installment')"
                class="rounded-full px-2.5 py-1 text-[11px] font-bold border-0 cursor-pointer"
                [style.background]="inputMode() === 'per_installment' ? 'var(--m3-surface)' : 'transparent'"
                [style.color]="inputMode() === 'per_installment' ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-var)'"
              >
                Valor por cuota
              </button>
            </div>

            <div class="flex gap-1">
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
            <span class="text-xl font-bold" style="color: var(--m3-on-surface-var)">
              {{ currency() === 'USD' ? 'US$' : '$' }}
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

        <!-- Descripción -->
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
            placeholder="Ej: Celular, Zapatillas, Presto Pri..."
            class="w-full rounded-2xl px-3.5 py-2.5 text-sm font-medium outline-none"
            style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
          />
        </div>

        <!-- Cuotas y Primer Resumen -->
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label class="mb-1.5 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
              Cantidad de cuotas
            </label>
            <div class="flex items-center gap-1.5 flex-wrap">
              @for (preset of installmentPresets; track preset) {
                <button
                  type="button"
                  (click)="installmentsCountInput.set(preset)"
                  class="rounded-full px-3 py-1.5 text-xs font-bold border-0 cursor-pointer"
                  [style.background]="installmentsCount() === preset ? 'var(--m3-primary-container)' : 'var(--m3-surface-low)'"
                  [style.color]="installmentsCount() === preset ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-var)'"
                >
                  {{ preset }}
                </button>
              }
              <input
                type="number"
                min="1"
                max="60"
                name="installmentsCount"
                [ngModel]="installmentsCountInput()"
                (ngModelChange)="setInstallmentsCount($event)"
                placeholder="1"
                class="w-16 rounded-full px-2.5 py-1.5 text-center text-xs font-bold tabular-nums outline-none"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
              />
            </div>
          </div>

          <div>
            <label class="mb-1.5 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
              Primer resumen
            </label>
            <div class="grid grid-cols-2 gap-1.5">
              <select
                name="firstMonth"
                [ngModel]="firstMonth()"
                (ngModelChange)="firstMonth.set(+$event)"
                class="rounded-2xl px-2.5 py-2 text-xs font-semibold outline-none"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
              >
                @for (m of monthOptions; track m.value) {
                  <option [value]="m.value">{{ m.label }}</option>
                }
              </select>
              <input
                type="number"
                min="2020"
                max="2040"
                name="firstYear"
                [ngModel]="firstYearInput()"
                (ngModelChange)="firstYearInput.set(parseNullable($event))"
                [placeholder]="String(suggestedStartYear)"
                class="rounded-2xl px-2.5 py-2 text-xs font-semibold tabular-nums outline-none"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
              />
            </div>
          </div>
        </div>

        <!-- Preview cronograma -->
        @if (computedTotalMinorUnits() > 0) {
          <div
            class="rounded-2xl px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 flex-wrap"
            style="background: var(--m3-lavender-bg); color: var(--m3-lavender-fg)"
          >
            <span class="font-semibold">
              {{ installmentsCount() }} {{ installmentsCount() === 1 ? 'pago' : 'cuotas' }} de
              <strong class="tabular-nums">{{ formatPreview(firstInstallmentAmount()) }}</strong>
              @if (installmentsCount() > 1) {
                <span> · Total {{ formatPreview(computedTotalMinorUnits()) }}</span>
              }
            </span>
            <span class="font-bold">{{ rangeLabel() }}</span>
          </div>
        }

        <!-- Categoría -->
        <div>
          <label class="mb-1.5 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
            Categoría
          </label>
          <div class="flex flex-wrap gap-1.5">
            @for (cat of expenseCategories(); track cat.id) {
              <button
                type="button"
                (click)="categoryId.set(cat.id)"
                class="rounded-full px-3 py-1.5 text-xs font-semibold transition cursor-pointer"
                [style.background]="categoryId() === cat.id ? 'var(--m3-primary-container)' : 'var(--m3-surface-low)'"
                [style.color]="categoryId() === cat.id ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-var)'"
                [style.border]="categoryId() === cat.id ? '1.5px solid var(--m3-primary)' : '1px solid transparent'"
              >
                {{ cat.name }}
              </button>
            }
          </div>
        </div>

        <!-- Reembolsable / A cuenta de tercero -->
        <label
          class="flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 cursor-pointer"
          style="background: var(--m3-surface-low)"
        >
          <div>
            <div class="text-xs font-semibold">Compra a cuenta de tercero / Reembolsable</div>
            <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
              Marca la cuota para identificar que alguien te la devuelve cada mes.
            </div>
          </div>
          <input
            type="checkbox"
            name="isReimbursable"
            [ngModel]="isReimbursable()"
            (ngModelChange)="isReimbursable.set($event)"
            class="h-4 w-4 accent-[#4357A6]"
          />
        </label>

        <!-- Grupo compartido opcional -->
        @if (availableGroups().length > 0) {
          <div>
            <label class="mb-1.5 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
              Asociar a grupo compartido (opcional)
            </label>
            <div class="flex flex-wrap gap-1.5">
              <button
                type="button"
                (click)="groupId.set(null)"
                class="rounded-full px-3 py-1.5 text-xs font-semibold cursor-pointer"
                [style.background]="groupId() === null ? 'var(--m3-surface-high)' : 'var(--m3-surface-low)'"
                [style.color]="groupId() === null ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-var)'"
                [style.border]="groupId() === null ? '1.5px solid var(--m3-outline)' : '1px solid transparent'"
              >
                Ninguno
              </button>
              @for (g of availableGroups(); track g.id) {
                <button
                  type="button"
                  (click)="groupId.set(g.id)"
                  class="rounded-full px-3 py-1.5 text-xs font-semibold cursor-pointer"
                  [style.background]="groupId() === g.id ? 'var(--m3-lavender-bg)' : 'var(--m3-surface-low)'"
                  [style.color]="groupId() === g.id ? 'var(--m3-lavender-fg)' : 'var(--m3-on-surface-var)'"
                  [style.border]="groupId() === g.id ? '1.5px solid var(--m3-lavender-fg)' : '1px solid transparent'"
                >
                  {{ g.name }}
                </button>
              }
            </div>
          </div>
        }

        <!-- Nota opcional -->
        <input
          type="text"
          name="notes"
          [ngModel]="notes()"
          (ngModelChange)="notes.set($event)"
          placeholder="Nota opcional (ej: comercio, persona)..."
          class="w-full rounded-2xl px-3.5 py-2 text-xs outline-none"
          style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
        />

        <!-- Guardar -->
        <button
          type="submit"
          [disabled]="!canSubmit()"
          class="w-full rounded-full py-3.5 text-sm font-bold transition border-0 cursor-pointer disabled:opacity-40"
          style="background: var(--m3-primary); color: var(--m3-primary-fg)"
        >
          {{ isEdit ? 'Guardar cambios' : 'Agregar compra a tarjeta' }}
        </button>
      </form>
    </div>
  `,
})
export class CardPurchaseSheetComponent {
  readonly store = inject(FinanceStoreService);
  private readonly sheetRef = inject(MatBottomSheetRef<CardPurchaseSheetComponent>);
  private readonly snack = inject(MatSnackBar);
  private readonly data = inject<CardPurchaseSheetData | null>(MAT_BOTTOM_SHEET_DATA, {
    optional: true,
  });

  readonly isEdit = Boolean(this.data?.purchase);
  readonly installmentPresets = [1, 3, 6, 9, 12];
  readonly monthOptions = [
    { value: 1, label: 'Enero' },
    { value: 2, label: 'Febrero' },
    { value: 3, label: 'Marzo' },
    { value: 4, label: 'Abril' },
    { value: 5, label: 'Mayo' },
    { value: 6, label: 'Junio' },
    { value: 7, label: 'Julio' },
    { value: 8, label: 'Agosto' },
    { value: 9, label: 'Septiembre' },
    { value: 10, label: 'Octubre' },
    { value: 11, label: 'Noviembre' },
    { value: 12, label: 'Diciembre' },
  ];

  private readonly initialCardId =
    this.data?.purchase?.creditCardId ??
    this.data?.defaultCardId ??
    this.store.activeCreditCards()[0]?.id ??
    '';

  private readonly suggestedStart = (() => {
    if (this.data?.purchase) {
      return {
        year: this.data.purchase.firstStatementYear,
        month: this.data.purchase.firstStatementMonth,
      };
    }
    if (this.data?.defaultYear && this.data?.defaultMonth) {
      return { year: this.data.defaultYear, month: this.data.defaultMonth };
    }
    const card = this.store.creditCardsMap().get(this.initialCardId);
    return suggestFirstStatementMonth(todayIso(), card?.closingDay ?? 28);
  })();

  readonly String = String;
  readonly suggestedStartYear = this.suggestedStart.year;

  readonly creditCardId = signal<string>(this.initialCardId);
  readonly currency = signal<CurrencyCode>(this.data?.purchase?.currency ?? 'ARS');
  readonly inputMode = signal<'total' | 'per_installment'>('total');
  readonly amountInput = signal<number | null>(
    this.data?.purchase && this.data.purchase.totalAmountMinorUnits > 0
      ? fromMinorUnits(this.data.purchase.totalAmountMinorUnits)
      : null,
  );
  readonly description = signal<string>(this.data?.purchase?.description ?? '');
  readonly installmentsCountInput = signal<number | null>(
    this.data?.purchase?.installmentsCount ?? 1,
  );
  readonly installmentsCount = computed(() =>
    Math.max(1, Math.min(60, Math.floor(this.installmentsCountInput() ?? 1))),
  );
  readonly firstYearInput = signal<number | null>(this.suggestedStart.year);
  readonly firstYear = computed(() => this.firstYearInput() ?? this.suggestedStart.year);
  readonly firstMonth = signal<number>(this.suggestedStart.month);
  readonly categoryId = signal<string | null>(
    this.data?.purchase?.categoryId ??
      this.store.activeCategories().find((c) => c.name === 'Compra')?.id ??
      this.store.activeCategories()[0]?.id ??
      null,
  );
  readonly isReimbursable = signal<boolean>(this.data?.purchase?.isReimbursable ?? false);
  readonly groupId = signal<string | null>(this.data?.purchase?.groupId ?? null);
  readonly notes = signal<string>(this.data?.purchase?.notes ?? '');

  readonly availableGroups = computed(() => {
    const open = this.store.openExpenseGroups();
    const currentId = this.groupId();
    if (currentId && !open.some((g) => g.id === currentId)) {
      const found = this.store.expenseGroupsMap().get(currentId);
      if (found && !found.deletedAtUtc) return [found, ...open];
    }
    return open;
  });

  readonly expenseCategories = computed(() =>
    this.store.activeCategories().filter((c) => c.defaultFlow === 'out' || c.defaultFlow === 'both'),
  );

  readonly computedTotalMinorUnits = computed(() => {
    const val = Number(this.amountInput() ?? 0);
    if (!Number.isFinite(val) || val <= 0) return 0;
    const count = Math.max(1, this.installmentsCount());
    return this.inputMode() === 'per_installment'
      ? toMinorUnits(val) * count
      : toMinorUnits(val);
  });

  readonly firstInstallmentAmount = computed(() => {
    const total = this.computedTotalMinorUnits();
    if (total <= 0) return 0;
    return buildInstallmentAmounts(total, this.installmentsCount())[0] ?? 0;
  });

  readonly rangeLabel = computed(() => {
    const start = formatShortMonthYear(this.firstYear(), this.firstMonth());
    const count = Math.max(1, this.installmentsCount());
    if (count === 1) return start;
    const end = addMonths(this.firstYear(), this.firstMonth(), count - 1);
    return `${start} → ${formatShortMonthYear(end.year, end.month)}`;
  });

  readonly canSubmit = computed(() => {
    return (
      Boolean(this.creditCardId()) &&
      Boolean(this.description().trim()) &&
      this.computedTotalMinorUnits() > 0 &&
      this.installmentsCount() >= 1
    );
  });

  selectCard(cardId: string): void {
    this.creditCardId.set(cardId);
    if (!this.isEdit && !this.data?.defaultYear) {
      const card = this.store.creditCardsMap().get(cardId);
      if (card) {
        const suggested = suggestFirstStatementMonth(todayIso(), card.closingDay);
        this.firstYearInput.set(suggested.year);
        this.firstMonth.set(suggested.month);
      }
    }
  }

  parseNullable(val: unknown): number | null {
    return toNullableNumber(val);
  }

  setInstallmentsCount(val: unknown): void {
    const parsed = toNullableNumber(val);
    if (parsed == null) {
      this.installmentsCountInput.set(null);
      return;
    }
    this.installmentsCountInput.set(Math.max(1, Math.min(60, Math.floor(parsed))));
  }

  formatPreview(minor: number): string {
    return formatMoney(minor, this.currency());
  }

  async onSubmit(): Promise<void> {
    if (!this.canSubmit()) return;
    await this.store.saveCardPurchase({
      id: this.data?.purchase?.id,
      creditCardId: this.creditCardId(),
      description: this.description(),
      categoryId: this.categoryId(),
      currency: this.currency(),
      totalAmountMinorUnits: this.computedTotalMinorUnits(),
      installmentsCount: this.installmentsCount(),
      firstStatementYear: this.firstYear(),
      firstStatementMonth: this.firstMonth(),
      isReimbursable: this.isReimbursable(),
      groupId: this.groupId(),
      notes: this.notes(),
    });
    this.snack.open(
      this.isEdit ? 'Compra actualizada' : 'Compra cargada en tarjeta',
      'OK',
      { duration: 2400 },
    );
    this.sheetRef.dismiss(true);
  }

  async onDelete(): Promise<void> {
    const id = this.data?.purchase?.id;
    if (!id) return;
    await this.store.deleteCardPurchase(id);
    this.snack.open('Compra eliminada', 'OK', { duration: 2200 });
    this.sheetRef.dismiss(true);
  }

  close(): void {
    this.sheetRef.dismiss();
  }
}
