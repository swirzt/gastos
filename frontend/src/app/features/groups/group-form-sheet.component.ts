import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  type ExpenseGroup,
  type ExpenseGroupStatus,
  fromMinorUnits,
  todayIso,
  toMinorUnits,
  toNullableNumber,
} from '../../core/models/finance.models';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import { AppIconComponent } from '../../shared/components/app-icon.component';
import { DecimalInputDirective } from '../../shared/directives/decimal-input.directive';

export interface GroupFormSheetData {
  group?: ExpenseGroup;
}

@Component({
  selector: 'app-group-form-sheet',
  standalone: true,
  imports: [FormsModule, AppIconComponent, DecimalInputDirective],
  template: `
    <div class="px-5 pb-6 pt-3 select-none">
      <div class="mx-auto mb-3 h-1 w-10 rounded-full" style="background: var(--m3-outline)"></div>

      <div class="mb-4 flex items-center justify-between">
        <h2 class="text-base font-bold" style="color: var(--m3-on-surface)">
          {{ isEdit ? 'Editar juntada / grupo' : 'Nueva juntada / grupo' }}
        </h2>
        <div class="flex items-center gap-1">
          @if (isEdit) {
            <button
              type="button"
              (click)="onDelete()"
              class="flex h-9 w-9 items-center justify-center rounded-full border-0 cursor-pointer"
              style="background: var(--m3-negative-bg); color: var(--m3-negative-fg)"
              title="Eliminar grupo"
            >
              <app-icon name="trash" [size]="17" />
            </button>
          }
          <button
            type="button"
            (click)="close()"
            class="flex h-9 w-9 items-center justify-center rounded-full border-0 cursor-pointer"
            style="background: var(--m3-surface-low); color: var(--m3-on-surface-var)"
          >
            <app-icon name="x" [size]="18" />
          </button>
        </div>
      </div>

      <form (ngSubmit)="onSubmit()" class="space-y-4">
        <div>
          <label class="mb-1 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
            Nombre del evento / juntada
          </label>
          <input
            type="text"
            name="name"
            required
            [ngModel]="name()"
            (ngModelChange)="name.set($event)"
            placeholder="Ej: Juntada Padel + Asado, Viaje VGB..."
            class="w-full rounded-2xl px-3.5 py-2.5 text-sm font-medium outline-none"
            style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            autofocus
          />
        </div>

        <div class="grid grid-cols-2 gap-3">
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

          <div>
            <label class="mb-1 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
              Estado
            </label>
            <div class="grid grid-cols-2 gap-1 rounded-full p-1" style="background: var(--m3-surface-low)">
              <button
                type="button"
                (click)="status.set('open')"
                class="rounded-full py-1.5 text-xs font-bold border-0 cursor-pointer"
                [style.background]="status() === 'open' ? 'var(--m3-amber-bg)' : 'transparent'"
                [style.color]="status() === 'open' ? 'var(--m3-amber-fg)' : 'var(--m3-on-surface-var)'"
              >
                Abierto
              </button>
              <button
                type="button"
                (click)="status.set('settled')"
                class="rounded-full py-1.5 text-xs font-bold border-0 cursor-pointer"
                [style.background]="status() === 'settled' ? 'var(--m3-positive-bg)' : 'transparent'"
                [style.color]="status() === 'settled' ? 'var(--m3-positive-fg)' : 'var(--m3-on-surface-var)'"
              >
                Saldado
              </button>
            </div>
          </div>
        </div>

        <div>
          <label class="mb-1 block text-xs font-semibold" style="color: var(--m3-on-surface-var)">
            Monto total esperado a recuperar en ARS (opcional)
          </label>
          <input
            type="text"
            appDecimalInput
            name="expected"
            [ngModel]="expectedInput()"
            (ngModelChange)="expectedInput.set(parseNullable($event))"
            placeholder="Ej: 45000 (aparece en 'Me deben' hasta cobrarse)"
            class="w-full rounded-2xl px-3.5 py-2.5 text-sm font-bold tabular-nums outline-none"
            style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
          />
        </div>

        <input
          type="text"
          name="notes"
          [ngModel]="notes()"
          (ngModelChange)="notes.set($event)"
          placeholder="Nota opcional (ej: participantes, división)..."
          class="w-full rounded-2xl px-3.5 py-2 text-xs outline-none"
          style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
        />

        <button
          type="submit"
          [disabled]="!canSubmit()"
          class="w-full rounded-full py-3.5 text-sm font-bold border-0 cursor-pointer disabled:opacity-40"
          style="background: var(--m3-primary); color: var(--m3-primary-fg)"
        >
          {{ isEdit ? 'Guardar cambios' : 'Crear juntada / grupo' }}
        </button>
      </form>
    </div>
  `,
})
export class GroupFormSheetComponent {
  private readonly store = inject(FinanceStoreService);
  private readonly sheetRef = inject(MatBottomSheetRef<GroupFormSheetComponent>);
  private readonly snack = inject(MatSnackBar);
  private readonly data = inject<GroupFormSheetData | null>(MAT_BOTTOM_SHEET_DATA, {
    optional: true,
  });

  readonly isEdit = Boolean(this.data?.group);
  readonly name = signal<string>(this.data?.group?.name ?? '');
  readonly date = signal<string>(this.data?.group?.date ?? todayIso());
  readonly status = signal<ExpenseGroupStatus>(this.data?.group?.status ?? 'open');
  readonly expectedInput = signal<number | null>(
    this.data?.group?.expectedReimbursementMinorUnits != null &&
      this.data.group.expectedReimbursementMinorUnits > 0
      ? fromMinorUnits(this.data.group.expectedReimbursementMinorUnits)
      : null,
  );
  readonly notes = signal<string>(this.data?.group?.notes ?? '');

  parseNullable(val: unknown): number | null {
    return toNullableNumber(val);
  }

  readonly canSubmit = computed(() => Boolean(this.name().trim()) && Boolean(this.date()));

  async onSubmit(): Promise<void> {
    if (!this.canSubmit()) return;
    const exp = this.expectedInput();
    await this.store.saveExpenseGroup({
      id: this.data?.group?.id,
      name: this.name(),
      date: this.date(),
      status: this.status(),
      expectedReimbursementMinorUnits:
        exp != null && Number(exp) > 0 ? toMinorUnits(Number(exp)) : null,
      notes: this.notes(),
    });
    this.snack.open(this.isEdit ? 'Grupo actualizado' : 'Juntada creada', 'OK', { duration: 2200 });
    this.sheetRef.dismiss(true);
  }

  async onDelete(): Promise<void> {
    const id = this.data?.group?.id;
    if (!id) return;
    await this.store.deleteExpenseGroup(id);
    this.snack.open('Grupo eliminado', 'OK', { duration: 2200 });
    this.sheetRef.dismiss(true);
  }

  close(): void {
    this.sheetRef.dismiss();
  }
}
