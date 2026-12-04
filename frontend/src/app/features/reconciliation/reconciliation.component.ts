import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatSnackBar } from '@angular/material/snack-bar';
import { RouterLink } from '@angular/router';
import {
  firstDayOfNextMonth,
  fromMinorUnits,
  type OriginKind,
  PASTEL_SWATCHES,
  type ReconciliationItem,
  todayIso,
  toMinorUnits,
  toNullableNumber,
} from '../../core/models/finance.models';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import { AppIconComponent } from '../../shared/components/app-icon.component';
import { MoneyDisplayComponent } from '../../shared/components/money-display.component';
import { DecimalInputDirective } from '../../shared/directives/decimal-input.directive';

@Component({
  selector: 'app-reconciliation',
  standalone: true,
  imports: [FormsModule, RouterLink, AppIconComponent, MoneyDisplayComponent, DecimalInputDirective],
  template: `
    <div class="space-y-5">
      <div class="hidden md:block">
        <h1 class="text-2xl font-bold tracking-tight">Arqueo & Cierre FCI</h1>
        <p class="text-sm" style="color: var(--m3-on-surface-var)">
          Cargá el saldo real de cada billetera digital para ver tu rendimiento FCI acumulado o detectar gastos sin anotar.
        </p>
      </div>

      <!-- Drift Summary Banner -->
      <div
        class="rounded-[24px] p-5"
        [style.background]="driftMinorUnits() >= 0 ? 'var(--m3-positive-bg)' : 'var(--m3-negative-bg)'"
        [style.color]="driftMinorUnits() >= 0 ? 'var(--m3-positive-fg)' : 'var(--m3-negative-fg)'"
      >
        <div class="flex items-center justify-between mb-1">
          <span class="text-xs font-bold uppercase tracking-wide">
            {{ driftMinorUnits() >= 0 ? 'Diferencia a favor (FCI / rendimiento)' : 'Diferencia en contra (posible gasto faltante)' }}
          </span>
          <app-icon name="scale" [size]="18" />
        </div>
        <div class="text-3xl font-bold">
          <app-money [minorUnits]="driftMinorUnits()" currency="ARS" [showSign]="true" />
        </div>
        <div class="mt-3 pt-3 grid grid-cols-2 gap-3 text-xs" style="border-top: 1px solid rgba(0,0,0,0.08)">
          <div>
            <div class="opacity-80">Digital esperado (libro)</div>
            <div class="font-bold text-sm mt-0.5">
              <app-money [minorUnits]="store.digitalBalanceArs()" currency="ARS" />
            </div>
          </div>
          <div>
            <div class="opacity-80">Total real en billeteras</div>
            <div class="font-bold text-sm mt-0.5">
              <app-money [minorUnits]="actualTotalMinorUnits()" currency="ARS" />
            </div>
          </div>
        </div>
      </div>

      <!-- Wallet Inputs -->
      <div class="m3-card p-4 space-y-3">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-2 flex-wrap">
            <h2 class="text-sm font-bold">Saldos reales por billetera</h2>
            <button
              type="button"
              (click)="addingWallet.set(!addingWallet())"
              class="rounded-full px-2.5 py-1 text-[11px] font-bold border-0 cursor-pointer"
              style="background: var(--m3-primary-container); color: var(--m3-on-primary-container)"
            >
              {{ addingWallet() ? 'Cancelar' : '+ Agregar billetera' }}
            </button>
            <a
              routerLink="/configuracion"
              [queryParams]="{ tab: 'origins' }"
              class="text-[11px] font-semibold no-underline"
              style="color: var(--m3-primary)"
            >
              Gestionar →
            </a>
          </div>
          <input
            type="date"
            [ngModel]="date()"
            (ngModelChange)="date.set($event)"
            class="rounded-xl px-2.5 py-1.5 text-xs font-semibold outline-none"
            style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
          />
        </div>

        @if (addingWallet()) {
          <div
            class="rounded-2xl p-3 space-y-2.5"
            style="background: var(--m3-surface-low); border: 1px solid var(--m3-outline)"
          >
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                [ngModel]="newWalletName()"
                (ngModelChange)="newWalletName.set($event)"
                placeholder="Ej: Ualá, Naranja X, Brubank, Galicia..."
                class="sm:col-span-2 rounded-xl px-3 py-2 text-xs font-medium outline-none"
                style="background: var(--m3-surface); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
              />
              <select
                [ngModel]="newWalletKind()"
                (ngModelChange)="newWalletKind.set($event)"
                class="rounded-xl px-2.5 py-2 text-xs font-semibold outline-none"
                style="background: var(--m3-surface); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
              >
                <option value="digital">Billetera digital</option>
                <option value="bank">Banco</option>
              </select>
            </div>
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <label class="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  [ngModel]="newWalletUsd()"
                  (ngModelChange)="newWalletUsd.set($event)"
                />
                Soporta USD
              </label>
              <button
                type="button"
                (click)="createQuickWallet()"
                [disabled]="!newWalletName().trim()"
                class="rounded-full px-3.5 py-1.5 text-xs font-bold border-0 cursor-pointer disabled:opacity-40"
                style="background: var(--m3-primary); color: var(--m3-primary-fg)"
              >
                Guardar billetera
              </button>
            </div>
          </div>
        }

        <div class="space-y-2.5">
          @for (origin of store.reconciliationOrigins(); track origin.id) {
            <div
              class="flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5"
              style="background: var(--m3-surface-low)"
            >
              <div class="flex items-center gap-2.5 min-w-0">
                <span class="h-3 w-3 rounded-full shrink-0" [style.background]="origin.color"></span>
                <span class="text-sm font-semibold truncate">{{ origin.name }}</span>
              </div>
              <div class="flex items-center gap-1.5 w-40">
                <span class="text-xs font-bold" style="color: var(--m3-on-surface-var)">$</span>
                <input
                  type="text"
                  appDecimalInput
                  [allowNegative]="true"
                  [ngModel]="walletValues()[origin.id] ?? null"
                  (ngModelChange)="setWalletValue(origin.id, $event)"
                  placeholder="0,00"
                  class="w-full rounded-xl px-2.5 py-1.5 text-right text-sm font-bold tabular-nums outline-none"
                  style="background: var(--m3-surface); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
                />
              </div>
            </div>
          }
        </div>

        <!-- Actions -->
        <div class="pt-2 space-y-2.5">
          <button
            type="button"
            (click)="saveSnapshot(false)"
            class="w-full rounded-full py-3 text-sm font-bold border-0 cursor-pointer"
            style="background: var(--m3-primary-container); color: var(--m3-on-primary-container)"
          >
            Guardar arqueo actual
          </button>

          <!-- Month Close Box -->
          <div class="rounded-2xl p-3.5 space-y-2.5" style="background: var(--m3-surface-low)">
            <div class="text-xs font-bold">Cierre de mes (balancear libro con Ganancias FCI)</div>
            <p class="text-[11px] leading-relaxed" style="color: var(--m3-on-surface-var)">
              Registra la diferencia actual como movimiento <strong>Ganancias FCI</strong> con fecha
              <strong>{{ nextMonthDate() }}</strong> en la billetera que elijas para arrancar el mes siguiente balanceado.
            </p>
            <div class="flex flex-col sm:flex-row gap-2">
              <select
                [ngModel]="fciOriginId()"
                (ngModelChange)="fciOriginId.set($event)"
                class="flex-1 rounded-xl px-3 py-2 text-xs font-semibold outline-none"
                style="background: var(--m3-surface); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
              >
                @for (o of store.digitalOrigins(); track o.id) {
                  <option [value]="o.id">Acreditar en: {{ o.name }}</option>
                }
              </select>
              <button
                type="button"
                (click)="saveSnapshot(true)"
                [disabled]="driftMinorUnits() === 0"
                class="rounded-full px-4 py-2 text-xs font-bold border-0 cursor-pointer disabled:opacity-40"
                style="background: var(--m3-primary); color: var(--m3-primary-fg)"
              >
                Cerrar mes y crear FCI
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- History -->
      @if (history().length > 0) {
        <div>
          <h2 class="mb-2 px-1 text-sm font-bold">Historial de arqueos</h2>
          <div class="m3-card divide-y" style="border-color: var(--m3-outline)">
            @for (rec of history(); track rec.id) {
              <div class="flex items-center justify-between px-4 py-3 text-xs">
                <div>
                  <div class="font-bold text-sm">
                    {{ rec.date }}
                    @if (rec.isMonthClose) {
                      <span
                        class="ml-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold"
                        style="background: var(--m3-lavender-bg); color: var(--m3-lavender-fg)"
                      >
                        Cierre FCI
                      </span>
                    }
                  </div>
                  <div style="color: var(--m3-on-surface-var)">
                    Real: <app-money [minorUnits]="rec.actualDigitalMinorUnits" currency="ARS" /> ·
                    Esperado: <app-money [minorUnits]="rec.expectedDigitalMinorUnits" currency="ARS" />
                  </div>
                </div>
                <div
                  class="text-sm font-bold"
                  [style.color]="rec.driftMinorUnits >= 0 ? 'var(--m3-positive-fg)' : 'var(--m3-negative-fg)'"
                >
                  <app-money [minorUnits]="rec.driftMinorUnits" currency="ARS" [showSign]="true" />
                </div>
              </div>
            }
          </div>
        </div>
      }
    </div>
  `,
})
export class ReconciliationComponent {
  readonly store = inject(FinanceStoreService);
  private readonly snack = inject(MatSnackBar);

