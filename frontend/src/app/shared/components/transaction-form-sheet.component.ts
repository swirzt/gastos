import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  type CurrencyCode,
  formatRate,
  fromMinorUnits,
  type OriginKind,
  PASTEL_SWATCHES,
  todayIso,
  toMinorUnits,
  toNullableNumber,
  type Transaction,
  type TransactionType,
} from '../../core/models/finance.models';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import { DecimalInputDirective } from '../directives/decimal-input.directive';
import { AppIconComponent } from './app-icon.component';

export interface TransactionSheetData {
  transaction?: Transaction;
  defaultType?: TransactionType;
  defaultGroupId?: string | null;
}

@Component({
  selector: 'app-transaction-form-sheet',
  standalone: true,
  imports: [FormsModule, AppIconComponent, DecimalInputDirective],
  template: `
    <div class="px-5 pb-6 pt-3 select-none">
      <!-- Handle -->
      <div class="mx-auto mb-3 h-1 w-10 rounded-full" style="background: var(--m3-outline)"></div>

      <!-- Header -->
      <div class="mb-4 flex items-center justify-between">
        <h2 class="text-base font-bold" style="color: var(--m3-on-surface)">
          {{ isEdit ? 'Editar movimiento' : 'Nuevo movimiento' }}
        </h2>
        <div class="flex items-center gap-1">
          @if (isEdit) {
            <button
              type="button"
              (click)="onDelete()"
              class="flex h-9 w-9 items-center justify-center rounded-full border-0 cursor-pointer"
              style="background: var(--m3-negative-bg); color: var(--m3-negative-fg)"
              title="Eliminar movimiento"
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

      <!-- Type selector -->
      <div
        class="mb-4 grid grid-cols-4 gap-1 rounded-full p-1"
        style="background: var(--m3-surface-low)"
      >
        @for (t of typeOptions; track t.value) {
          <button
            type="button"
            (click)="setType(t.value)"
            class="rounded-full py-2 text-xs font-semibold transition cursor-pointer border-0"
            [style.background]="type() === t.value ? 'var(--m3-surface)' : 'transparent'"
            [style.color]="type() === t.value ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-var)'"
          >
            {{ t.label }}
          </button>
        }
      </div>

      <form (ngSubmit)="onSubmit()" class="space-y-4">
        <!-- Amount + Currency -->
        <div class="rounded-2xl p-3.5" style="background: var(--m3-surface-low)">
          <div class="mb-1 flex items-center justify-between">
            <label class="text-[11px] font-semibold uppercase tracking-wide" style="color: var(--m3-on-surface-var)">
              {{ type() === 'exchange' ? 'Monto entregado (' + currency() + ')' : 'Monto' }}
            </label>
            <div class="flex gap-1">
              <button
                type="button"
                (click)="setCurrency('ARS')"
                class="rounded-full px-3 py-1 text-xs font-bold border-0 cursor-pointer"
                [style.background]="currency() === 'ARS' ? 'var(--m3-primary-container)' : 'var(--m3-surface)'"
                [style.color]="currency() === 'ARS' ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-var)'"
              >
                ARS
              </button>
              <button
                type="button"
                (click)="setCurrency('USD')"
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

          <!-- Exchange destination amount -->
          @if (type() === 'exchange') {
            <div class="mt-3 pt-3" style="border-top: 1px solid var(--m3-outline)">
              <div class="mb-1 flex items-center justify-between">
                <label class="text-[11px] font-semibold uppercase tracking-wide" style="color: var(--m3-on-surface-var)">
                  Monto recibido ({{ destinationCurrency() }})
                </label>
                @if (impliedRate() > 0) {
                  <span class="text-[11px] font-semibold" style="color: var(--m3-usd-fg)">
                    Cotización: $ {{ formatRateValue(impliedRate()) }}
                  </span>
                }
              </div>
              <div class="flex items-baseline gap-2">
                <span class="text-lg font-bold" style="color: var(--m3-on-surface-var)">
                  {{ destinationCurrency() === 'USD' ? 'US$' : '$' }}
                </span>
                <input
                  type="text"
                  appDecimalInput
                  required
                  name="destAmount"
                  [ngModel]="destinationAmountInput()"
                  (ngModelChange)="destinationAmountInput.set(parseNullable($event))"
                  placeholder="0,00"
                  class="w-full bg-transparent text-2xl font-bold tabular-nums outline-none border-0"
                  style="color: var(--m3-on-surface)"
                />
              </div>
            </div>
          }
        </div>

        <!-- Description + Date -->
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div class="sm:col-span-2">
            <label class="mb-1 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
              Descripción
            </label>
            <input
              type="text"
              name="description"
              list="frequent-descriptions"
              required
              [ngModel]="description()"
              (ngModelChange)="description.set($event)"
              [placeholder]="descriptionPlaceholder()"
              class="w-full rounded-2xl px-3.5 py-2.5 text-sm font-medium outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            />
            <datalist id="frequent-descriptions">
              @for (item of store.frequentDescriptions(); track item) {
                <option [value]="item"></option>
              }
            </datalist>
          </div>
          <div>
            <label class="mb-1 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
              Fecha
            </label>
            <input
              type="date"
              name="date"
              required
              [ngModel]="date()"
              (ngModelChange)="date.set($event)"
              class="w-full rounded-2xl px-3 py-2.5 text-sm font-medium outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            />
          </div>
        </div>

        <!-- Category chips (only for in / out) -->
        @if (type() === 'in' || type() === 'out') {
          <div>
            <label class="mb-1.5 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
              Categoría
            </label>
            <div class="flex flex-wrap gap-1.5">
              @for (cat of filteredCategories(); track cat.id) {
                <button
                  type="button"
                  (click)="categoryId.set(cat.id)"
                  class="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition cursor-pointer"
                  [style.background]="categoryId() === cat.id ? 'var(--m3-primary-container)' : 'var(--m3-surface-low)'"
                  [style.color]="categoryId() === cat.id ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-var)'"
                  [style.border]="categoryId() === cat.id ? '1.5px solid var(--m3-primary)' : '1px solid transparent'"
                >
                  <span class="h-2.5 w-2.5 rounded-full shrink-0" [style.background]="cat.color"></span>
                  {{ cat.name }}
                </button>
              }
            </div>
          </div>
        }

        <!-- Origin chips -->
        <div>
          <div class="mb-1.5 flex items-center justify-between">
            <label class="text-xs font-semibold" style="color: var(--m3-on-surface-var)">
              {{ type() === 'transfer' ? 'Desde (origen)' : type() === 'exchange' ? 'Cuenta origen' : 'Billetera / Cuenta' }}
            </label>
            <button
              type="button"
              (click)="addingOrigin.set(!addingOrigin())"
              class="text-[11px] font-bold bg-transparent border-0 cursor-pointer"
              style="color: var(--m3-primary)"
            >
              {{ addingOrigin() ? 'Cancelar' : '+ Nueva billetera' }}
            </button>
          </div>

          @if (addingOrigin()) {
            <div class="mb-2 flex gap-1.5 flex-wrap">
              <input
                type="text"
                name="newOriginName"
                [ngModel]="newOriginName()"
                (ngModelChange)="newOriginName.set($event)"
                placeholder="Ej: Ualá, Naranja X, Galicia..."
                class="flex-1 min-w-[140px] rounded-2xl px-3 py-1.5 text-xs outline-none"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
              />
              <select
                name="newOriginKind"
                [ngModel]="newOriginKind()"
                (ngModelChange)="newOriginKind.set($event)"
                class="rounded-2xl px-2.5 py-1.5 text-xs font-semibold outline-none"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
              >
                <option value="digital">Billetera</option>
                <option value="bank">Banco</option>
                <option value="cash">Efectivo</option>
              </select>
              <button
                type="button"
                (click)="createQuickOrigin()"
                [disabled]="!newOriginName().trim()"
                class="rounded-full px-3.5 py-1.5 text-xs font-bold border-0 cursor-pointer disabled:opacity-40"
                style="background: var(--m3-primary); color: var(--m3-primary-fg)"
              >
                Crear
              </button>
            </div>
          }

          <div class="flex flex-wrap gap-1.5">
            @for (origin of availableOrigins(); track origin.id) {
              <button
                type="button"
                (click)="originId.set(origin.id)"
                class="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition cursor-pointer"
                [style.background]="originId() === origin.id ? 'var(--m3-primary-container)' : 'var(--m3-surface-low)'"
                [style.color]="originId() === origin.id ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-var)'"
                [style.border]="originId() === origin.id ? '1.5px solid var(--m3-primary)' : '1px solid transparent'"
              >
                <span class="h-2.5 w-2.5 rounded-full shrink-0" [style.background]="origin.color"></span>
                {{ origin.name }}
              </button>
            }
          </div>
          @if (currency() === 'USD') {
            <p class="mt-1 text-[11px]" style="color: var(--m3-on-surface-var)">
              Los movimientos en USD solo aplican a cuentas digitales o bancos.
            </p>
          }
        </div>

        <!-- Destination origin for Transfer -->
        @if (type() === 'transfer') {
          <div>
            <label class="mb-1.5 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
              Hacia (destino)
            </label>
            <div class="flex flex-wrap gap-1.5">
              @for (origin of availableOrigins(); track origin.id) {
                <button
                  type="button"
                  (click)="destinationOriginId.set(origin.id)"
                  class="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition cursor-pointer"
                  [style.background]="destinationOriginId() === origin.id ? 'var(--m3-cash-bg)' : 'var(--m3-surface-low)'"
                  [style.color]="destinationOriginId() === origin.id ? 'var(--m3-cash-fg)' : 'var(--m3-on-surface-var)'"
                  [style.border]="destinationOriginId() === origin.id ? '1.5px solid var(--m3-cash-fg)' : '1px solid transparent'"
                >
                  <span class="h-2.5 w-2.5 rounded-full shrink-0" [style.background]="origin.color"></span>
                  {{ origin.name }}
                </button>
              }
            </div>
          </div>
        }

        <!-- Opciones de Grupo compartido / Devolución (solo para Salidas) -->
        @if (type() === 'out') {
          <div class="space-y-2.5">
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

            <label
              class="flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 cursor-pointer"
              style="background: var(--m3-surface-low)"
            >
              <span class="text-xs font-semibold">Esperando devolución (mostrar en "Me deben")</span>
              <input
                type="checkbox"
                name="expectingReimbursement"
                [ngModel]="expectingReimbursement()"
                (ngModelChange)="expectingReimbursement.set($event)"
                class="h-4 w-4 accent-[#4357A6]"
              />
            </label>
          </div>
        }

        <!-- Optional Note -->
        <div>
          <input
            type="text"
            name="notes"
            [ngModel]="notes()"
            (ngModelChange)="notes.set($event)"
            placeholder="Nota opcional..."
            class="w-full rounded-2xl px-3.5 py-2 text-xs outline-none"
            style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
          />
        </div>

        <!-- Submit -->
        <button
          type="submit"
          [disabled]="!canSubmit()"
          class="w-full rounded-full py-3.5 text-sm font-bold transition border-0 cursor-pointer disabled:opacity-40"
          style="background: var(--m3-primary); color: var(--m3-primary-fg)"
        >
          {{ isEdit ? 'Guardar cambios' : 'Guardar movimiento' }}
        </button>
      </form>
    </div>
  `,
})
export class TransactionFormSheetComponent {
  readonly store = inject(FinanceStoreService);
  private readonly sheetRef = inject(MatBottomSheetRef<TransactionFormSheetComponent>);
  private readonly snack = inject(MatSnackBar);
  private readonly data = inject<TransactionSheetData | null>(MAT_BOTTOM_SHEET_DATA, {
    optional: true,
  });

