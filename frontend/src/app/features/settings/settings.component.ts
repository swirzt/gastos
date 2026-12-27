import { Component, computed, effect, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { SwUpdate } from '@angular/service-worker';
import {
  type CategoryFlow,
  type DecimalSeparator,
  type ExchangeRateType,
  getCardArsTaxRatePct,
  type NumberFormatConfig,
  type OriginKind,
  PASTEL_SWATCHES,
  type ThemeMode,
  type ThousandsSeparator,
  toNullableNumber,
} from '../../core/models/finance.models';
import { ExchangeRateService } from '../../core/services/exchange-rate.service';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import {
  NUMBER_CULTURE_PRESETS,
  NumberFormatService,
} from '../../core/services/number-format.service';
import { type ServerHealthInfo, SyncService } from '../../core/services/sync.service';
import { ThemeService } from '../../core/services/theme.service';
import { buildTransactionsCsv } from '../../core/utils/csv-export';
import { APP_BUILD_INFO, formatBuildLabel } from '../../core/version';
import { AppIconComponent } from '../../shared/components/app-icon.component';
import { TurnstileWidgetComponent } from '../../shared/components/turnstile-widget.component';
import { DecimalInputDirective } from '../../shared/directives/decimal-input.directive';

type SettingsTab = 'categories' | 'origins' | 'cards' | 'general';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    AppIconComponent,
    DecimalInputDirective,
    TurnstileWidgetComponent,
  ],
  template: `
    <div class="space-y-4">
      <div class="hidden md:block">
        <h1 class="text-2xl font-bold tracking-tight">Configuración</h1>
        <p class="text-sm" style="color: var(--m3-on-surface-var)">
          Personalizá tus categorías, billeteras, tarjetas, cotización de dólar y backups.
        </p>
      </div>

      <!-- Segmented Tabs -->
      <div class="grid grid-cols-4 gap-1 rounded-full p-1" style="background: var(--m3-surface); border: 1px solid var(--m3-outline)">
        @for (t of tabs; track t.id) {
          <button
            type="button"
            (click)="selectTab(t.id)"
            class="rounded-full py-2 text-xs font-bold border-0 cursor-pointer transition"
            [style.background]="activeTab() === t.id ? 'var(--m3-primary-container)' : 'transparent'"
            [style.color]="activeTab() === t.id ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-var)'"
          >
            {{ t.label }}
          </button>
        }
      </div>

      <!-- TAB 1: CATEGORIES -->
      @if (activeTab() === 'categories') {
        <div class="m3-card p-4 space-y-3">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-bold">
              {{ editingCatId() ? 'Editar categoría' : 'Nueva categoría' }}
            </h2>
            @if (editingCatId()) {
              <button
                type="button"
                (click)="cancelEditCategory()"
                class="text-xs font-semibold bg-transparent border-0 cursor-pointer"
                style="color: var(--m3-on-surface-var)"
              >
                Cancelar
              </button>
            }
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              [ngModel]="newCatName()"
              (ngModelChange)="newCatName.set($event)"
              placeholder="Ej: Salud, Suscripciones..."
              class="sm:col-span-2 rounded-2xl px-3.5 py-2 text-sm outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            />
            <select
              [ngModel]="newCatFlow()"
              (ngModelChange)="newCatFlow.set($event)"
              class="rounded-2xl px-3 py-2 text-sm font-semibold outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            >
              <option value="out">Egreso</option>
              <option value="in">Ingreso</option>
              <option value="both">Ambos</option>
            </select>
          </div>
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex gap-1.5 flex-wrap">
              @for (c of swatches; track c) {
                <button
                  type="button"
                  (click)="newCatColor.set(c)"
                  class="h-6 w-6 rounded-full border-0 cursor-pointer"
                  [style.background]="c"
                  [style.outline]="newCatColor() === c ? '2px solid var(--m3-on-surface)' : 'none'"
                  [style.outlineOffset]="'2px'"
                ></button>
              }
            </div>
            <button
              type="button"
              (click)="addCategory()"
              [disabled]="!newCatName().trim()"
              class="rounded-full px-4 py-2 text-xs font-bold border-0 cursor-pointer disabled:opacity-40"
              style="background: var(--m3-primary); color: var(--m3-primary-fg)"
            >
              {{ editingCatId() ? 'Guardar cambios' : '+ Agregar' }}
            </button>
          </div>
        </div>

        <div class="m3-card divide-y" style="border-color: var(--m3-outline)">
          @for (cat of visibleCategories(); track cat.id) {
            <div class="flex items-center justify-between gap-2 px-4 py-3">
              <div class="flex items-center gap-3 min-w-0">
                <span class="h-3.5 w-3.5 rounded-full shrink-0" [style.background]="cat.color"></span>
                <div class="min-w-0">
                  <div class="text-sm font-semibold truncate" [class.line-through]="cat.archived" [class.opacity-50]="cat.archived">
                    {{ cat.name }}
                  </div>
                  <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
                    {{ cat.defaultFlow === 'in' ? 'Ingreso' : cat.defaultFlow === 'out' ? 'Egreso' : 'Ambos' }}
                  </div>
                </div>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  (click)="startEditCategory(cat.id)"
                  class="rounded-full px-3 py-1 text-xs font-semibold border-0 cursor-pointer"
                  style="background: var(--m3-primary-container); color: var(--m3-on-primary-container)"
                >
                  Editar
                </button>
                <button
                  type="button"
                  (click)="store.toggleArchiveCategory(cat.id)"
                  class="rounded-full px-3 py-1 text-xs font-semibold border-0 cursor-pointer"
                  style="background: var(--m3-surface-low); color: var(--m3-on-surface-var)"
                >
                  {{ cat.archived ? 'Restaurar' : 'Archivar' }}
                </button>
              </div>
            </div>
          }
        </div>
      }

      <!-- TAB 2: BILLETERAS / ORÍGENES -->
      @if (activeTab() === 'origins') {
        <div class="m3-card p-4 space-y-3">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-bold">
              {{ editingOriginId() ? 'Editar billetera / cuenta' : 'Nueva billetera / cuenta' }}
            </h2>
            @if (editingOriginId()) {
              <button
                type="button"
                (click)="cancelEditOrigin()"
                class="text-xs font-semibold bg-transparent border-0 cursor-pointer"
                style="color: var(--m3-on-surface-var)"
              >
                Cancelar
              </button>
            }
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              [ngModel]="newOriginName()"
              (ngModelChange)="newOriginName.set($event)"
              placeholder="Ej: MercadoPago, Ualá, Brubank, Galicia..."
              class="sm:col-span-2 rounded-2xl px-3.5 py-2 text-sm outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            />
            <select
              [ngModel]="newOriginKind()"
              (ngModelChange)="newOriginKind.set($event)"
              class="rounded-2xl px-3 py-2 text-sm font-semibold outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            >
              <option value="digital">Billetera digital</option>
              <option value="bank">Banco</option>
              <option value="cash">Efectivo</option>
            </select>
          </div>

          @if (newOriginKind() !== 'cash') {
            <div class="flex flex-wrap gap-4 text-xs font-semibold">
              <label class="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  [ngModel]="newOriginUsd()"
                  (ngModelChange)="newOriginUsd.set($event)"
                />
                Soporta USD
              </label>
              <label class="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  [ngModel]="newOriginReconcile()"
                  (ngModelChange)="newOriginReconcile.set($event)"
                />
                Incluir en Arqueo mensual
              </label>
            </div>
          }

          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex gap-1.5 flex-wrap">
              @for (c of swatches; track c) {
                <button
                  type="button"
                  (click)="newOriginColor.set(c)"
                  class="h-6 w-6 rounded-full border-0 cursor-pointer"
                  [style.background]="c"
                  [style.outline]="newOriginColor() === c ? '2px solid var(--m3-on-surface)' : 'none'"
                  [style.outlineOffset]="'2px'"
                ></button>
              }
            </div>
            <button
              type="button"
              (click)="addOrigin()"
              [disabled]="!newOriginName().trim()"
              class="rounded-full px-4 py-2 text-xs font-bold border-0 cursor-pointer disabled:opacity-40"
              style="background: var(--m3-primary); color: var(--m3-primary-fg)"
            >
              {{ editingOriginId() ? 'Guardar cambios' : '+ Agregar' }}
            </button>
          </div>
        </div>

        <div class="m3-card divide-y" style="border-color: var(--m3-outline)">
          @for (o of visibleOrigins(); track o.id) {
            <div class="flex items-center justify-between px-4 py-3 gap-2">
              <div class="flex items-center gap-3 min-w-0">
                <span class="h-3.5 w-3.5 rounded-full shrink-0" [style.background]="o.color"></span>
                <div class="min-w-0">
                  <div class="text-sm font-semibold truncate" [class.line-through]="o.archived" [class.opacity-50]="o.archived">
                    {{ o.name }}
                  </div>
                  <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
                    {{ o.kind === 'cash' ? 'Efectivo' : o.kind === 'bank' ? 'Banco' : 'Billetera' }}
                    · ARS{{ o.supportsUsd ? ' / USD' : '' }}
                    {{ o.includeInReconciliation ? '· En arqueo' : '' }}
                  </div>
                </div>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  (click)="startEditOrigin(o.id)"
                  class="rounded-full px-3 py-1 text-xs font-semibold border-0 cursor-pointer"
                  style="background: var(--m3-primary-container); color: var(--m3-on-primary-container)"
                >
                  Editar
                </button>
                <button
                  type="button"
                  (click)="store.toggleArchiveOrigin(o.id)"
                  class="rounded-full px-3 py-1 text-xs font-semibold border-0 cursor-pointer"
                  style="background: var(--m3-surface-low); color: var(--m3-on-surface-var)"
                >
                  {{ o.archived ? 'Restaurar' : 'Archivar' }}
                </button>
              </div>
            </div>
          }
        </div>
      }

      <!-- TAB 3: CREDIT CARDS -->
      @if (activeTab() === 'cards') {
        <div class="m3-card p-4 space-y-3">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-bold">
              {{ editingCardId() ? 'Editar tarjeta de crédito' : 'Nueva tarjeta de crédito' }}
            </h2>
            @if (editingCardId()) {
              <button
                type="button"
                (click)="cancelEditCard()"
                class="text-xs font-semibold bg-transparent border-0 cursor-pointer"
                style="color: var(--m3-on-surface-var)"
              >
                Cancelar
              </button>
            }
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
            <input
              type="text"
              [ngModel]="newCardName()"
              (ngModelChange)="newCardName.set($event)"
              placeholder="Ej: Visa Galicia"
              class="sm:col-span-2 rounded-2xl px-3.5 py-2 text-sm outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            />
            <div>
              <label class="mb-0.5 block text-[10px] font-semibold" style="color: var(--m3-on-surface-var)">
                Cierre habitual (día)
              </label>
              <input
                type="number"
                min="1"
                max="31"
                [ngModel]="newCardClosing()"
                (ngModelChange)="newCardClosing.set(parseNullable($event))"
                placeholder="28"
                class="w-full rounded-2xl px-3 py-2 text-sm outline-none"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
              />
            </div>
            <div>
              <label class="mb-0.5 block text-[10px] font-semibold" style="color: var(--m3-on-surface-var)">
                Vencimiento habitual
              </label>
              <input
                type="number"
                min="1"
                max="31"
                [ngModel]="newCardDue()"
                (ngModelChange)="newCardDue.set(parseNullable($event))"
                placeholder="10"
                class="w-full rounded-2xl px-3 py-2 text-sm outline-none"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
              />
            </div>
            <div>
              <label class="mb-0.5 block text-[10px] font-semibold" style="color: var(--m3-on-surface-var)">
                Impuesto ARS (%)
              </label>
              <input
                type="text"
                appDecimalInput
                [ngModel]="newCardTaxRatePct()"
                (ngModelChange)="newCardTaxRatePct.set(parseNullable($event))"
                placeholder="1"
                class="w-full rounded-2xl px-3 py-2 text-sm outline-none"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
              />
            </div>
          </div>
          <div class="flex items-center justify-between">
            <div class="flex gap-1.5 flex-wrap">
              @for (c of swatches; track c) {
                <button
                  type="button"
                  (click)="newCardColor.set(c)"
                  class="h-6 w-6 rounded-full border-0 cursor-pointer"
                  [style.background]="c"
                  [style.outline]="newCardColor() === c ? '2px solid var(--m3-on-surface)' : 'none'"
                  [style.outlineOffset]="'2px'"
                ></button>
              }
            </div>
            <button
              type="button"
              (click)="addCard()"
              [disabled]="!newCardName().trim()"
              class="rounded-full px-4 py-2 text-xs font-bold border-0 cursor-pointer disabled:opacity-40"
              style="background: var(--m3-primary); color: var(--m3-primary-fg)"
            >
              {{ editingCardId() ? 'Guardar cambios' : '+ Agregar' }}
            </button>
          </div>
        </div>

        <div class="m3-card divide-y" style="border-color: var(--m3-outline)">
          @for (card of visibleCards(); track card.id) {
            <div class="flex items-center justify-between gap-2 px-4 py-3">
              <div class="flex items-center gap-3 min-w-0">
                <span class="h-3.5 w-3.5 rounded-full shrink-0" [style.background]="card.color"></span>
                <div class="min-w-0">
                  <div class="text-sm font-semibold truncate" [class.line-through]="card.archived" [class.opacity-50]="card.archived">
                    {{ card.name }}
                  </div>
                  <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
                    Cierre habitual día {{ card.closingDay }} · Vencimiento día {{ card.dueDay }} · Imp. ARS {{ cardTaxRatePct(card) }}%
                  </div>
                </div>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  (click)="startEditCard(card.id)"
                  class="rounded-full px-3 py-1 text-xs font-semibold border-0 cursor-pointer"
                  style="background: var(--m3-primary-container); color: var(--m3-on-primary-container)"
                >
                  Editar
                </button>
                <button
                  type="button"
                  (click)="store.toggleArchiveCreditCard(card.id)"
                  class="rounded-full px-3 py-1 text-xs font-semibold border-0 cursor-pointer"
                  style="background: var(--m3-surface-low); color: var(--m3-on-surface-var)"
                >
                  {{ card.archived ? 'Restaurar' : 'Archivar' }}
                </button>
              </div>
            </div>
          }
        </div>
      }

      <!-- TAB 4: GENERAL (DOLAR 1H, TEMA, BACKUP JSON) -->
      @if (activeTab() === 'general') {
        <!-- Dollar API 1h -->
        <div class="m3-card p-4 space-y-3">
          <div class="flex items-center justify-between">
            <div>
              <h2 class="text-sm font-bold">Cotización USD automática (cada 1h)</h2>
              <p class="text-xs" style="color: var(--m3-on-surface-var)">
                Usada para estimar gastos en USD de tarjeta y referencia pesificada.
              </p>
            </div>
            <button
              type="button"
              (click)="fx.refresh(true)"
              class="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold border-0 cursor-pointer"
              style="background: var(--m3-usd-bg); color: var(--m3-usd-fg)"
            >
              <app-icon name="refresh" [size]="14" />
              Actualizar
            </button>
          </div>

          <div class="flex flex-wrap gap-1.5">
            @for (rt of dollarTypes; track rt.value) {
              <button
                type="button"
                (click)="setPreferredDollar(rt.value)"
                class="rounded-full px-3 py-1.5 text-xs font-semibold cursor-pointer"
                [style.background]="store.preferences().preferredDollarRate === rt.value ? 'var(--m3-usd-bg)' : 'var(--m3-surface-low)'"
                [style.color]="store.preferences().preferredDollarRate === rt.value ? 'var(--m3-usd-fg)' : 'var(--m3-on-surface-var)'"
                [style.border]="store.preferences().preferredDollarRate === rt.value ? '1.5px solid var(--m3-usd-fg)' : '1px solid transparent'"
              >
                {{ rt.label }}
                @if (fx.ratesMap().get(rt.value); as r) {
                  <span>($ {{ numberFormat.formatRate(r.sell) }})</span>
                }
              </button>
            }
          </div>

          <div class="flex items-center gap-2 pt-1">
            <input
              type="text"
              appDecimalInput
              [ngModel]="manualOverrideInput()"
              (ngModelChange)="manualOverrideInput.set(parseNullable($event))"
              placeholder="Override manual opcional (ej. 1520)"
              class="flex-1 rounded-2xl px-3.5 py-2 text-xs outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            />
            <button
              type="button"
              (click)="saveManualOverride()"
              class="rounded-full px-3.5 py-2 text-xs font-bold border-0 cursor-pointer"
              style="background: var(--m3-primary-container); color: var(--m3-on-primary-container)"
            >
              Aplicar
            </button>
            @if (store.preferences().manualDollarOverride) {
              <button
                type="button"
                (click)="clearManualOverride()"
                class="rounded-full px-3 py-2 text-xs font-semibold border-0 cursor-pointer"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface-var)"
              >
                Usar API
              </button>
            }
          </div>
        </div>

        <!-- Theme -->
        <div class="m3-card p-4 space-y-2.5">
          <h2 class="text-sm font-bold">Apariencia</h2>
          <div class="grid grid-cols-3 gap-2">
            @for (m of themeModes; track m.value) {
              <button
                type="button"
                (click)="theme.setMode(m.value)"
                class="rounded-2xl py-2.5 text-xs font-bold border-0 cursor-pointer"
                [style.background]="theme.mode() === m.value ? 'var(--m3-primary-container)' : 'var(--m3-surface-low)'"
                [style.color]="theme.mode() === m.value ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-var)'"
              >
                {{ m.label }}
              </button>
            }
          </div>
        </div>

        <!-- Formato de números (Cultura) -->
        <div class="m3-card p-4 space-y-3">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h2 class="text-sm font-bold">Formato de números (Cultura)</h2>
              <p class="text-xs" style="color: var(--m3-on-surface-var)">
                Elegí el separador de miles y decimales. Todos los montos se muestran siempre con 2 centavos.
              </p>
            </div>
          </div>

          <!-- Vista previa en vivo -->
          <div
            class="rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2 flex-wrap text-xs"
            style="background: var(--m3-surface-low)"
          >
            <span style="color: var(--m3-on-surface-var)">Vista previa:</span>
            <span class="font-bold tabular-nums">
              {{ numberFormat.formatMoney(123456789, 'ARS') }} · {{ numberFormat.formatMoney(2000, 'USD') }} · {{ numberFormat.formatMoney(167, 'USD') }}
            </span>
          </div>

          <!-- Presets de cultura -->
          <div class="grid grid-cols-2 gap-1.5">
            @for (preset of culturePresets; track preset.id) {
              <button
                type="button"
                (click)="applyNumberCulture(preset.config)"
                class="rounded-2xl p-2.5 text-left transition cursor-pointer"
                [style.background]="isCultureSelected(preset.config) ? 'var(--m3-primary-container)' : 'var(--m3-surface-low)'"
                [style.color]="isCultureSelected(preset.config) ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface)'"
                [style.border]="isCultureSelected(preset.config) ? '1.5px solid var(--m3-primary)' : '1px solid transparent'"
              >
                <div class="text-xs font-bold">{{ preset.label }}</div>
                <div class="text-[11px] tabular-nums opacity-80">{{ preset.example }}</div>
              </button>
            }
          </div>

          <!-- Personalizar separadores -->
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label class="mb-1.5 block text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">
                Separador de miles
              </label>
              <div class="grid grid-cols-4 gap-1">
                @for (opt of thousandsOptions; track opt.label) {
                  <button
                    type="button"
                    (click)="setThousandsSep(opt.value)"
                    class="rounded-xl py-1.5 text-[11px] font-bold border-0 cursor-pointer"
                    [style.background]="numberFormat.config().thousandsSeparator === opt.value ? 'var(--m3-primary-container)' : 'var(--m3-surface-low)'"
                    [style.color]="numberFormat.config().thousandsSeparator === opt.value ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-var)'"
                  >
                    {{ opt.label }}
                  </button>
                }
              </div>
            </div>

            <div>
              <label class="mb-1.5 block text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">
                Separador de decimales
              </label>
              <div class="grid grid-cols-2 gap-1">
                @for (opt of decimalOptions; track opt.value) {
                  <button
                    type="button"
                    (click)="setDecimalSep(opt.value)"
                    class="rounded-xl py-1.5 text-[11px] font-bold border-0 cursor-pointer"
                    [style.background]="numberFormat.config().decimalSeparator === opt.value ? 'var(--m3-primary-container)' : 'var(--m3-surface-low)'"
                    [style.color]="numberFormat.config().decimalSeparator === opt.value ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-var)'"
                  >
                    {{ opt.label }}
                  </button>
                }
              </div>
            </div>
          </div>

          <p class="text-[11px]" style="color: var(--m3-on-surface-var)">
            Al escribir montos en cualquier campo, tanto la coma (<strong>,</strong>) como el punto (<strong>.</strong>) se aceptan para ingresar centavos.
          </p>
        </div>

        <!-- Server Sync (.NET 10 + PostgreSQL) -->
        <div class="m3-card p-4 space-y-3">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h2 class="text-sm font-bold">Sincronización con Servidor Local</h2>
              <p class="text-xs" style="color: var(--m3-on-surface-var)">
                Respaldo bidireccional en tu API .NET 10 + PostgreSQL para usar la app en celular y PC.
              </p>
            </div>
            <span
              class="rounded-full px-2.5 py-1 text-[11px] font-bold"
              [style.background]="sync.isAuthenticated() ? 'var(--m3-positive-bg)' : 'var(--m3-surface-low)'"
              [style.color]="sync.isAuthenticated() ? 'var(--m3-positive-fg)' : 'var(--m3-on-surface-var)'"
            >
              {{ sync.statusBadge().label }}
            </span>
          </div>

          <div>
            <label class="mb-1 block text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">
              URL del servidor (vacío usa el mismo dominio /api)
            </label>
            <input
              type="url"
              [ngModel]="apiUrlInput()"
              (ngModelChange)="onApiUrlChange($event)"
              placeholder="Vacío = /api · Dev local = http://localhost:5000"
              class="w-full rounded-2xl px-3.5 py-2 text-xs outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            />
          </div>

          @if (!sync.isAuthenticated()) {
            <div class="space-y-2.5 pt-1">
              <div class="grid grid-cols-2 gap-1 rounded-full p-1" style="background: var(--m3-surface-low)">
                <button
                  type="button"
                  (click)="authMode.set('login')"
                  class="rounded-full py-1.5 text-xs font-bold border-0 cursor-pointer"
                  [style.background]="authMode() === 'login' ? 'var(--m3-surface)' : 'transparent'"
                  [style.color]="authMode() === 'login' ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-var)'"
                >
                  Iniciar sesión
                </button>
                <button
                  type="button"
                  (click)="authMode.set('register')"
                  class="rounded-full py-1.5 text-xs font-bold border-0 cursor-pointer"
                  [style.background]="authMode() === 'register' ? 'var(--m3-surface)' : 'transparent'"
                  [style.color]="authMode() === 'register' ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-var)'"
                >
                  Crear cuenta
                </button>
              </div>

              @if (authMode() === 'register') {
                <input
                  type="text"
                  [ngModel]="authDisplayName()"
                  (ngModelChange)="authDisplayName.set($event)"
                  placeholder="Tu nombre"
                  class="w-full rounded-2xl px-3.5 py-2 text-xs outline-none"
                  style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
                />
              }

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="email"
                  [ngModel]="authEmail()"
                  (ngModelChange)="authEmail.set($event)"
                  placeholder="Email"
                  class="rounded-2xl px-3.5 py-2 text-xs outline-none"
                  style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
                />
                <input
                  type="password"
                  [ngModel]="authPassword()"
                  (ngModelChange)="authPassword.set($event)"
                  placeholder="Contraseña (mín. 8 caracteres)"
                  class="rounded-2xl px-3.5 py-2 text-xs outline-none"
                  style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
                />
              </div>

              @if (sync.lastError()) {
                <div
                  class="rounded-xl px-3 py-2 text-xs font-semibold"
                  style="background: var(--m3-negative-bg); color: var(--m3-negative-fg)"
                >
                  {{ sync.lastError() }}
                </div>
              }

              @if (authMode() === 'register' && turnstileSiteKey(); as siteKey) {
                <app-turnstile-widget [siteKey]="siteKey" (tokenChange)="turnstileToken.set($event)" />
                @if (!turnstileToken()) {
                  <p class="text-[11px]" style="color: var(--m3-on-surface-var)">
                    Completá la verificación para poder registrarte.
                  </p>
                }
              }

              <button
                type="button"
                (click)="submitAuth()"
                [disabled]="authLoading() || !authEmail().trim() || authPassword().length < 6 || awaitingTurnstile()"
                class="rounded-full px-4 py-2 text-xs font-bold border-0 cursor-pointer disabled:opacity-40"
                style="background: var(--m3-primary); color: var(--m3-primary-fg)"
              >
                {{ authLoading() ? 'Conectando...' : authMode() === 'login' ? 'Conectar al servidor' : 'Registrarse y conectar' }}
              </button>
            </div>
          } @else {
            <div class="rounded-2xl p-3 space-y-1 text-xs" style="background: var(--m3-surface-low)">
              <div>
                Cuenta conectada: <strong>{{ sync.session().displayName || sync.session().email }}</strong>
                <span class="opacity-75"> ({{ sync.session().email }})</span>
              </div>
              <div style="color: var(--m3-on-surface-var)">
                Pendientes en cola: <strong>{{ store.pendingSyncCount() }}</strong>
                @if (sync.session().lastSyncedAtUtc) {
                  · Último sync: {{ sync.session().lastSyncedAtUtc!.slice(0, 19).replace('T', ' ') }} UTC
                }
              </div>
              @if (sync.lastSummary()) {
                <div style="color: var(--m3-positive-fg)">{{ sync.lastSummary() }}</div>
              }
              @if (sync.lastError()) {
                <div style="color: var(--m3-negative-fg)">{{ sync.lastError() }}</div>
              }
            </div>

            <div class="flex flex-wrap gap-2">
              <button
                type="button"
                (click)="runSync(false)"
                [disabled]="sync.syncing()"
                class="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold border-0 cursor-pointer disabled:opacity-40"
                style="background: var(--m3-primary); color: var(--m3-primary-fg)"
              >
                <app-icon name="refresh" [size]="14" />
                {{ sync.syncing() ? 'Sincronizando...' : 'Sincronizar ahora' }}
              </button>
              <button
                type="button"
                (click)="runFullUpload()"
                [disabled]="sync.syncing()"
                class="rounded-full px-3.5 py-2 text-xs font-bold border-0 cursor-pointer disabled:opacity-40"
                style="background: var(--m3-primary-container); color: var(--m3-on-primary-container)"
              >
                Subir todo lo local
              </button>
              <button
                type="button"
                (click)="runSync(true)"
                [disabled]="sync.syncing()"
                class="rounded-full px-3.5 py-2 text-xs font-bold border-0 cursor-pointer disabled:opacity-40"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface)"
              >
                Restaurar desde servidor
              </button>
              <button
                type="button"
                (click)="sync.logout()"
                class="rounded-full px-3.5 py-2 text-xs font-semibold border-0 cursor-pointer"
                style="background: var(--m3-negative-bg); color: var(--m3-negative-fg)"
              >
                Cerrar sesión
              </button>
            </div>
          }
        </div>

        <!-- Local JSON/CSV Backup & Excel Migration -->
        <div class="m3-card p-4 space-y-3">
          <h2 class="text-sm font-bold">Backup portátil y Migración de Excels</h2>
          <p class="text-xs" style="color: var(--m3-on-surface-var)">
            Tus datos viven localmente en IndexedDB ({{ store.pendingSyncCount() }} cambios en cola de sync).
          </p>
          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              (click)="downloadBackup()"
              class="inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold border-0 cursor-pointer"
              style="background: var(--m3-primary); color: var(--m3-primary-fg)"
            >
              <app-icon name="download" [size]="15" />
              Exportar JSON
            </button>
            <button
              type="button"
              (click)="downloadCsv()"
              class="inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold border-0 cursor-pointer"
              style="background: var(--m3-positive-bg); color: var(--m3-positive-fg)"
            >
              <app-icon name="download" [size]="15" />
              Exportar CSV
            </button>
            <label
              class="inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold cursor-pointer"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface)"
            >
              <app-icon name="upload" [size]="15" />
              Importar JSON
              <input type="file" accept="application/json" class="hidden" (change)="onImportFile($event)" />
            </label>
            <a
              routerLink="/importar"
              class="inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold no-underline"
              style="background: var(--m3-amber-bg); color: var(--m3-amber-fg)"
            >
              <app-icon name="upload" [size]="15" />
              Importar Excels (.xlsx) →
            </a>
          </div>
        </div>

        <!-- Versión de la App (PWA) y del Servidor (API) -->
        <div class="m3-card p-4 space-y-3">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h2 class="text-sm font-bold">Versión e información</h2>
              <p class="text-xs" style="color: var(--m3-on-surface-var)">
                Verificá qué versión tenés cargada en este dispositivo y en tu servidor.
              </p>
            </div>
            <span
              class="rounded-full px-2.5 py-1 text-[11px] font-bold tabular-nums"
              style="background: var(--m3-primary-container); color: var(--m3-on-primary-container)"
            >
              {{ appVersionLabel }}
            </span>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div class="rounded-2xl p-3 space-y-1" style="background: var(--m3-surface-low)">
              <div class="text-[10px] font-bold uppercase tracking-wide" style="color: var(--m3-on-surface-var)">
                App en este dispositivo (PWA)
              </div>
              <div class="font-bold tabular-nums">{{ appVersionLabel }}</div>
              <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
                Base local: IndexedDB v{{ buildInfo.dbSchemaVersion }}
                @if (buildInfo.builtAtUtc) {
                  · Build {{ formatUtcShort(buildInfo.builtAtUtc) }}
                }
              </div>
            </div>

            <div class="rounded-2xl p-3 space-y-1" style="background: var(--m3-surface-low)">
              <div class="text-[10px] font-bold uppercase tracking-wide" style="color: var(--m3-on-surface-var)">
                Servidor (API)
              </div>
              @if (serverHealthLoading()) {
                <div class="font-semibold" style="color: var(--m3-on-surface-var)">Consultando...</div>
              } @else if (serverHealth(); as health) {
                <div class="font-bold tabular-nums">{{ serverVersionLabel() }}</div>
                <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
                  {{ health.service }}
                  @if (health.builtAtUtc) {
                    · Build {{ formatUtcShort(health.builtAtUtc) }}
                  }
                </div>
              } @else {
                <div class="font-semibold" style="color: var(--m3-on-surface-var)">
                  {{ serverHealthError() || 'Sin consultar' }}
                </div>
              }
            </div>
          </div>

          @if (hasVersionMismatch()) {
            <div
              class="rounded-2xl px-3.5 py-2.5 text-xs font-semibold"
              style="background: var(--m3-amber-bg); color: var(--m3-amber-fg)"
            >
              La versión del servidor ({{ serverVersionLabel() }}) difiere de la PWA cargada en este dispositivo ({{ appVersionLabel }}). Tocá <strong>Buscar actualización</strong> para recargar la nueva versión.
            </div>
          }

          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              (click)="refreshServerVersion()"
              [disabled]="serverHealthLoading()"
              class="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold border-0 cursor-pointer disabled:opacity-40"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface)"
            >
              <app-icon name="refresh" [size]="14" />
              Consultar servidor
            </button>
            <button
              type="button"
              (click)="checkPwaUpdate()"
              [disabled]="checkingUpdate()"
              class="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold border-0 cursor-pointer disabled:opacity-40"
              style="background: var(--m3-primary-container); color: var(--m3-on-primary-container)"
            >
              <app-icon name="download" [size]="14" />
              {{ checkingUpdate() ? 'Buscando...' : 'Buscar actualización PWA' }}
            </button>
          </div>
        </div>
      }
    </div>
  `,
})
export class SettingsComponent {
  readonly store = inject(FinanceStoreService);
  readonly fx = inject(ExchangeRateService);
  readonly theme = inject(ThemeService);
  readonly numberFormat = inject(NumberFormatService);
  readonly sync = inject(SyncService);