  readonly date = signal(todayIso());
  readonly walletValues = signal<Record<string, number | null>>({});
  readonly fciOriginId = signal<string>('');
  readonly addingWallet = signal(false);
  readonly newWalletName = signal('');
  readonly newWalletKind = signal<OriginKind>('digital');
  readonly newWalletUsd = signal(false);

  private initialized = false;

  constructor() {
    effect(() => {
      const origins = this.store.reconciliationOrigins();
      const latest = this.store.latestReconciliation();
      const prefs = this.store.preferences();

      if (!this.fciOriginId() && (prefs.defaultFciOriginId || origins[0]?.id)) {
        this.fciOriginId.set(prefs.defaultFciOriginId ?? origins[0]?.id ?? '');
      }

      if (!this.initialized && origins.length > 0) {
        const initial: Record<string, number | null> = {};
        for (const o of origins) {
          const prev = latest?.items.find((i) => i.originId === o.id);
          initial[o.id] =
            prev && prev.actualAmountMinorUnits !== 0
              ? fromMinorUnits(prev.actualAmountMinorUnits)
              : null;
        }
        this.walletValues.set(initial);
        this.initialized = true;
      }
    });
  }

  readonly actualTotalMinorUnits = computed(() => {
    const vals = this.walletValues();
    let total = 0;
    for (const o of this.store.reconciliationOrigins()) {
      total += toMinorUnits(Number(vals[o.id] ?? 0));
    }
    return total;
  });

