import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ExchangeRateService } from '../../core/services/exchange-rate.service';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import { AppIconComponent } from '../../shared/components/app-icon.component';

@Component({
  selector: 'app-cards-placeholder',
  standalone: true,
  imports: [RouterLink, AppIconComponent],
  template: `
    <div class="space-y-4">
      <div class="hidden md:block">
        <h1 class="text-2xl font-bold tracking-tight">Tarjetas y Cuotas</h1>
        <p class="text-sm" style="color: var(--m3-on-surface-var)">
          Cotización USD automática cada 1h y tarjetas configuradas (gestión completa de cuotas y pago de resumen en Fase 2).
        </p>
      </div>

      <!-- Live USD Rate Banner -->
      <div
        class="rounded-[20px] p-4 flex items-center justify-between gap-3 flex-wrap"
        style="background: var(--m3-usd-bg); color: var(--m3-usd-fg)"
      >
        <div>
          <div class="text-xs font-bold uppercase tracking-wide opacity-80">Cotización USD (API pública · 1h)</div>
          <div class="text-lg font-bold mt-0.5 tabular-nums">
            @if (store.effectiveDollarRate().sell > 0) {
              {{ store.effectiveDollarRate().label }}: $ {{ store.effectiveDollarRate().sell.toLocaleString('es-AR') }}
            } @else {
              Cargando cotización...
            }
          </div>
          <div class="text-[11px] opacity-80">
            Actualizado {{ fx.formatAge(store.effectiveDollarRate().fetchedAtUtc) }}
            @if (fx.lastError()) {
              · {{ fx.lastError() }}
            }
          </div>
        </div>
        <button
          type="button"
          (click)="fx.refresh(true)"
          class="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold border-0 cursor-pointer"
          style="background: rgba(255,255,255,0.55); color: inherit"
        >
          <app-icon name="refresh" [size]="14" />
          Refrescar
        </button>
      </div>

      <!-- Configured Cards -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        @for (card of store.activeCreditCards(); track card.id) {
          <div class="m3-card p-4 space-y-2">
            <div class="flex items-center justify-between">
              <div class="flex items-center gap-2.5">
                <span class="h-3.5 w-3.5 rounded-full" [style.background]="card.color"></span>
                <span class="text-sm font-bold">{{ card.name }}</span>
              </div>
              <span
                class="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface-var)"
              >
                Vence día {{ card.dueDay }}
              </span>
            </div>
            <div class="text-xs" style="color: var(--m3-on-surface-var)">
              Cierre habitual día {{ card.closingDay }} · ARS / USD
            </div>
          </div>
        }
      </div>

      <div class="m3-card p-5 space-y-2">
        <div class="text-sm font-bold">Próximo paso: Fase 2 — Cuotas y Resúmenes</div>
        <p class="text-xs leading-relaxed" style="color: var(--m3-on-surface-var)">
          Acá vas a cargar compras en 1 pago o N cuotas (ARS/USD), ver la proyección mes a mes pesificada con el dólar de arriba,
          descontar el resumen pendiente de tu Digital Pesos en el Inicio y liquidar todo con <strong>Pagar Resumen</strong>.
        </p>
        <a
          routerLink="/configuracion"
          class="inline-block pt-1 text-xs font-bold no-underline"
          style="color: var(--m3-primary)"
        >
          Administrar tarjetas en Configuración →
        </a>
      </div>
    </div>
  `,
})
export class CardsPlaceholderComponent {
  readonly store = inject(FinanceStoreService);
  readonly fx = inject(ExchangeRateService);
}