  readonly culturePresets = NUMBER_CULTURE_PRESETS;
  readonly thousandsOptions: { value: ThousandsSeparator; label: string }[] = [
    { value: '.', label: 'Punto .' },
    { value: ',', label: 'Coma ,' },
    { value: ' ', label: 'Espacio' },
    { value: '', label: 'Ninguno' },
  ];
  readonly decimalOptions: { value: DecimalSeparator; label: string }[] = [
    { value: ',', label: 'Coma (,)' },
    { value: '.', label: 'Punto (.)' },
  ];
  private readonly route = inject(ActivatedRoute);
  private readonly snack = inject(MatSnackBar);
  private readonly swUpdate = inject(SwUpdate, { optional: true });

  readonly buildInfo = APP_BUILD_INFO;
  readonly appVersionLabel = formatBuildLabel(APP_BUILD_INFO);
  readonly serverHealth = signal<ServerHealthInfo | null>(null);
  readonly serverHealthLoading = signal<boolean>(false);
  readonly serverHealthError = signal<string | null>(null);
  readonly checkingUpdate = signal<boolean>(false);

  readonly serverVersionLabel = computed(() => {
    const h = this.serverHealth();
    if (!h) return '—';
    return formatBuildLabel({
      version: h.version || 'desconocida',
      commit: h.commit || '',
    });
  });