  readonly driftMinorUnits = computed(
    () => this.actualTotalMinorUnits() - this.store.digitalBalanceArs(),
  );

  readonly nextMonthDate = computed(() => firstDayOfNextMonth(this.date()));

  readonly history = computed(() =>
    this.store
      .reconciliations()
      .filter((r) => !r.deletedAtUtc)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAtUtc.localeCompare(a.createdAtUtc))
      .slice(0, 12),
  );

  setWalletValue(originId: string, raw: number | string | null): void {
    const parsed = toNullableNumber(raw);
    this.walletValues.update((prev) => ({
      ...prev,
      [originId]: parsed,
    }));
  }

  async createQuickWallet(): Promise<void> {
    const name = this.newWalletName().trim();
    if (!name) return;
    const color =
      PASTEL_SWATCHES[this.store.origins().length % PASTEL_SWATCHES.length];
    const created = await this.store.saveOrigin({
      name,
      kind: this.newWalletKind(),
      supportsArs: true,
      supportsUsd: this.newWalletUsd(),
      includeInReconciliation: true,
      color,
    });
    this.walletValues.update((prev) => ({ ...prev, [created.id]: null }));
    this.newWalletName.set('');
    this.newWalletUsd.set(false);
    this.addingWallet.set(false);
    this.snack.open(`Billetera "${created.name}" agregada`, 'OK', { duration: 2000 });
  }

  async saveSnapshot(isMonthClose: boolean): Promise<void> {
    const vals = this.walletValues();
    const items: ReconciliationItem[] = this.store.reconciliationOrigins().map((o) => ({
      originId: o.id,
      actualAmountMinorUnits: toMinorUnits(Number(vals[o.id] ?? 0)),
    }));

    const { fciTransaction } = await this.store.saveReconciliation(
      this.date(),
      items,
      isMonthClose,
      this.fciOriginId() || null,
    );

    if (isMonthClose && fciTransaction) {
      this.snack.open(`Cierre guardado · Se creó "${fciTransaction.description}" para el ${fciTransaction.date}`, 'OK', {
        duration: 3800,
      });
    } else {
      this.snack.open('Arqueo guardado localmente', 'OK', { duration: 2200 });
    }
  }
}
