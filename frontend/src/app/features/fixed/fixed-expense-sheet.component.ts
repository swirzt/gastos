import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  type CurrencyCode,
  type FixedExpense,
  type FixedFrequency,
  type FixedPaymentMode,
  formatShortMonthYear,
  fromMinorUnits,
  getCardDatesForMonth,
  PASTEL_SWATCHES,
  SHORT_MONTH_NAMES,
  toMinorUnits,
  toNullableNumber,
} from '../../core/models/finance.models';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import {
  addMonths,
  compareYearMonth,
  getFixedChargeDatesInStatement,
  getStatementBillingWindow,
} from '../../core/utils/phase2-calculations';
import { AppIconComponent } from '../../shared/components/app-icon.component';
import { DecimalInputDirective } from '../../shared/directives/decimal-input.directive';

export interface FixedExpenseSheetData {
  expense?: FixedExpense;
  defaultFrequency?: FixedFrequency;
  defaultPaymentMode?: FixedPaymentMode;
  defaultCardId?: string;
}

@Component({
  selector: 'app-fixed-expense-sheet',
  standalone: true,
  imports: [FormsModule, AppIconComponent, DecimalInputDirective],
  template: `
    <div class="px-5 pb-6 pt-3 select-none">
      <div class="mx-auto mb-3 h-1 w-10 rounded-full" style="background: var(--m3-outline)"></div>

      <!-- Header -->
      <div class="mb-4 flex items-center justify-between">
        <h2 class="text-base font-bold" style="color: var(--m3-on-surface)">
          {{ isEdit ? 'Editar gasto fijo' : 'Nuevo gasto fijo' }}
        </h2>
        <div class="flex items-center gap-1">
          @if (isEdit) {
            <button
              type="button"
              (click)="onDelete()"
              class="flex h-9 w-9 items-center justify-center rounded-full border-0 cursor-pointer"
              style="background: var(--m3-negative-bg); color: var(--m3-negative-fg)"
              title="Eliminar gasto fijo"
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
        <!-- Nombre -->
        <div>
          <label class="mb-1 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
            Nombre del gasto fijo
          </label>
          <input
            type="text"
            name="name"
            required
            [ngModel]="name()"
            (ngModelChange)="name.set($event)"
            placeholder="Ej: Alquiler, Expensas, Monotributo, Seguro Auto, Claude..."
            class="w-full rounded-2xl px-3.5 py-2.5 text-sm font-medium outline-none"
            style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            autofocus
          />
        </div>

        <!-- Frecuencia + Moneda -->
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="mb-1.5 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
              Frecuencia
            </label>
            <div class="grid grid-cols-2 gap-1 rounded-full p-1" style="background: var(--m3-surface-low)">
              <button
                type="button"
                (click)="frequency.set('monthly')"
                class="rounded-full py-1.5 text-xs font-bold border-0 cursor-pointer"
                [style.background]="frequency() === 'monthly' ? 'var(--m3-surface)' : 'transparent'"
                [style.color]="frequency() === 'monthly' ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-var)'"
              >
                Mensual
              </button>
              <button
                type="button"
                (click)="setAnnual()"
                class="rounded-full py-1.5 text-xs font-bold border-0 cursor-pointer"
                [style.background]="frequency() === 'annual' ? 'var(--m3-surface)' : 'transparent'"
                [style.color]="frequency() === 'annual' ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-var)'"
              >
                Anual
              </button>
            </div>
          </div>

          <div>
            <label class="mb-1.5 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
              Moneda
            </label>
            <div class="grid grid-cols-2 gap-1 rounded-full p-1" style="background: var(--m3-surface-low)">
              <button
                type="button"
                (click)="currency.set('ARS')"
                class="rounded-full py-1.5 text-xs font-bold border-0 cursor-pointer"
                [style.background]="currency() === 'ARS' ? 'var(--m3-primary-container)' : 'transparent'"
                [style.color]="currency() === 'ARS' ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-var)'"
              >
                ARS
              </button>
              <button
                type="button"
                (click)="currency.set('USD')"
                class="rounded-full py-1.5 text-xs font-bold border-0 cursor-pointer"
                [style.background]="currency() === 'USD' ? 'var(--m3-usd-bg)' : 'transparent'"
                [style.color]="currency() === 'USD' ? 'var(--m3-usd-fg)' : 'var(--m3-on-surface-var)'"
              >
                USD
              </button>
            </div>
          </div>
        </div>

        <!-- Modalidad de pago -->
        <div>
          <label class="mb-1.5 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
            Modalidad de pago
          </label>
          <div class="grid grid-cols-2 gap-2">
            <button
              type="button"
              (click)="paymentMode.set('direct')"
              class="rounded-2xl p-3 text-left transition cursor-pointer"
              [style.background]="paymentMode() === 'direct' ? 'var(--m3-primary-container)' : 'var(--m3-surface-low)'"
              [style.color]="paymentMode() === 'direct' ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface)'"
              [style.border]="paymentMode() === 'direct' ? '1.5px solid var(--m3-primary)' : '1px solid var(--m3-outline)'"
            >
              <div class="text-xs font-bold">Pago directo</div>
              <div class="mt-0.5 text-[11px] opacity-80">
                Al marcar pagado ofrece crear el movimiento diario.
              </div>
            </button>
            <button
              type="button"
              [disabled]="frequency() === 'annual'"
              (click)="setCreditCardMode()"
              class="rounded-2xl p-3 text-left transition cursor-pointer disabled:opacity-40"
              [style.background]="paymentMode() === 'credit_card' ? 'var(--m3-terracotta-bg)' : 'var(--m3-surface-low)'"
              [style.color]="paymentMode() === 'credit_card' ? 'var(--m3-terracotta-fg)' : 'var(--m3-on-surface)'"
              [style.border]="paymentMode() === 'credit_card' ? '1.5px solid var(--m3-terracotta-fg)' : '1px solid var(--m3-outline)'"
            >
              <div class="text-xs font-bold">Débito en tarjeta</div>
              <div class="mt-0.5 text-[11px] opacity-80">
                Se suma al resumen de la TC y se liquida junto.
              </div>
            </button>
          </div>
        </div>

        <!-- Grupo -->
        <div>
          <div class="mb-1.5 flex items-center justify-between">
            <label class="text-xs font-semibold" style="color: var(--m3-on-surface-var)">Grupo</label>
            <button
              type="button"
              (click)="addingGroup.set(!addingGroup())"
              class="text-[11px] font-bold bg-transparent border-0 cursor-pointer"
              style="color: var(--m3-primary)"
            >
              {{ addingGroup() ? 'Cancelar' : '+ Nuevo grupo' }}
            </button>
          </div>

          @if (addingGroup()) {
            <div class="mb-2 flex gap-2">
              <input
                type="text"
                name="newGroupName"
                [ngModel]="newGroupName()"
                (ngModelChange)="newGroupName.set($event)"
                placeholder="Ej: Servicios Ros, Auto..."
                class="flex-1 rounded-2xl px-3 py-2 text-xs outline-none"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
              />
              <button
                type="button"
                (click)="createQuickGroup()"
                class="rounded-full px-3.5 py-2 text-xs font-bold border-0 cursor-pointer"
                style="background: var(--m3-primary); color: var(--m3-primary-fg)"
              >
                Crear
              </button>
            </div>
          }

          <div class="flex flex-wrap gap-1.5">
            @for (g of store.activeFixedGroups(); track g.id) {
              <button
                type="button"
                (click)="groupId.set(g.id)"
                class="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold cursor-pointer"
                [style.background]="groupId() === g.id ? 'var(--m3-primary-container)' : 'var(--m3-surface-low)'"
                [style.color]="groupId() === g.id ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-var)'"
                [style.border]="groupId() === g.id ? '1.5px solid var(--m3-primary)' : '1px solid transparent'"
              >
                <span class="h-2 w-2 rounded-full" [style.background]="g.color"></span>
                {{ g.name }}
              </button>
            }
          </div>
        </div>

        <!-- Configuración específica de modalidad -->
        @if (paymentMode() === 'credit_card') {
          <div>
            <label class="mb-1.5 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
              Tarjeta vinculada
            </label>
            <div class="flex flex-wrap gap-1.5">
              @for (card of store.activeCreditCards(); track card.id) {
                <button
                  type="button"
                  (click)="creditCardId.set(card.id)"
                  class="inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold cursor-pointer"
                  [style.background]="creditCardId() === card.id ? 'var(--m3-terracotta-bg)' : 'var(--m3-surface-low)'"
                  [style.color]="creditCardId() === card.id ? 'var(--m3-terracotta-fg)' : 'var(--m3-on-surface-var)'"
                  [style.border]="creditCardId() === card.id ? '1.5px solid var(--m3-terracotta-fg)' : '1px solid transparent'"
                >
                  <span class="h-2.5 w-2.5 rounded-full" [style.background]="card.color"></span>
                  {{ card.name }}
                </button>
              }
            </div>
          </div>
        } @else {
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label class="mb-1 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
                Categoría por defecto
              </label>
              <select
                name="defaultCategory"
                [ngModel]="defaultCategoryId()"
                (ngModelChange)="defaultCategoryId.set($event)"
                class="w-full rounded-2xl px-3 py-2.5 text-xs font-semibold outline-none"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
              >
                @for (c of store.activeCategories(); track c.id) {
                  <option [value]="c.id">{{ c.name }}</option>
                }
              </select>
            </div>
            <div>
              <label class="mb-1 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
                Origen por defecto
              </label>
              <select
                name="defaultOrigin"
                [ngModel]="defaultOriginId()"
                (ngModelChange)="defaultOriginId.set($event)"
                class="w-full rounded-2xl px-3 py-2.5 text-xs font-semibold outline-none"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
              >
                @for (o of store.activeOrigins(); track o.id) {
                  <option [value]="o.id">{{ o.name }}</option>
                }
              </select>
            </div>
          </div>
        }

        <!-- Monto estimado + Día de vencimiento -->
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="mb-1 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
              Monto habitual ({{ currency() }})
            </label>
            <input
              type="text"
              appDecimalInput
              name="defaultAmount"
              [ngModel]="defaultAmountInput()"
              (ngModelChange)="defaultAmountInput.set(parseNullable($event))"
              placeholder="0,00"
              class="w-full rounded-2xl px-3.5 py-2.5 text-sm font-bold tabular-nums outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            />
          </div>
          <div>
            <label class="mb-1 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
              {{ paymentMode() === 'credit_card' ? 'Día de cobro en tarjeta (1-31)' : 'Día de vencimiento (1-31)' }}
            </label>
            <input
              type="number"
              min="1"
              max="31"
              name="dueDay"
              [ngModel]="dueDayInput()"
              (ngModelChange)="dueDayInput.set(parseNullable($event))"
              [placeholder]="paymentMode() === 'credit_card' ? 'Ej: 27' : 'Ej: 10'"
              class="w-full rounded-2xl px-3.5 py-2.5 text-sm font-bold tabular-nums outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            />
          </div>
        </div>

        @if (paymentMode() === 'credit_card' && cardBillingPreview(); as preview) {
          <div
            class="rounded-2xl px-3.5 py-2.5 text-[11px] space-y-1"
            style="background: var(--m3-terracotta-bg); color: var(--m3-terracotta-fg)"
          >
            <div class="font-bold">
              Impacto según cierre de {{ preview.cardName }} (cierre habitual día {{ preview.closingDay }})
            </div>
            <div>{{ preview.summary }}</div>
            <div class="opacity-85">
              Si cambiás el día de cierre de un mes en <strong>Tarjetas</strong>, el sistema recalcula automáticamente si entra 0, 1 o 2 veces.
            </div>
          </div>
        }

        <!-- Vigencia (Desde / Hasta) -->
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <!-- Aplica desde -->
          <div>
            <div class="mb-1 flex items-center justify-between">
              <label class="text-xs font-semibold" style="color: var(--m3-on-surface-var)">
                Aplica desde
              </label>
              @if (hasStart()) {
                <button
                  type="button"
                  (click)="clearStart()"
                  class="text-[11px] font-bold bg-transparent border-0 cursor-pointer"
                  style="color: var(--m3-on-surface-var)"
                >
                  Sin límite
                </button>
              } @else {
                <button
                  type="button"
                  (click)="enableStart()"
                  class="text-[11px] font-bold bg-transparent border-0 cursor-pointer"
                  style="color: var(--m3-primary)"
                >
                  + Definir inicio
                </button>
              }
            </div>

            @if (hasStart()) {
              @if (frequency() === 'monthly') {
                <div class="grid grid-cols-2 gap-1.5">
                  <select
                    name="startMonth"
                    [ngModel]="startMonth()"
                    (ngModelChange)="startMonth.set(+$event)"
                    class="rounded-2xl px-2.5 py-2 text-xs font-semibold outline-none"
                    style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
                  >
                    @for (m of monthOptions; track m.value) {
                      <option [value]="m.value">{{ m.label }}</option>
                    }
                  </select>
                  <input
                    type="number"
                    min="2000"
                    max="2100"
                    name="startYear"
                    [ngModel]="startYearInput()"
                    (ngModelChange)="startYearInput.set(parseNullable($event))"
                    [placeholder]="String(currentYear)"
                    class="rounded-2xl px-2.5 py-2 text-xs font-semibold tabular-nums outline-none"
                    style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
                  />
                </div>
              } @else {
                <input
                  type="number"
                  min="2000"
                  max="2100"
                  name="startYearAnnual"
                  [ngModel]="startYearInput()"
                  (ngModelChange)="startYearInput.set(parseNullable($event))"
                  [placeholder]="String(currentYear)"
                  class="w-full rounded-2xl px-3 py-2 text-xs font-semibold tabular-nums outline-none"
                  style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
                />
              }
            } @else {
              <button
                type="button"
                (click)="enableStart()"
                class="w-full rounded-2xl px-3 py-2 text-left text-xs font-medium cursor-pointer"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface-var); border: 1px dashed var(--m3-outline)"
              >
                Sin límite (todos los períodos)
              </button>
            }
          </div>

          <!-- Hasta (opcional) -->
          <div>
            <div class="mb-1 flex items-center justify-between">
              <label class="text-xs font-semibold" style="color: var(--m3-on-surface-var)">
                Hasta (opcional)
              </label>
              @if (hasEnd()) {
                <button
                  type="button"
                  (click)="clearEnd()"
                  class="text-[11px] font-bold bg-transparent border-0 cursor-pointer"
                  style="color: var(--m3-on-surface-var)"
                >
                  Quitar
                </button>
              } @else {
                <button
                  type="button"
                  (click)="enableEnd()"
                  class="text-[11px] font-bold bg-transparent border-0 cursor-pointer"
                  style="color: var(--m3-primary)"
                >
                  + Definir fin
                </button>
              }
            </div>

            @if (hasEnd()) {
              @if (frequency() === 'monthly') {
                <div class="grid grid-cols-2 gap-1.5">
                  <select
                    name="endMonth"
                    [ngModel]="endMonth()"
                    (ngModelChange)="endMonth.set(+$event)"
                    class="rounded-2xl px-2.5 py-2 text-xs font-semibold outline-none"
                    style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
                  >
                    @for (m of monthOptions; track m.value) {
                      <option [value]="m.value">{{ m.label }}</option>
                    }
                  </select>
                  <input
                    type="number"
                    min="2000"
                    max="2100"
                    name="endYear"
                    [ngModel]="endYearInput()"
                    (ngModelChange)="endYearInput.set(parseNullable($event))"
                    [placeholder]="String(currentYear)"
                    class="rounded-2xl px-2.5 py-2 text-xs font-semibold tabular-nums outline-none"
                    style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
                  />
                </div>
              } @else {
                <input
                  type="number"
                  min="2000"
                  max="2100"
                  name="endYearAnnual"
                  [ngModel]="endYearInput()"
                  (ngModelChange)="endYearInput.set(parseNullable($event))"
                  [placeholder]="String(currentYear)"
                  class="w-full rounded-2xl px-3 py-2 text-xs font-semibold tabular-nums outline-none"
                  style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
                />
              }
            } @else {
              <button
                type="button"
                (click)="enableEnd()"
                class="w-full rounded-2xl px-3 py-2 text-left text-xs font-medium cursor-pointer"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface-var); border: 1px dashed var(--m3-outline)"
              >
                Sin fecha de fin
              </button>
            }
          </div>
        </div>

        @if (validityRangeError(); as err) {
          <div
            class="rounded-2xl px-3.5 py-2 text-xs font-semibold"
            style="background: var(--m3-negative-bg); color: var(--m3-negative-fg)"
          >
            {{ err }}
          </div>
        }

        <!-- Notas de referencia -->
        <div>
          <label class="mb-1 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
            Notas de referencia (ej: N° de cliente / NIS)
          </label>
          <input
            type="text"
            name="notes"
            [ngModel]="notes()"
            (ngModelChange)="notes.set($event)"
            placeholder="Opcional — no guardar contraseñas aquí"
            class="w-full rounded-2xl px-3.5 py-2 text-xs outline-none"
            style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
          />
        </div>

        @if (isEdit) {
          <label
            class="flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 cursor-pointer"
            style="background: var(--m3-surface-low)"
          >
            <div>
              <div class="text-xs font-semibold">Gasto fijo activo</div>
              <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
                Si lo desactivás (dado de baja), se conserva el historial pasado sin ensuciar meses nuevos.
              </div>
            </div>
            <input
              type="checkbox"
              name="active"
              [ngModel]="active()"
              (ngModelChange)="active.set($event)"
              class="h-4 w-4 accent-[#4357A6]"
            />
          </label>
        }

        <button
          type="submit"
          [disabled]="!canSubmit()"
          class="w-full rounded-full py-3.5 text-sm font-bold border-0 cursor-pointer disabled:opacity-40"
          style="background: var(--m3-primary); color: var(--m3-primary-fg)"
        >
          {{ isEdit ? 'Guardar cambios' : 'Crear gasto fijo' }}
        </button>
      </form>
    </div>
  `,
})
export class FixedExpenseSheetComponent {
  readonly store = inject(FinanceStoreService);
  private readonly sheetRef = inject(MatBottomSheetRef<FixedExpenseSheetComponent>);
  private readonly snack = inject(MatSnackBar);
  private readonly data = inject<FixedExpenseSheetData | null>(MAT_BOTTOM_SHEET_DATA, {
    optional: true,
  });