  readonly hasVersionMismatch = computed(() => {
    const h = this.serverHealth();
    if (!h?.commit || !this.buildInfo.commit) return false;
    if (h.commit === 'local' || this.buildInfo.commit === 'local') return false;
    return h.commit !== this.buildInfo.commit;
  });

  readonly swatches = PASTEL_SWATCHES;
  readonly activeTab = signal<SettingsTab>(this.resolveInitialTab());

  constructor() {
    if (this.activeTab() === 'general') {
      void this.refreshServerVersion();
    }

    // Consulta la config al entrar en "Crear cuenta" o al cambiar la URL del servidor.
    effect((onCleanup) => {
      this.apiBaseUrl();
      if (this.authMode() !== 'register' || this.activeTab() !== 'general') return;
      this.turnstileSiteKey.set(undefined);
      this.turnstileToken.set('');
      let stale = false;
      // Debounce: la URL cambia con cada tecla.
      const timer = setTimeout(async () => {
        const siteKey = await this.loadTurnstileSiteKey();
        if (!stale) this.turnstileSiteKey.set(siteKey);
      }, 300);
      onCleanup(() => {
        stale = true;
        clearTimeout(timer);
      });
    });
  }

  private async loadTurnstileSiteKey(): Promise<string | null> {
    try {
      return await this.sync.fetchTurnstileSiteKey();
    } catch {
      // Sin conexión o servidor sin el endpoint: el registro se intenta igual y decide el backend.
      return null;
    }
  }