  readonly isEdit = Boolean(this.data?.transaction);

  readonly typeOptions: { value: TransactionType; label: string }[] = [
    { value: 'out', label: 'Salida' },
    { value: 'in', label: 'Entrada' },
    { value: 'transfer', label: 'Transfer.' },
    { value: 'exchange', label: 'Cambio USD' },
  ];

  readonly type = signal<TransactionType>(
    this.data?.transaction?.type ?? this.data?.defaultType ?? 'out',
  );
  readonly currency = signal<CurrencyCode>(this.data?.transaction?.currency ?? 'ARS');
  readonly amountInput = signal<number | null>(
    this.data?.transaction && this.data.transaction.amountMinorUnits > 0
      ? fromMinorUnits(this.data.transaction.amountMinorUnits)
      : null,
  );
  readonly destinationAmountInput = signal<number | null>(
    this.data?.transaction?.destinationAmountMinorUnits != null &&
      this.data.transaction.destinationAmountMinorUnits > 0
      ? fromMinorUnits(this.data.transaction.destinationAmountMinorUnits)
      : null,
  );
  readonly addingOrigin = signal<boolean>(false);
  readonly newOriginName = signal<string>('');
  readonly newOriginKind = signal<OriginKind>('digital');

  parseNullable(val: unknown): number | null {
    return toNullableNumber(val);
  }

