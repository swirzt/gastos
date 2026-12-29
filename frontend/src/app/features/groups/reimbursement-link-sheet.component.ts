import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  type CurrencyCode,
  formatMoney,
  fromMinorUnits,
  todayIso,
  toMinorUnits,
  toNullableNumber,
} from '../../core/models/finance.models';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import { AppIconComponent } from '../../shared/components/app-icon.component';
import { DecimalInputDirective } from '../../shared/directives/decimal-input.directive';

export interface ReimbursementLinkSheetData {
  defaultTargetKind?: 'group' | 'transaction' | 'installment';
  targetGroupId?: string | null;
  targetTransactionId?: string | null;
  targetCardInstallmentId?: string | null;
  suggestedAmountMinorUnits?: number;
  suggestedCurrency?: CurrencyCode;
  suggestedDescription?: string;
}

@Component({
  selector: 'app-reimbursement-link-sheet',
  standalone: true,
  imports: [FormsModule, AppIconComponent, DecimalInputDirective],
  template: `
    <div class="px-5 pb-6 pt-3 select-none">
      <div class="mx-auto mb-3 h-1 w-10 rounded-full" style="background: var(--m3-outline)"></div>

      <div class="mb-4 flex items-center justify-between">
        <div>
          <h2 class="text-base font-bold" style="color: var(--m3-on-surface)">
            Registrar / Vincular devolución
          </h2>
          <p class="text-xs" style="color: var(--m3-on-surface-var)">
            Resta automáticamente del gasto real (Modo Neto) sin importar cuándo te transfirieron.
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

      <!-- Modo: Crear nueva entrada vs Vincular entrada existente -->
      <div class="mb-4 grid grid-cols-2 gap-1 rounded-full p-1" style="background: var(--m3-surface-low)">
        <button
          type="button"
          (click)="sourceMode.set('new_in')"
          class="rounded-full py-2 text-xs font-bold border-0 cursor-pointer"
          [style.background]="sourceMode() === 'new_in' ? 'var(--m3-surface)' : 'transparent'"
          [style.color]="sourceMode() === 'new_in' ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-var)'"
        >
          Nueva devolución
        </button>
        <button
          type="button"
          (click)="sourceMode.set('existing_in')"
          class="rounded-full py-2 text-xs font-bold border-0 cursor-pointer"
          [style.background]="sourceMode() === 'existing_in' ? 'var(--m3-surface)' : 'transparent'"
          [style.color]="sourceMode() === 'existing_in' ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-var)'"
        >
          Vincular entrada ya cargada
        </button>
      </div>

      <form (ngSubmit)="onSubmit()" class="space-y-4">
        <!-- Destino de la devolución -->
        <div class="space-y-2">
          <label class="block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
            ¿A qué corresponde esta devolución?
          </label>
          <div class="grid grid-cols-3 gap-1 rounded-full p-1" style="background: var(--m3-surface-low)">
            <button
              type="button"
              (click)="targetKind.set('group')"
              class="rounded-full py-1.5 text-xs font-bold border-0 cursor-pointer"
              [style.background]="targetKind() === 'group' ? 'var(--m3-lavender-bg)' : 'transparent'"
              [style.color]="targetKind() === 'group' ? 'var(--m3-lavender-fg)' : 'var(--m3-on-surface-var)'"
            >
              Grupo
            </button>
            <button
              type="button"
              (click)="targetKind.set('transaction')"
              class="rounded-full py-1.5 text-xs font-bold border-0 cursor-pointer"
              [style.background]="targetKind() === 'transaction' ? 'var(--m3-primary-container)' : 'transparent'"
              [style.color]="targetKind() === 'transaction' ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-var)'"
            >
              Gasto puntual
            </button>
            <button
              type="button"
              (click)="targetKind.set('installment')"
              class="rounded-full py-1.5 text-xs font-bold border-0 cursor-pointer"
              [style.background]="targetKind() === 'installment' ? 'var(--m3-terracotta-bg)' : 'transparent'"
              [style.color]="targetKind() === 'installment' ? 'var(--m3-terracotta-fg)' : 'var(--m3-on-surface-var)'"
            >
              Cuota TC
            </button>
          </div>

          @if (targetKind() === 'group') {
            <select
              name="targetGroup"
              [ngModel]="targetGroupId()"
              (ngModelChange)="targetGroupId.set($event)"
              class="w-full rounded-2xl px-3 py-2.5 text-xs font-semibold outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            >
              <option value="">Seleccioná un grupo compartido...</option>
              @if (store.openExpenseGroups().length > 0) {
                <optgroup label="Abiertos">
                  @for (g of store.openExpenseGroups(); track g.id) {
                    <option [value]="g.id">{{ g.name }} ({{ g.date }})</option>
                  }
                </optgroup>
              }
              @if (store.settledExpenseGroups().length > 0) {
                <optgroup label="Saldados">
                  @for (g of store.settledExpenseGroups(); track g.id) {
                    <option [value]="g.id">{{ g.name }} ({{ g.date }}) · Saldado</option>
                  }
                </optgroup>
              }
            </select>
          } @else if (targetKind() === 'transaction') {
            <select
              name="targetTx"
              [ngModel]="targetTransactionId()"
              (ngModelChange)="targetTransactionId.set($event)"
              class="w-full rounded-2xl px-3 py-2.5 text-xs font-semibold outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            >
              <option value="">Seleccioná un gasto del libro...</option>
              @for (tx of recentOutTransactions(); track tx.id) {
                <option [value]="tx.id">
                  {{ tx.date }} · {{ tx.description }} ({{ formatMoney(tx.amountMinorUnits, tx.currency) }})
                </option>
              }
            </select>
          } @else {
            <select
              name="targetInst"
              [ngModel]="targetInstallmentId()"
              (ngModelChange)="targetInstallmentId.set($event)"
              class="w-full rounded-2xl px-3 py-2.5 text-xs font-semibold outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            >
              <option value="">Seleccioná una cuota de tarjeta...</option>
              @for (item of installmentOptions(); track item.id) {
                <option [value]="item.id">{{ item.label }}</option>
              }
            </select>
          }
        </div>

        <!-- Origen de la devolución: Nueva vs Existente -->
        @if (sourceMode() === 'existing_in') {
          <div>
            <label class="mb-1 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
              Entrada existente a vincular
            </label>
            <select
              name="existingIn"
              [ngModel]="existingInTxId()"
              (ngModelChange)="onSelectExistingIn($event)"
              class="w-full rounded-2xl px-3 py-2.5 text-xs font-semibold outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            >
              <option value="">Seleccioná una entrada reciente...</option>
              @for (tx of recentInTransactions(); track tx.id) {
                <option [value]="tx.id">
                  {{ tx.date }} · {{ tx.description }} ({{ formatMoney(tx.amountMinorUnits, tx.currency) }})
                </option>
              }
            </select>
          </div>
        }

        <!-- Monto + Moneda -->
        <div class="rounded-2xl p-3.5" style="background: var(--m3-surface-low)">
          <div class="mb-1 flex items-center justify-between">
            <label class="text-[11px] font-semibold uppercase tracking-wide" style="color: var(--m3-on-surface-var)">
              {{ sourceMode() === 'new_in' ? 'Monto devuelto' : 'Monto asignado de esa entrada' }}
            </label>
            @if (sourceMode() === 'new_in') {
              <div class="flex gap-1">
                <button
                  type="button"
                  (click)="currency.set('ARS')"
                  class="rounded-full px-2.5 py-0.5 text-[11px] font-bold border-0 cursor-pointer"
                  [style.background]="currency() === 'ARS' ? 'var(--m3-primary-container)' : 'var(--m3-surface)'"
                  [style.color]="currency() === 'ARS' ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-var)'"
                >
                  ARS
                </button>
                <button
                  type="button"
                  (click)="currency.set('USD')"
                  class="rounded-full px-2.5 py-0.5 text-[11px] font-bold border-0 cursor-pointer"
                  [style.background]="currency() === 'USD' ? 'var(--m3-usd-bg)' : 'var(--m3-surface)'"
                  [style.color]="currency() === 'USD' ? 'var(--m3-usd-fg)' : 'var(--m3-on-surface-var)'"
                >
                  USD
                </button>
              </div>
            }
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
            />
          </div>
        </div>

        <!-- Persona + Detalle de entrada nueva -->
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label class="mb-1 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
              ¿Quién devolvió? (opcional)
            </label>
            <input
              type="text"
              name="person"
              [ngModel]="personName()"
              (ngModelChange)="personName.set($event)"
              placeholder="Ej: Valen, Fede, Pri..."
              class="w-full rounded-2xl px-3.5 py-2.5 text-xs font-medium outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            />
          </div>

          @if (sourceMode() === 'new_in') {
            <div>
              <label class="mb-1 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
                Fecha de cobro
              </label>
              <input
                type="date"
                name="date"
                required
                [ngModel]="date()"
                (ngModelChange)="date.set($event)"
                class="w-full rounded-2xl px-3 py-2.5 text-xs font-medium outline-none"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
              />
            </div>
          }
        </div>

        @if (sourceMode() === 'new_in') {
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label class="mb-1 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
                Descripción del movimiento
              </label>
              <input
                type="text"
                name="desc"
                required
                [ngModel]="description()"
                (ngModelChange)="description.set($event)"
                placeholder="Ej: Parte Valen regalo recibida..."
                class="w-full rounded-2xl px-3.5 py-2.5 text-xs font-medium outline-none"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
              />
            </div>

            <div>
              <label class="mb-1 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
                ¿Dónde entró la plata?
              </label>
              <select
                name="origin"
                [ngModel]="originId()"
                (ngModelChange)="originId.set($event)"
                class="w-full rounded-2xl px-3 py-2.5 text-xs font-semibold outline-none"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
              >
                @for (o of availableOrigins(); track o.id) {
                  <option [value]="o.id">{{ o.name }}</option>
                }
              </select>
            </div>
          </div>
        }

        <button
          type="submit"
          [disabled]="!canSubmit()"
          class="w-full rounded-full py-3.5 text-sm font-bold border-0 cursor-pointer disabled:opacity-40"
          style="background: var(--m3-positive-fg); color: #FFFFFF"
        >
          {{ sourceMode() === 'new_in' ? 'Guardar devolución y vincular' : 'Vincular devolución' }}
        </button>
      </form>
    </div>
  `,
})
export class ReimbursementLinkSheetComponent {
  readonly store = inject(FinanceStoreService);
  private readonly sheetRef = inject(MatBottomSheetRef<ReimbursementLinkSheetComponent>);
  private readonly snack = inject(MatSnackBar);
  private readonly data = inject<ReimbursementLinkSheetData | null>(MAT_BOTTOM_SHEET_DATA, {
    optional: true,
  });