  readonly tabs: { id: SettingsTab; label: string }[] = [
    { id: 'categories', label: 'Categorías' },
    { id: 'origins', label: 'Billeteras' },
    { id: 'cards', label: 'Tarjetas' },
    { id: 'general', label: 'General' },
  ];

  readonly visibleCategories = computed(() =>
    this.store.categories().filter((c) => !c.deletedAtUtc),
  );
  readonly visibleOrigins = computed(() =>
    this.store.origins().filter((o) => !o.deletedAtUtc),
  );
  readonly visibleCards = computed(() =>
    this.store.creditCards().filter((c) => !c.deletedAtUtc),
  );

  readonly dollarTypes: { value: ExchangeRateType; label: string }[] = [
    { value: 'bolsa', label: 'MEP' },
    { value: 'oficial', label: 'Oficial' },
    { value: 'tarjeta', label: 'Tarjeta' },
    { value: 'blue', label: 'Blue' },
    { value: 'cripto', label: 'Cripto' },
  ];

  readonly themeModes: { value: ThemeMode; label: string }[] = [
    { value: 'light', label: 'Claro pastel' },
    { value: 'dark', label: 'Oscuro M3' },
    { value: 'system', label: 'Sistema' },
  ];

  // Category form
  readonly editingCatId = signal<string | null>(null);
  readonly newCatName = signal('');
  readonly newCatFlow = signal<CategoryFlow>('out');
  readonly newCatColor = signal(PASTEL_SWATCHES[0]);