  formatRateValue(val: number): string {
    return formatRate(val);
  }

  async createQuickOrigin(): Promise<void> {
    const name = this.newOriginName().trim();
    if (!name) return;
    const kind = this.currency() === 'USD' && this.newOriginKind() === 'cash' ? 'digital' : this.newOriginKind();
    const color =
      PASTEL_SWATCHES[this.store.origins().length % PASTEL_SWATCHES.length];
    const created = await this.store.saveOrigin({
      name,
      kind,
      supportsArs: true,
      supportsUsd: this.currency() === 'USD' || kind === 'bank',
      includeInReconciliation: kind !== 'cash',
      color,
    });
    this.originId.set(created.id);
    this.newOriginName.set('');
    this.addingOrigin.set(false);
    this.snack.open(`Billetera "${created.name}" creada`, 'OK', { duration: 1800 });
  }
  readonly description = signal<string>(this.data?.transaction?.description ?? '');
  readonly date = signal<string>(this.data?.transaction?.date ?? todayIso());
  readonly categoryId = signal<string | null>(
    this.data?.transaction?.categoryId ?? this.pickDefaultCategory('out'),
  );
  readonly originId = signal<string>(
    this.data?.transaction?.originId ?? this.pickDefaultOrigin('ARS'),
  );
  readonly destinationOriginId = signal<string | null>(
    this.data?.transaction?.destinationOriginId ?? this.pickCashOriginId(),
  );
  readonly groupId = signal<string | null>(
    this.data?.transaction?.groupId ?? this.data?.defaultGroupId ?? null,
  );
  readonly expectingReimbursement = signal<boolean>(
    this.data?.transaction?.expectingReimbursement ?? false,
  );
  readonly notes = signal<string>(this.data?.transaction?.notes ?? '');

