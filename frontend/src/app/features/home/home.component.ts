import { Component, computed, inject } from '@angular/core';
import { MatBottomSheet } from '@angular/material/bottom-sheet';
import { RouterLink } from '@angular/router';
import { formatMonthLabel, type Transaction } from '../../core/models/finance.models';
import { ExchangeRateService } from '../../core/services/exchange-rate.service';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import { NumberFormatService } from '../../core/services/number-format.service';
import { PrivacyService } from '../../core/services/privacy.service';
import { AppIconComponent } from '../../shared/components/app-icon.component';
import { MoneyDisplayComponent } from '../../shared/components/money-display.component';
import { TransactionFormSheetComponent } from '../../shared/components/transaction-form-sheet.component';

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [RouterLink, AppIconComponent, MoneyDisplayComponent],
  template: `
    <!-- Desktop Header -->
    <div class="hidden md:flex items-center justify-between mb-6">
      <div>
        <h1 class="text-2xl font-bold tracking-tight">Inicio</h1>
        <p class="text-sm" style="color: var(--m3-on-surface-var)">{{ currentMonthLabel }}</p>
      </div>
      <button
        type="button"
        (click)="privacy.toggle()"
        class="inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold border-0 cursor-pointer"
        style="background: var(--m3-surface); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
      >
        <app-icon [name]="privacy.hidden() ? 'eye-off' : 'eye'" [size]="16" />
        {{ privacy.hidden() ? 'Mostrar montos' : 'Ocultar montos' }}
      </button>
    </div>

    <!-- DINERO ACTUAL: 1. Efectivo -> 2. Digital Pesos -> 3. USD (siempre digital) -->
    <section class="flex flex-col gap-3" aria-label="Dinero actual disponible">
      <!-- 1. EFECTIVO -->
      <div class="hero-card rounded-[24px] p-5" style="background: var(--m3-cash-bg); color: var(--m3-cash-fg)">
        <div class="flex items-center justify-between mb-2">
          <span class="inline-flex items-center gap-2 text-sm font-semibold">
            <app-icon name="cash" [size]="18" />
            Efectivo
          </span>
          <span
            class="rounded-full px-3 py-1 text-[11px] font-semibold"
            style="background: rgba(255, 255, 255, 0.45)"
          >
            Billetera física
          </span>
        </div>
        <div class="hero-money font-bold">
          <app-money [minorUnits]="store.cashBalanceArs()" currency="ARS" />
        </div>
      </div>

      <!-- 2. DIGITAL PESOS -->
      <div class="hero-card rounded-[24px] p-5" style="background: var(--m3-digital-bg); color: var(--m3-digital-fg)">
        <div class="flex items-center justify-between gap-2 mb-2 flex-wrap">
          <span class="inline-flex items-center gap-2 text-sm font-semibold">
            <app-icon name="card" [size]="18" />
            Digital Pesos
          </span>
          <a
            routerLink="/arqueo"
            class="inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold no-underline"
            style="background: rgba(255, 255, 255, 0.5); color: inherit"
          >
            Arqueo
            @if (latestDriftLabel()) {
              <span>· {{ latestDriftLabel() }}</span>
            }
            →
          </a>
        </div>

        <div class="hero-money font-bold">
          <app-money [minorUnits]="store.digitalBalanceArs()" currency="ARS" />
        </div>

        <div
          class="mt-3 pt-3 flex items-center justify-between gap-2 text-xs flex-wrap"
          style="border-top: 1px solid rgba(35, 67, 125, 0.14)"
        >
          <a
            routerLink="/tarjetas"
            class="inline-flex items-center gap-1.5 no-underline"
            style="color: inherit"
          >
            <span>Libre descontando tarjetas</span>
            @if (store.currentMonthCardsPending().pendingArs > 0) {
              <span
                class="rounded-full px-2 py-0.5 text-[10px] font-bold"
                style="background: rgba(255, 255, 255, 0.5)"
              >
                -<app-money [minorUnits]="store.currentMonthCardsPending().pendingArs" currency="ARS" />
              </span>
            }
          </a>
          <span class="font-bold">
            <app-money [minorUnits]="store.freeDigitalBalanceArs()" currency="ARS" />
          </span>
        </div>
      </div>

      <!-- 3. USD (SOLO DIGITAL) -->
      <div class="hero-card rounded-[24px] p-5" style="background: var(--m3-usd-bg); color: var(--m3-usd-fg)">
        <div class="flex items-center justify-between gap-2 mb-2 flex-wrap">
          <span class="inline-flex items-center gap-2 text-sm font-semibold">
            <app-icon name="dollar" [size]="18" />
            USD
          </span>
          <button
            type="button"
            (click)="fx.refresh(true)"
            class="inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold border-0 cursor-pointer"
            style="background: rgba(255, 255, 255, 0.45); color: inherit"
            title="Actualizar cotización"
          >
            @if (dollarRate().sell > 0) {
              <span>{{ dollarRate().label }} $ {{ numberFormat.formatRate(dollarRate().sell) }}</span>
              <span class="opacity-75">· {{ fx.formatAge(dollarRate().fetchedAtUtc) }}</span>
            } @else {
              <span>Cotización USD</span>
            }
          </button>
        </div>

        <div class="hero-money font-bold">
          <app-money [minorUnits]="store.usdBalance()" currency="USD" />
        </div>

        @if (store.currentMonthCardsPending().pendingUsd > 0) {
          <div
            class="mt-3 pt-3 flex items-center justify-between gap-2 text-xs flex-wrap"
            style="border-top: 1px solid rgba(23, 93, 87, 0.14)"
          >
            <a
              routerLink="/tarjetas"
              class="inline-flex items-center gap-1.5 no-underline"
              style="color: inherit"
            >
              <span>Libre descontando tarjetas USD</span>
              <span
                class="rounded-full px-2 py-0.5 text-[10px] font-bold"
                style="background: rgba(255, 255, 255, 0.45)"
              >
                -<app-money [minorUnits]="store.currentMonthCardsPending().pendingUsd" currency="USD" />
              </span>
            </a>
            <span class="font-bold">
              <app-money [minorUnits]="store.freeUsdBalance()" currency="USD" />
            </span>
          </div>
        } @else if (usdEquivArs() !== 0) {
          <div
            class="mt-3 pt-3 flex items-center justify-between text-xs"
            style="border-top: 1px solid rgba(23, 93, 87, 0.14)"
          >
            <span>Referencia pesificada ({{ dollarRate().label }})</span>
            <span class="font-bold">
              <app-money [minorUnits]="usdEquivArs()" currency="ARS" />
            </span>
          </div>
        }
      </div>
    </section>

    <!-- Acceso rápido Fijos pendientes del mes (si hay fijos configurados) -->
    @if (store.currentMonthFixedStatus().total > 0) {
      <a
        routerLink="/fijos"
        class="mt-3 flex items-center justify-between rounded-[20px] px-4 py-3 no-underline transition hover:opacity-90"
        style="background: var(--m3-surface); border: 1px solid var(--m3-outline); color: var(--m3-on-surface)"
      >
        <div class="flex items-center gap-2.5">
          <div
            class="flex h-8 w-8 items-center justify-center rounded-xl"
            [style.background]="store.currentMonthFixedStatus().pending > 0 ? 'var(--m3-amber-bg)' : 'var(--m3-positive-bg)'"
            [style.color]="store.currentMonthFixedStatus().pending > 0 ? 'var(--m3-amber-fg)' : 'var(--m3-positive-fg)'"
          >
            <app-icon name="calendar" [size]="16" />
          </div>
          <div>
            <div class="text-xs font-bold">Fijos de {{ currentMonthLabel }}</div>
            <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
              @if (store.currentMonthFixedStatus().pending > 0) {
                {{ store.currentMonthFixedStatus().pending }} pendiente{{ store.currentMonthFixedStatus().pending === 1 ? '' : 's' }} · {{ store.currentMonthFixedStatus().paid }}/{{ store.currentMonthFixedStatus().total }} pagados
              } @else {
                Todos los fijos del mes al día ({{ store.currentMonthFixedStatus().paid }}/{{ store.currentMonthFixedStatus().total }})
              }
            </div>
          </div>
        </div>
        <span class="text-xs font-bold" style="color: var(--m3-primary)">Ver →</span>
      </a>
    }

    <!-- Resumen del mes actual -->
    <section class="mt-5">
      <div class="mb-2 flex items-center justify-between px-1">
        <h2 class="text-sm font-bold">Resumen de {{ currentMonthLabel }}</h2>
        <a routerLink="/arqueo" class="text-xs font-semibold no-underline" style="color: var(--m3-primary)">
          Hacer arqueo
        </a>
      </div>
      <div class="grid grid-cols-3 gap-2">
        <div class="m3-card kpi-card p-3">
          <div class="text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">Ingresos</div>
          <div class="mt-1 kpi-money font-bold" style="color: var(--m3-positive-fg)">
            <app-money [minorUnits]="monthSummary().inArs" currency="ARS" />
          </div>
        </div>
        <div class="m3-card kpi-card p-3">
          <div class="text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">Salidas</div>
          <div class="mt-1 kpi-money font-bold" style="color: var(--m3-negative-fg)">
            <app-money [minorUnits]="monthSummary().outArs" currency="ARS" />
          </div>
        </div>
        <div class="m3-card kpi-card p-3">
          <div class="text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">Balance</div>
          <div
            class="mt-1 kpi-money font-bold"
            [style.color]="monthSummary().netArs >= 0 ? 'var(--m3-positive-fg)' : 'var(--m3-negative-fg)'"
          >
            <app-money [minorUnits]="monthSummary().netArs" currency="ARS" [showSign]="true" />
          </div>
        </div>
      </div>
    </section>

    <!-- Últimos movimientos -->
    <section class="mt-6">
      <div class="mb-2.5 flex items-center justify-between px-1">
        <h2 class="text-sm font-bold">Últimos movimientos</h2>
        <a routerLink="/movimientos" class="text-xs font-semibold no-underline" style="color: var(--m3-primary)">
          Ver todos →
        </a>
      </div>

      @if (recentTransactions().length === 0) {
        <div class="m3-card p-6 text-center">
          <p class="text-sm font-semibold">Todavía no registraste movimientos</p>
          <p class="mt-1 text-xs" style="color: var(--m3-on-surface-var)">
            Tocá el botón <strong>+</strong> para cargar tu saldo inicial o tu primer gasto.
          </p>
          <button
            type="button"
            (click)="openNew('in')"
            class="mt-4 rounded-full px-4 py-2 text-xs font-bold border-0 cursor-pointer"
            style="background: var(--m3-primary-container); color: var(--m3-on-primary-container)"
          >
            + Cargar saldo inicial
          </button>
        </div>
      } @else {
        <div class="m3-card divide-y" style="border-color: var(--m3-outline)">
          @for (tx of recentTransactions(); track tx.id) {
            <button
              type="button"
              (click)="openEdit(tx)"
              class="flex w-full items-center justify-between gap-3 px-4 py-3 text-left bg-transparent border-0 cursor-pointer hover:opacity-85 transition"
              style="color: var(--m3-on-surface)"
            >
              <div class="flex items-center gap-3 min-w-0">
                <div
                  class="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-xs font-bold"
                  [style.background]="txIconBg(tx)"
                  [style.color]="txIconFg(tx)"
                >
                  <app-icon [name]="txIconName(tx)" [size]="18" />
                </div>
                <div class="min-w-0">
                  <div class="truncate text-sm font-semibold">{{ tx.description }}</div>
                  <div class="text-xs truncate" style="color: var(--m3-on-surface-var)">
                    {{ txSubtitle(tx) }}
                  </div>
                </div>
              </div>
              <div class="text-right shrink-0">
                <div class="text-sm font-bold" [style.color]="txAmountColor(tx)">
                  <app-money
                    [minorUnits]="tx.type === 'out' ? -tx.amountMinorUnits : tx.amountMinorUnits"
                    [currency]="tx.currency"
                    [showSign]="tx.type === 'in'"
                  />
                </div>
                @if (tx.type === 'exchange' && tx.destinationAmountMinorUnits) {
                  <div class="text-[11px] font-semibold" style="color: var(--m3-positive-fg)">
                    +<app-money
                      [minorUnits]="tx.destinationAmountMinorUnits"
                      [currency]="tx.destinationCurrency ?? 'USD'"
                    />
                  </div>
                }
              </div>
            </button>
          }
        </div>
      }
    </section>
  `,
})
export class HomeComponent {
  readonly store = inject(FinanceStoreService);
  readonly fx = inject(ExchangeRateService);
  readonly numberFormat = inject(NumberFormatService);
  readonly privacy = inject(PrivacyService);
  private readonly bottomSheet = inject(MatBottomSheet);