  // Origin / Wallet form
  readonly editingOriginId = signal<string | null>(null);
  readonly newOriginName = signal('');
  readonly newOriginKind = signal<OriginKind>('digital');
  readonly newOriginUsd = signal(false);
  readonly newOriginReconcile = signal(true);
  readonly newOriginColor = signal(PASTEL_SWATCHES[3]);

  // Card form
  readonly editingCardId = signal<string | null>(null);
  readonly newCardName = signal('');
  readonly newCardClosing = signal<number | null>(null);
  readonly newCardDue = signal<number | null>(null);
  readonly newCardTaxRatePct = signal<number | null>(1);
  readonly newCardColor = signal(PASTEL_SWATCHES[5]);

  // Dollar manual override
  readonly manualOverrideInput = signal<number | null>(
    this.store.preferences().manualDollarOverride,
  );

  // Server Sync / Auth
  readonly apiUrlInput = signal<string>(this.sync.session().apiBaseUrl);
  readonly authMode = signal<'login' | 'register'>('login');
  readonly authEmail = signal<string>('');
  readonly authPassword = signal<string>('');
  readonly authDisplayName = signal<string>('');
  readonly authLoading = signal<boolean>(false);

  // Turnstile (solo registro). undefined = consultando, null = no requerido.
  readonly turnstileSiteKey = signal<string | null | undefined>(undefined);
  readonly turnstileToken = signal<string>('');
  private readonly turnstileWidget = viewChild(TurnstileWidgetComponent);
  private readonly apiBaseUrl = computed(() => this.sync.session().apiBaseUrl);
  readonly awaitingTurnstile = computed(() => {
    if (this.authMode() !== 'register') return false;
    const siteKey = this.turnstileSiteKey();
    return siteKey === undefined || (siteKey !== null && !this.turnstileToken());
  });