  readonly isEdit = Boolean(this.data?.expense);
  private readonly now = new Date();
  readonly currentYear = this.now.getFullYear();
  readonly currentMonth = this.now.getMonth() + 1;
  readonly String = String;
  readonly monthOptions = SHORT_MONTH_NAMES.map((label, idx) => ({ value: idx + 1, label }));

  readonly name = signal<string>(this.data?.expense?.name ?? '');
  readonly frequency = signal<FixedFrequency>(
    this.data?.expense?.frequency ?? this.data?.defaultFrequency ?? 'monthly',
  );
  readonly currency = signal<CurrencyCode>(this.data?.expense?.currency ?? 'ARS');
  readonly paymentMode = signal<FixedPaymentMode>(
    this.data?.expense?.paymentMode ?? this.data?.defaultPaymentMode ?? 'direct',
  );
  readonly groupId = signal<string | null>(
    this.data?.expense?.groupId ?? this.store.activeFixedGroups()[0]?.id ?? null,
  );
  readonly defaultCategoryId = signal<string | null>(
    this.data?.expense?.defaultCategoryId ??
      this.store.activeCategories().find((c) => c.name.toLowerCase().includes('impuesto'))?.id ??
      this.store.activeCategories()[0]?.id ??
      null,
  );
  readonly defaultOriginId = signal<string | null>(
    this.data?.expense?.defaultOriginId ??
      this.store.digitalOrigins()[0]?.id ??
      this.store.activeOrigins()[0]?.id ??
      null,
  );
  readonly creditCardId = signal<string | null>(
    this.data?.expense?.creditCardId ??
      this.data?.defaultCardId ??
      this.store.activeCreditCards()[0]?.id ??
      null,
  );
  readonly defaultAmountInput = signal<number | null>(
    this.data?.expense?.defaultAmountMinorUnits != null &&
      this.data.expense.defaultAmountMinorUnits > 0
      ? fromMinorUnits(this.data.expense.defaultAmountMinorUnits)
      : null,
  );
  readonly dueDayInput = signal<number | null>(this.data?.expense?.dueDay ?? null);