  private readonly now = new Date();
  readonly currentMonthLabel = formatMonthLabel(this.now.getFullYear(), this.now.getMonth() + 1);

  readonly monthSummary = computed(() =>
    this.store.getMonthlySummary(this.now.getFullYear(), this.now.getMonth() + 1),
  );

  readonly recentTransactions = computed(() => this.store.activeTransactions().slice(0, 7));

  readonly dollarRate = computed(() => this.store.effectiveDollarRate());

  readonly usdEquivArs = computed(() => {
    const usdMinor = this.store.usdBalance();
    const sell = this.dollarRate().sell;
    if (!usdMinor || !sell) return 0;
    return Math.round(usdMinor * sell);
  });

  readonly latestDriftLabel = computed(() => {
    const rec = this.store.latestReconciliation();
    if (!rec || rec.isMonthClose) return null;
    if (this.privacy.hidden()) return '••••';
    const drift = rec.actualDigitalMinorUnits - this.store.digitalBalanceArs();
    if (drift === 0) return 'cuadrado';
    const sign = drift > 0 ? '+' : '-';
    const abs = Math.abs(drift) / 100;
    if (abs >= 1000) return `${sign}$${(abs / 1000).toFixed(1)}k FCI`;
    return `${sign}$${abs.toFixed(0)}`;
  });