  parseNullable(val: unknown): number | null {
    return toNullableNumber(val);
  }

  selectTab(tab: SettingsTab): void {
    this.activeTab.set(tab);
    if (tab === 'general' && !this.serverHealth() && !this.serverHealthLoading()) {
      void this.refreshServerVersion();
    }
  }

  formatUtcShort(iso: string): string {
    return iso.length >= 16 ? `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC` : iso;
  }

  async refreshServerVersion(): Promise<void> {
    this.serverHealthLoading.set(true);
    this.serverHealthError.set(null);
    try {
      const info = await this.sync.fetchServerHealth();
      this.serverHealth.set(info);
    } catch {
      this.serverHealth.set(null);
      this.serverHealthError.set('Servidor no accesible (modo offline)');
    } finally {
      this.serverHealthLoading.set(false);
    }
  }

  async checkPwaUpdate(): Promise<void> {
    this.checkingUpdate.set(true);
    try {
      if (this.swUpdate?.isEnabled) {
        const found = await this.swUpdate.checkForUpdate();
        if (found) {
          this.snack.open('Nueva versión encontrada, actualizando...', 'OK', { duration: 2000 });
          await this.swUpdate.activateUpdate();
          window.location.reload();
          return;
        }
        this.snack.open('Ya estás en la última versión disponible', 'OK', { duration: 2400 });
      } else {
        window.location.reload();
      }
    } catch {
      this.snack.open('No se pudo verificar actualizaciones (offline)', 'OK', { duration: 2500 });
    } finally {
      this.checkingUpdate.set(false);
    }
  }

