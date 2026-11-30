import { Component } from '@angular/core';
import { AppIconComponent } from '../../shared/components/app-icon.component';

@Component({
  selector: 'app-fixed-placeholder',
  standalone: true,
  imports: [AppIconComponent],
  template: `
    <div class="space-y-4">
      <div class="hidden md:block">
        <h1 class="text-2xl font-bold tracking-tight">Fijos Mensuales y Anuales</h1>
        <p class="text-sm" style="color: var(--m3-on-surface-var)">
          Reemplazo de Fijos Mensuales 2026 con pagos directos y débitos en tarjeta.
        </p>
      </div>

      <div class="m3-card p-6 space-y-3">
        <div
          class="flex h-11 w-11 items-center justify-center rounded-2xl"
          style="background: var(--m3-amber-bg); color: var(--m3-amber-fg)"
        >
          <app-icon name="calendar" [size]="22" />
        </div>
        <h2 class="text-base font-bold">Módulo de Fijos — Fase 2</h2>
        <p class="text-xs leading-relaxed" style="color: var(--m3-on-surface-var)">
          Se implementará junto con Tarjetas de Crédito para unificar ambos flujos:
        </p>
        <ul class="list-disc pl-5 text-xs space-y-1.5" style="color: var(--m3-on-surface-var)">
          <li>Checklist del mes en móvil y grilla anual de 12 meses en desktop (Pagado / Pendiente / N/A).</li>
          <li>Fijos de <strong>pago directo</strong> (Alquiler, Expensas, Monotributo) que crean el movimiento al marcarse pagados.</li>
          <li>Fijos con <strong>débito en tarjeta</strong> (Seguro Auto, Max, Prime, Claude, ChatGPT+) que se suman al resumen y se pagan todos juntos.</li>
          <li>Gastos anuales (ARBA, Aguas, Tasas) y cálculo automático de variación % mensual.</li>
        </ul>
      </div>
    </div>
  `,
})
export class FixedPlaceholderComponent {}