  openNew(defaultType: 'in' | 'out' = 'out'): void {
    this.bottomSheet.open(TransactionFormSheetComponent, {
      panelClass: 'gastos-bottom-sheet',
      data: { defaultType },
    });
  }

  openEdit(tx: Transaction): void {
    this.bottomSheet.open(TransactionFormSheetComponent, {
      panelClass: 'gastos-bottom-sheet',
      data: { transaction: tx },
    });
  }

  txIconName(tx: Transaction): string {
    if (tx.type === 'in') return 'arrow-down';
    if (tx.type === 'out') return 'arrow-up';
    return 'arrow-left-right';
  }

  txIconBg(tx: Transaction): string {
    if (tx.type === 'in') return 'var(--m3-positive-bg)';
    if (tx.type === 'out') return 'var(--m3-negative-bg)';
    if (tx.type === 'exchange') return 'var(--m3-usd-bg)';
    return 'var(--m3-digital-bg)';
  }

  txIconFg(tx: Transaction): string {
    if (tx.type === 'in') return 'var(--m3-positive-fg)';
    if (tx.type === 'out') return 'var(--m3-negative-fg)';
    if (tx.type === 'exchange') return 'var(--m3-usd-fg)';
    return 'var(--m3-digital-fg)';
  }

  txAmountColor(tx: Transaction): string {
    if (tx.type === 'in') return 'var(--m3-positive-fg)';
    if (tx.type === 'out') return 'var(--m3-negative-fg)';
    return 'var(--m3-on-surface)';
  }

  txSubtitle(tx: Transaction): string {
    const oMap = this.store.originsMap();
    const cMap = this.store.categoriesMap();
    const originName = oMap.get(tx.originId)?.name ?? 'Origen';

    if (tx.type === 'transfer') {
      const destName = tx.destinationOriginId ? oMap.get(tx.destinationOriginId)?.name : '';
      return `Transferencia · ${originName} → ${destName} · ${tx.date}`;
    }
    if (tx.type === 'exchange') {
      return `Cambio USD · ${originName} · ${tx.date}`;
    }
    const catName = tx.categoryId ? cMap.get(tx.categoryId)?.name : 'Sin categoría';
    return `${catName} · ${originName} · ${tx.date}`;
  }
}