  readonly formatMoney = formatMoney;

  readonly sourceMode = signal<'new_in' | 'existing_in'>('new_in');
  readonly targetKind = signal<'group' | 'transaction' | 'installment'>(
    this.data?.defaultTargetKind ??
      (this.data?.targetTransactionId
        ? 'transaction'
        : this.data?.targetCardInstallmentId
          ? 'installment'
          : 'group'),
  );

  readonly targetGroupId = signal<string>(this.data?.targetGroupId ?? '');
  readonly targetTransactionId = signal<string>(this.data?.targetTransactionId ?? '');
  readonly targetInstallmentId = signal<string>(this.data?.targetCardInstallmentId ?? '');
  readonly existingInTxId = signal<string>('');

  readonly currency = signal<CurrencyCode>(this.data?.suggestedCurrency ?? 'ARS');
  readonly amountInput = signal<number | null>(
    this.data?.suggestedAmountMinorUnits && this.data.suggestedAmountMinorUnits > 0
      ? fromMinorUnits(this.data.suggestedAmountMinorUnits)
      : null,
  );

  parseNullable(val: unknown): number | null {
    return toNullableNumber(val);
  }
  readonly personName = signal<string>('');
  readonly date = signal<string>(todayIso());
  readonly description = signal<string>(this.data?.suggestedDescription ?? 'Devolución');
  readonly originId = signal<string>(
    this.store.digitalOrigins()[0]?.id ?? this.store.activeOrigins()[0]?.id ?? '',
  );