  private resolveInitialTab(): SettingsTab {
    const tab = this.route.snapshot.queryParamMap.get('tab');
    if (tab === 'origins' || tab === 'billeteras') return 'origins';
    if (tab === 'cards' || tab === 'tarjetas') return 'cards';
    if (tab === 'general') return 'general';
    return 'categories';
  }

  startEditCategory(catId: string): void {
    const cat = this.store.categoriesMap().get(catId);
    if (!cat) return;
    this.editingCatId.set(cat.id);
    this.newCatName.set(cat.name);
    this.newCatFlow.set(cat.defaultFlow);
    this.newCatColor.set(cat.color);
  }

  cancelEditCategory(): void {
    this.editingCatId.set(null);
    this.newCatName.set('');
    this.newCatFlow.set('out');
    this.newCatColor.set(PASTEL_SWATCHES[0]);
  }

  async addCategory(): Promise<void> {
    if (!this.newCatName().trim()) return;
    const isEdit = Boolean(this.editingCatId());
    await this.store.saveCategory({
      id: this.editingCatId() ?? undefined,
      name: this.newCatName(),
      defaultFlow: this.newCatFlow(),
      color: this.newCatColor(),
    });
    this.cancelEditCategory();
    this.snack.open(isEdit ? 'Categoría actualizada' : 'Categoría agregada', 'OK', { duration: 1800 });
  }

  startEditOrigin(originId: string): void {
    const o = this.store.originsMap().get(originId);
    if (!o) return;
    this.editingOriginId.set(o.id);
    this.newOriginName.set(o.name);
    this.newOriginKind.set(o.kind);
    this.newOriginUsd.set(o.supportsUsd);
    this.newOriginReconcile.set(o.includeInReconciliation);
    this.newOriginColor.set(o.color);
  }

  cancelEditOrigin(): void {
    this.editingOriginId.set(null);
    this.newOriginName.set('');
    this.newOriginKind.set('digital');
    this.newOriginUsd.set(false);
    this.newOriginReconcile.set(true);
    this.newOriginColor.set(PASTEL_SWATCHES[3]);
  }

  async addOrigin(): Promise<void> {
    if (!this.newOriginName().trim()) return;
    const isEdit = Boolean(this.editingOriginId());
    await this.store.saveOrigin({
      id: this.editingOriginId() ?? undefined,
      name: this.newOriginName(),
      kind: this.newOriginKind(),
      supportsArs: true,
      supportsUsd: this.newOriginUsd(),
      includeInReconciliation: this.newOriginReconcile(),
      color: this.newOriginColor(),
    });
    this.cancelEditOrigin();
    this.snack.open(isEdit ? 'Billetera actualizada' : 'Billetera agregada', 'OK', { duration: 1800 });
  }