  readonly availableGroups = computed(() => {
    const open = this.store.openExpenseGroups();
    const currentId = this.groupId();
    if (currentId && !open.some((g) => g.id === currentId)) {
      const found = this.store.expenseGroupsMap().get(currentId);
      if (found && !found.deletedAtUtc) return [found, ...open];
    }
    return open;
  });

  readonly destinationCurrency = computed<CurrencyCode>(() =>
    this.currency() === 'ARS' ? 'USD' : 'ARS',
  );

  readonly impliedRate = computed(() => {
    const a = Number(this.amountInput() ?? 0);
    const b = Number(this.destinationAmountInput() ?? 0);
    if (a <= 0 || b <= 0) return 0;
    return this.currency() === 'ARS' ? a / b : b / a;
  });

  readonly availableOrigins = computed(() => {
    const list = this.store.activeOrigins();
    if (this.currency() === 'USD' || this.type() === 'exchange') {
      return list.filter((o) => o.kind !== 'cash');
    }
    return list;
  });

  readonly filteredCategories = computed(() => {
    const flow = this.type() === 'in' ? 'in' : 'out';
    const all = this.store.activeCategories();
    const preferred = all.filter((c) => c.defaultFlow === flow || c.defaultFlow === 'both');
    const rest = all.filter((c) => c.defaultFlow !== flow && c.defaultFlow !== 'both');
    return [...preferred, ...rest];
  });