  readonly hasStart = signal<boolean>(
    this.isEdit ? this.data?.expense?.startYear != null : true,
  );
  readonly startYearInput = signal<number | null>(
    this.data?.expense?.startYear ?? this.currentYear,
  );
  readonly startMonth = signal<number>(this.data?.expense?.startMonth ?? this.currentMonth);

  readonly hasEnd = signal<boolean>(this.data?.expense?.endYear != null);
  readonly endYearInput = signal<number | null>(
    this.data?.expense?.endYear ?? this.data?.expense?.startYear ?? this.currentYear,
  );
  readonly endMonth = signal<number>(
    this.data?.expense?.endMonth ?? this.data?.expense?.startMonth ?? this.currentMonth,
  );

  parseNullable(val: unknown): number | null {
    return toNullableNumber(val);
  }
  readonly notes = signal<string>(this.data?.expense?.notes ?? '');
  readonly active = signal<boolean>(this.data?.expense?.active ?? true);

  readonly addingGroup = signal<boolean>(false);
  readonly newGroupName = signal<string>('');

  readonly validityRangeError = computed<string | null>(() => {
    const startYear = this.hasStart() ? this.startYearInput() : null;
    const endYear = this.hasEnd() ? this.endYearInput() : null;

    if (this.hasStart() && (startYear == null || startYear < 1900 || startYear > 2200)) {
      return 'Ingresá un año de inicio válido.';
    }
    if (this.hasEnd() && (endYear == null || endYear < 1900 || endYear > 2200)) {
      return 'Ingresá un año de fin válido.';
    }
    if (startYear != null && endYear != null) {
      if (this.frequency() === 'annual') {
        if (Math.floor(endYear) < Math.floor(startYear)) {
          return 'El año de fin no puede ser anterior al año de inicio.';
        }
      } else {
        const cmp = compareYearMonth(
          { year: Math.floor(endYear), month: this.endMonth() },
          { year: Math.floor(startYear), month: this.startMonth() },
        );
        if (cmp < 0) {
          return 'La fecha de fin no puede ser anterior a la fecha de inicio.';
        }
      }
    }
    return null;
  });