  cardTaxRatePct(card: Parameters<typeof getCardArsTaxRatePct>[0]): number {
    return getCardArsTaxRatePct(card);
  }

  startEditCard(cardId: string): void {
    const card = this.store.creditCardsMap().get(cardId);
    if (!card) return;
    this.editingCardId.set(card.id);
    this.newCardName.set(card.name);
    this.newCardClosing.set(card.closingDay);
    this.newCardDue.set(card.dueDay);
    this.newCardTaxRatePct.set(getCardArsTaxRatePct(card));
    this.newCardColor.set(card.color);
  }

  cancelEditCard(): void {
    this.editingCardId.set(null);
    this.newCardName.set('');
    this.newCardClosing.set(null);
    this.newCardDue.set(null);
    this.newCardTaxRatePct.set(1);
  }

  async addCard(): Promise<void> {
    if (!this.newCardName().trim()) return;
    const isEdit = Boolean(this.editingCardId());
    await this.store.saveCreditCard({
      id: this.editingCardId() ?? undefined,
      name: this.newCardName(),
      color: this.newCardColor(),
      closingDay: this.newCardClosing() ?? 28,
      dueDay: this.newCardDue() ?? 10,
      arsTaxRatePct: this.newCardTaxRatePct() ?? 1,
      supportsArs: true,
      supportsUsd: true,
    });
    this.cancelEditCard();
    this.snack.open(isEdit ? 'Tarjeta actualizada' : 'Tarjeta agregada', 'OK', { duration: 1800 });
  }

  async setPreferredDollar(rateType: ExchangeRateType): Promise<void> {
    await this.store.updatePreferences({
      preferredDollarRate: rateType,
      manualDollarOverride: null,
    });
    this.manualOverrideInput.set(null);
    this.snack.open(`Cotización configurada a ${rateType.toUpperCase()}`, 'OK', { duration: 1800 });
  }

  async saveManualOverride(): Promise<void> {
    const val = Number(this.manualOverrideInput() ?? 0);
    await this.store.updatePreferences({
      manualDollarOverride: val > 0 ? val : null,
    });
    this.snack.open(val > 0 ? `Dólar manual fijado en $${val}` : 'Volvió a cotización automática', 'OK', {
      duration: 2000,
    });
  }

  async clearManualOverride(): Promise<void> {
    this.manualOverrideInput.set(null);
    await this.store.updatePreferences({ manualDollarOverride: null });
    this.snack.open('Usando cotización automática API (1h)', 'OK', { duration: 1800 });
  }

  isCultureSelected(cfg: NumberFormatConfig): boolean {
    const curr = this.numberFormat.config();
    return (
      curr.thousandsSeparator === cfg.thousandsSeparator &&
      curr.decimalSeparator === cfg.decimalSeparator
    );
  }

  async applyNumberCulture(cfg: NumberFormatConfig): Promise<void> {
    const next = this.numberFormat.setConfig(cfg);
    await this.store.updatePreferences({ numberFormat: next });
  }

  async setThousandsSep(sep: ThousandsSeparator): Promise<void> {
    const next = this.numberFormat.setThousandsSeparator(sep);
    await this.store.updatePreferences({ numberFormat: next });
  }

  async setDecimalSep(sep: DecimalSeparator): Promise<void> {
    const next = this.numberFormat.setDecimalSeparator(sep);
    await this.store.updatePreferences({ numberFormat: next });
  }

  async downloadBackup(): Promise<void> {
    const json = await this.store.exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gastos-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    this.snack.open('Backup JSON descargado', 'OK', { duration: 2000 });
  }

  downloadCsv(): void {
    const csv = buildTransactionsCsv(
      this.store.activeTransactions(),
      this.store.categoriesMap(),
      this.store.originsMap(),
      this.store.expenseGroupsMap(),
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gastos-movimientos-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    this.snack.open('CSV descargado', 'OK', { duration: 2000 });
  }

  onApiUrlChange(val: string): void {
    this.apiUrlInput.set(val);
    this.sync.setApiBaseUrl(val);
  }

  async submitAuth(): Promise<void> {
    this.authLoading.set(true);
    try {
      if (this.authMode() === 'register') {
        await this.sync.register(
          this.authEmail(),
          this.authPassword(),
          this.authDisplayName(),
          this.turnstileToken() || undefined,
        );
        this.snack.open('Cuenta creada y conectada', 'OK', { duration: 2500 });
      } else {
        await this.sync.login(this.authEmail(), this.authPassword());
        this.snack.open('Sesión iniciada', 'OK', { duration: 2200 });
      }
      this.authPassword.set('');
    } catch {
      // Error ya mostrado en sync.lastError()
      if (this.authMode() === 'register') {
        this.turnstileWidget()?.reset();
        this.sync.clearTurnstileConfig();
        this.turnstileSiteKey.set(await this.loadTurnstileSiteKey());
      }
    } finally {
      this.authLoading.set(false);
    }
  }

  async runSync(fullPull: boolean): Promise<void> {
    try {
      await this.sync.syncNow(fullPull);
      this.snack.open(
        fullPull ? 'Restauración completada' : 'Sincronización completada',
        'OK',
        { duration: 2400 },
      );
    } catch {
      this.snack.open('No se pudo sincronizar con el servidor', 'OK', { duration: 3000 });
    }
  }

  async runFullUpload(): Promise<void> {
    try {
      await this.sync.pushFullLocalBackup();
      this.snack.open('Respaldo local subido al servidor', 'OK', { duration: 2500 });
    } catch {
      this.snack.open('Error al subir el respaldo local', 'OK', { duration: 3000 });
    }
  }

  async onImportFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      await this.store.importBackupJson(text);
      this.snack.open('Backup importado correctamente', 'OK', { duration: 2500 });
    } catch {
      this.snack.open('No se pudo importar: archivo JSON inválido', 'OK', { duration: 3000 });
    } finally {
      input.value = '';
    }
  }
}