  readonly availableOrigins = computed(() => {
    const list = this.store.activeOrigins();
    return this.currency() === 'USD' ? list.filter((o) => o.kind !== 'cash') : list;
  });

  readonly recentOutTransactions = computed(() =>
    this.store
      .activeTransactions()
      .filter((t) => t.type === 'out')
      .slice(0, 80),
  );

  readonly recentInTransactions = computed(() =>
    this.store
      .activeTransactions()
      .filter((t) => t.type === 'in')
      .slice(0, 80),
  );

  readonly installmentOptions = computed(() => {
    const purchaseMap = new Map(this.store.activeCardPurchases().map((p) => [p.id, p]));
    return this.store
      .activeCardInstallments()
      .filter((inst) => purchaseMap.has(inst.purchaseId))
      .sort(
        (a, b) =>
          b.statementYear - a.statementYear ||
          b.statementMonth - a.statementMonth ||
          a.installmentNumber - b.installmentNumber,
      )
      .slice(0, 80)
      .map((inst) => {
        const p = purchaseMap.get(inst.purchaseId)!;
        return {
          id: inst.id,
          label: `${p.description} (${inst.installmentNumber}/${p.installmentsCount}) · ${String(inst.statementMonth).padStart(2, '0')}/${inst.statementYear} · ${formatMoney(inst.amountMinorUnits, p.currency)}`,
        };
      });
  });