  readonly canSubmit = computed(() => {
    if (!this.name().trim()) return false;
    if (this.paymentMode() === 'credit_card' && !this.creditCardId()) return false;
    if (this.validityRangeError()) return false;
    return true;
  });

  readonly cardBillingPreview = computed(() => {
    if (this.paymentMode() !== 'credit_card') return null;
    const cardId = this.creditCardId();
    const day = Number(this.dueDayInput());
    if (!cardId || !Number.isFinite(day) || day < 1 || day > 31) return null;
    const card = this.store.creditCardsMap().get(cardId);
    if (!card) return null;

    const currentYm = { year: this.currentYear, month: this.currentMonth };
    const startY = this.hasStart() ? this.startYearInput() : null;
    const startYm =
      startY != null && startY >= 1900 && startY <= 2200
        ? { year: Math.floor(startY), month: this.startMonth() }
        : null;
    const curr =
      startYm && compareYearMonth(startYm, currentYm) > 0 ? startYm : currentYm;
    const next = addMonths(curr.year, curr.month, 1);
    const currHits = getFixedChargeDatesInStatement(card, curr.year, curr.month, day);
    const nextHits = getFixedChargeDatesInStatement(card, next.year, next.month, day);
    const currLabel = formatShortMonthYear(curr.year, curr.month);
    const nextLabel = formatShortMonthYear(next.year, next.month);
    const currWin = getStatementBillingWindow(card, curr.year, curr.month);
    const dates = getCardDatesForMonth(card, curr.year, curr.month);

    const fmtHits = (hits: typeof currHits) =>
      hits.length === 0
        ? 'sin cobro (pasa al mes siguiente)'
        : hits.length === 1
          ? `1 cobro (${hits[0].shortLabel})`
          : `${hits.length} cobros (${hits.map((h) => h.shortLabel).join(' y ')})`;

    return {
      cardName: card.name,
      closingDay: dates.closingDay,
      summary: `${currLabel} (${currWin.startInclusive.shortLabel}–${currWin.endInclusive.shortLabel}): ${fmtHits(currHits)} · ${nextLabel}: ${fmtHits(nextHits)}.`,
    };
  });

