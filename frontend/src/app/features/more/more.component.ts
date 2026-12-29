import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { APP_BUILD_INFO, formatBuildLabel } from '../../core/version';
import { AppIconComponent } from '../../shared/components/app-icon.component';

@Component({
  selector: 'app-more',
  standalone: true,
  imports: [RouterLink, AppIconComponent],
  template: `
    <div class="grid grid-cols-2 gap-3">
      <a
        routerLink="/arqueo"
        class="m3-card p-4 block no-underline transition active:scale-[0.98]"
        style="color: var(--m3-on-surface)"
      >
        <div
          class="mb-3 flex h-10 w-10 items-center justify-center rounded-2xl"
          style="background: var(--m3-positive-bg); color: var(--m3-positive-fg)"
        >
          <app-icon name="scale" [size]="20" />
        </div>
        <div class="text-sm font-bold">Arqueo & FCI</div>
        <p class="mt-1 text-xs leading-snug" style="color: var(--m3-on-surface-var)">
          Saldos por billetera y cierre mensual de Ganancias FCI.
        </p>
      </a>

      <a
        routerLink="/configuracion"
        class="m3-card p-4 block no-underline transition active:scale-[0.98]"
        style="color: var(--m3-on-surface)"
      >
        <div
          class="mb-3 flex h-10 w-10 items-center justify-center rounded-2xl"
          style="background: var(--m3-amber-bg); color: var(--m3-amber-fg)"
        >
          <app-icon name="settings" [size]="20" />
        </div>
        <div class="text-sm font-bold">Configuración</div>
        <p class="mt-1 text-xs leading-snug" style="color: var(--m3-on-surface-var)">
          Categorías, billeteras, tarjetas, dólar API y backup JSON.
        </p>
      </a>

      <a
        routerLink="/compartidos"
        class="m3-card p-4 block no-underline transition active:scale-[0.98]"
        style="color: var(--m3-on-surface)"
      >
        <div
          class="mb-3 flex h-10 w-10 items-center justify-center rounded-2xl"
          style="background: var(--m3-lavender-bg); color: var(--m3-lavender-fg)"
        >
          <app-icon name="users" [size]="20" />
        </div>
        <div class="text-sm font-bold">Compartidos & Me deben</div>
        <p class="mt-1 text-xs leading-snug" style="color: var(--m3-on-surface-var)">
          Gastos compartidos, devoluciones linkeadas y costo neto real.
        </p>
      </a>

      <a
        routerLink="/estadisticas"
        class="m3-card p-4 block no-underline transition active:scale-[0.98]"
        style="color: var(--m3-on-surface)"
      >
        <div
          class="mb-3 flex h-10 w-10 items-center justify-center rounded-2xl"
          style="background: var(--m3-digital-bg); color: var(--m3-digital-fg)"
        >
          <app-icon name="chart" [size]="20" />
        </div>
        <div class="text-sm font-bold">Estadísticas</div>
        <p class="mt-1 text-xs leading-snug" style="color: var(--m3-on-surface-var)">
          Categorías Bruto vs. Neto, tasa de ahorro y evolución histórica.
        </p>
      </a>
    </div>

    <div class="mt-5 text-center">
      <a
        routerLink="/configuracion"
        [queryParams]="{ tab: 'general' }"
        class="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold no-underline"
        style="background: var(--m3-surface); color: var(--m3-on-surface-var); border: 1px solid var(--m3-outline)"
      >
        <span>Gastos · {{ versionLabel }}</span>
        <span class="opacity-70">· DB v{{ dbVersion }}</span>
      </a>
    </div>
  `,
})
export class MoreComponent {
  readonly versionLabel = formatBuildLabel(APP_BUILD_INFO);
  readonly dbVersion = APP_BUILD_INFO.dbSchemaVersion;
}