  readonly descriptionPlaceholder = computed(() => {
    switch (this.type()) {
      case 'in':
        return 'Ej: Salario, Parte Fede, Venta...';
      case 'transfer':
        return 'Ej: Retiro Efectivo';
      case 'exchange':
        return 'Ej: Compra Dólares';
      default:
        return 'Ej: Heladito, Carga Gas, Super...';
    }
  });

  readonly canSubmit = computed(() => {
    const amount = Number(this.amountInput() ?? 0);
    if (amount <= 0) return false;
    if (!this.description().trim()) return false;
    if (!this.originId()) return false;
    if (this.type() === 'transfer') {
      if (!this.destinationOriginId() || this.destinationOriginId() === this.originId()) {
        return false;
      }
    }
    if (this.type() === 'exchange') {
      if (Number(this.destinationAmountInput() ?? 0) <= 0) return false;
    }
    return true;
  });

  setType(next: TransactionType): void {
    this.type.set(next);
    if (next === 'in' || next === 'out') {
      if (!this.isEdit) {
        this.categoryId.set(this.pickDefaultCategory(next));
      }
    } else if (next === 'transfer') {
      if (!this.description().trim()) this.description.set('Retiro Efectivo');
      const cashId = this.pickCashOriginId();
      if (cashId && cashId !== this.originId()) {
        this.destinationOriginId.set(cashId);
      }
    } else if (next === 'exchange') {
      if (!this.description().trim()) this.description.set('Compra Dólares');
      this.ensureValidOrigin();
    }
  }

  setCurrency(next: CurrencyCode): void {
    this.currency.set(next);
    this.ensureValidOrigin();
  }

  async onSubmit(): Promise<void> {
    if (!this.canSubmit()) return;
    const t = this.type();

    await this.store.saveTransaction({
      id: this.data?.transaction?.id,
      date: this.date(),
      type: t,
      description: this.description(),
      categoryId: t === 'in' || t === 'out' ? this.categoryId() : null,
      originId: this.originId(),
      destinationOriginId: t === 'transfer' ? this.destinationOriginId() : t === 'exchange' ? this.originId() : null,
      currency: this.currency(),
      amountMinorUnits: toMinorUnits(Number(this.amountInput() ?? 0)),
      destinationCurrency: t === 'exchange' ? this.destinationCurrency() : null,
      destinationAmountMinorUnits:
        t === 'exchange' ? toMinorUnits(Number(this.destinationAmountInput() ?? 0)) : null,
      groupId: t === 'out' ? this.groupId() : null,
      expectingReimbursement: t === 'out' ? this.expectingReimbursement() : false,
      notes: this.notes(),
    });

    this.snack.open(this.isEdit ? 'Movimiento actualizado' : 'Movimiento guardado', 'OK', {
      duration: 2200,
    });
    this.sheetRef.dismiss(true);
  }

  async onDelete(): Promise<void> {
    const id = this.data?.transaction?.id;
    if (!id) return;
    await this.store.deleteTransaction(id);
    this.snack.open('Movimiento eliminado', 'OK', { duration: 2200 });
    this.sheetRef.dismiss(true);
  }

  close(): void {
    this.sheetRef.dismiss();
  }

  private ensureValidOrigin(): void {
    const valid = this.availableOrigins();
    if (!valid.some((o) => o.id === this.originId())) {
      this.originId.set(valid[0]?.id ?? '');
    }
  }

  private pickDefaultCategory(flow: 'in' | 'out'): string | null {
    const cats = this.store.activeCategories();
    if (flow === 'in') {
      return cats.find((c) => c.name === 'Ingreso')?.id ?? cats[0]?.id ?? null;
    }
    return cats.find((c) => c.name === 'Comida')?.id ?? cats[0]?.id ?? null;
  }

  private pickDefaultOrigin(currency: CurrencyCode): string {
    const list = this.store.activeOrigins();
    if (currency === 'USD') {
      return list.find((o) => o.name === 'BBVA')?.id ?? list.find((o) => o.kind !== 'cash')?.id ?? '';
    }
    return list.find((o) => o.name === 'MercadoPago')?.id ?? list[0]?.id ?? '';
  }

  private pickCashOriginId(): string | null {
    return this.store.activeOrigins().find((o) => o.kind === 'cash')?.id ?? null;
  }
}