  enableStart(): void {
    if (this.startYearInput() == null) {
      this.startYearInput.set(this.currentYear);
    }
    this.hasStart.set(true);
  }

  clearStart(): void {
    this.hasStart.set(false);
  }

  enableEnd(): void {
    if (!this.hasEnd()) {
      const baseYear =
        this.hasStart() && this.startYearInput() != null
          ? this.startYearInput()!
          : this.currentYear;
      const baseMonth = this.hasStart() ? this.startMonth() : this.currentMonth;
      if (this.data?.expense?.endYear == null) {
        this.endYearInput.set(baseYear);
        this.endMonth.set(baseMonth);
      } else if (this.endYearInput() == null) {
        this.endYearInput.set(baseYear);
      }
      this.hasEnd.set(true);
    }
  }

  clearEnd(): void {
    this.hasEnd.set(false);
  }

  setAnnual(): void {
    this.frequency.set('annual');
    if (this.paymentMode() === 'credit_card') {
      this.paymentMode.set('direct');
    }
  }

  setCreditCardMode(): void {
    if (this.frequency() === 'annual') return;
    this.paymentMode.set('credit_card');
    const tcGroup = this.store
      .activeFixedGroups()
      .find((g) => g.name.toLowerCase().includes('tarjeta') || g.name.toLowerCase().includes('suscrip'));
    if (tcGroup && !this.isEdit) {
      this.groupId.set(tcGroup.id);
    }
  }