  readonly canSubmit = computed(() => {
    const amt = Number(this.amountInput() ?? 0);
    if (amt <= 0) return false;
    const kind = this.targetKind();
    if (kind === 'group' && !this.targetGroupId()) return false;
    if (kind === 'transaction' && !this.targetTransactionId()) return false;
    if (kind === 'installment' && !this.targetInstallmentId()) return false;

    if (this.sourceMode() === 'new_in') {
      return Boolean(this.description().trim()) && Boolean(this.originId()) && Boolean(this.date());
    }
    return Boolean(this.existingInTxId());
  });

  onSelectExistingIn(txId: string): void {
    this.existingInTxId.set(txId);
    const tx = this.store.activeTransactions().find((t) => t.id === txId);
    if (tx) {
      this.currency.set(tx.currency);
      if (!this.amountInput()) {
        this.amountInput.set(fromMinorUnits(tx.amountMinorUnits));
      }
    }
  }

  async onSubmit(): Promise<void> {
    if (!this.canSubmit()) return;
    const kind = this.targetKind();
    const targetGroupId = kind === 'group' ? this.targetGroupId() : null;
    const targetTransactionId = kind === 'transaction' ? this.targetTransactionId() : null;
    const targetCardInstallmentId = kind === 'installment' ? this.targetInstallmentId() : null;
    const minor = toMinorUnits(Number(this.amountInput() ?? 0));

    if (this.sourceMode() === 'new_in') {
      await this.store.createReimbursementWithTransaction({
        date: this.date(),
        description: this.description(),
        originId: this.originId(),
        currency: this.currency(),
        amountMinorUnits: minor,
        personName: this.personName(),
        targetGroupId,
        targetTransactionId,
        targetCardInstallmentId,
      });
      this.snack.open('Devolución registrada y vinculada', 'OK', { duration: 2400 });
    } else {
      await this.store.linkExistingReimbursement({
        reimbursementTransactionId: this.existingInTxId(),
        allocatedAmountMinorUnits: minor,
        personName: this.personName(),
        targetGroupId,
        targetTransactionId,
        targetCardInstallmentId,
      });
      this.snack.open('Entrada vinculada como devolución', 'OK', { duration: 2400 });
    }
    this.sheetRef.dismiss(true);
  }

  close(): void {
    this.sheetRef.dismiss();
  }
}