  async createQuickGroup(): Promise<void> {
    const label = this.newGroupName().trim();
    if (!label) return;
    const color =
      PASTEL_SWATCHES[this.store.activeFixedGroups().length % PASTEL_SWATCHES.length];
    const created = await this.store.saveFixedGroup({ name: label, color });
    this.groupId.set(created.id);
    this.newGroupName.set('');
    this.addingGroup.set(false);
  }

  async onSubmit(): Promise<void> {
    if (!this.canSubmit()) return;
    const amt = this.defaultAmountInput();
    const due = this.dueDayInput();
    const isAnnual = this.frequency() === 'annual';
    const startYear = this.hasStart() && this.startYearInput() != null ? Math.floor(this.startYearInput()!) : null;
    const startMonth = !isAnnual && startYear != null ? this.startMonth() : null;
    const endYear = this.hasEnd() && this.endYearInput() != null ? Math.floor(this.endYearInput()!) : null;
    const endMonth = !isAnnual && endYear != null ? this.endMonth() : null;

    await this.store.saveFixedExpense({
      id: this.data?.expense?.id,
      name: this.name(),
      groupId: this.groupId(),
      frequency: this.frequency(),
      currency: this.currency(),
      paymentMode: this.paymentMode(),
      defaultCategoryId: this.defaultCategoryId(),
      defaultOriginId: this.defaultOriginId(),
      creditCardId: this.creditCardId(),
      dueDay: due != null && Number(due) > 0 ? Number(due) : null,
      defaultAmountMinorUnits: amt != null && Number(amt) > 0 ? toMinorUnits(Number(amt)) : null,
      startYear,
      startMonth,
      endYear,
      endMonth,
      notes: this.notes(),
      active: this.active(),
    });
    this.snack.open(this.isEdit ? 'Gasto fijo actualizado' : 'Gasto fijo creado', 'OK', {
      duration: 2200,
    });
    this.sheetRef.dismiss(true);
  }

  async onDelete(): Promise<void> {
    const id = this.data?.expense?.id;
    if (!id) return;
    await this.store.deleteFixedExpense(id);
    this.snack.open('Gasto fijo eliminado', 'OK', { duration: 2200 });
    this.sheetRef.dismiss(true);
  }

  close(): void {
    this.sheetRef.dismiss();
  }
}
