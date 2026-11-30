import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  type CategoryFlow,
  type ExchangeRateType,
  type OriginKind,
  PASTEL_SWATCHES,
  type ThemeMode,
} from '../../core/models/finance.models';
import { ExchangeRateService } from '../../core/services/exchange-rate.service';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import { ThemeService } from '../../core/services/theme.service';
import { AppIconComponent } from '../../shared/components/app-icon.component';

type SettingsTab = 'categories' | 'origins' | 'cards' | 'general';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [FormsModule, AppIconComponent],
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
            (click)="activeTab.set(t.id)"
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
          <h2 class="text-sm font-bold">Nueva categoría</h2>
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
              + Agregar
            </button>
          </div>
        </div>

        <div class="m3-card divide-y" style="border-color: var(--m3-outline)">
          @for (cat of store.categories(); track cat.id) {
            <div class="flex items-center justify-between px-4 py-3">
              <div class="flex items-center gap-3">
                <span class="h-3.5 w-3.5 rounded-full" [style.background]="cat.color"></span>
                <div>
                  <div class="text-sm font-semibold" [class.line-through]="cat.archived" [class.opacity-50]="cat.archived">
                    {{ cat.name }}
                  </div>
                  <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
                    {{ cat.defaultFlow === 'in' ? 'Ingreso' : cat.defaultFlow === 'out' ? 'Egreso' : 'Ambos' }}
                  </div>
                </div>
              </div>
              <button
                type="button"
                (click)="store.toggleArchiveCategory(cat.id)"
                class="rounded-full px-3 py-1 text-xs font-semibold border-0 cursor-pointer"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface-var)"
              >
                {{ cat.archived ? 'Restaurar' : 'Archivar' }}
              </button>
            </div>
          }
        </div>
      }

      <!-- TAB 2: ORIGINS -->
      @if (activeTab() === 'origins') {
        <div class="m3-card p-4 space-y-3">
          <h2 class="text-sm font-bold">Nuevo origen / billetera</h2>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              [ngModel]="newOriginName()"
              (ngModelChange)="newOriginName.set($event)"
              placeholder="Ej: Santander, Lemon..."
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
              + Agregar
            </button>
          </div>
        </div>

        <div class="m3-card divide-y" style="border-color: var(--m3-outline)">
          @for (o of store.origins(); track o.id) {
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
              <button
                type="button"
                (click)="store.toggleArchiveOrigin(o.id)"
                class="rounded-full px-3 py-1 text-xs font-semibold border-0 cursor-pointer shrink-0"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface-var)"
              >
                {{ o.archived ? 'Restaurar' : 'Archivar' }}
              </button>
            </div>
          }
        </div>
      }

      <!-- TAB 3: CREDIT CARDS -->
      @if (activeTab() === 'cards') {
        <div class="m3-card p-4 space-y-3">
          <h2 class="text-sm font-bold">Nueva tarjeta de crédito</h2>
          <div class="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <input
              type="text"
              [ngModel]="newCardName()"
              (ngModelChange)="newCardName.set($event)"
              placeholder="Ej: Visa Galicia"
              class="sm:col-span-2 rounded-2xl px-3.5 py-2 text-sm outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            />
            <input
              type="number"
              min="1"
              max="31"
              [ngModel]="newCardClosing()"
              (ngModelChange)="newCardClosing.set(+$event)"
              placeholder="Día cierre"
              title="Día de cierre"
              class="rounded-2xl px-3 py-2 text-sm outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            />
            <input
              type="number"
              min="1"
              max="31"
              [ngModel]="newCardDue()"
              (ngModelChange)="newCardDue.set(+$event)"
              placeholder="Día venc."
              title="Día de vencimiento"
              class="rounded-2xl px-3 py-2 text-sm outline-none"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
            />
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
              + Agregar
            </button>
          </div>
        </div>

        <div class="m3-card divide-y" style="border-color: var(--m3-outline)">
          @for (card of store.creditCards(); track card.id) {
            <div class="flex items-center justify-between px-4 py-3">
              <div class="flex items-center gap-3">
                <span class="h-3.5 w-3.5 rounded-full" [style.background]="card.color"></span>
                <div>
                  <div class="text-sm font-semibold" [class.line-through]="card.archived" [class.opacity-50]="card.archived">
                    {{ card.name }}
                  </div>
                  <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
                    Cierre día {{ card.closingDay }} · Vencimiento día {{ card.dueDay }}
                  </div>
                </div>
              </div>
              <button
                type="button"
                (click)="store.toggleArchiveCreditCard(card.id)"
                class="rounded-full px-3 py-1 text-xs font-semibold border-0 cursor-pointer"
                style="background: var(--m3-surface-low); color: var(--m3-on-surface-var)"
              >
                {{ card.archived ? 'Restaurar' : 'Archivar' }}
              </button>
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
                  <span>($ {{ r.sell.toLocaleString('es-AR') }})</span>
                }
              </button>
            }
          </div>

          <div class="flex items-center gap-2 pt-1">
            <input
              type="number"
              step="1"
              min="0"
              [ngModel]="manualOverrideInput()"
              (ngModelChange)="manualOverrideInput.set($event)"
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

        <!-- Local JSON Backup -->
        <div class="m3-card p-4 space-y-3">
          <h2 class="text-sm font-bold">Backup local portátil (JSON)</h2>
          <p class="text-xs" style="color: var(--m3-on-surface-var)">
            Tus datos viven localmente en IndexedDB ({{ store.pendingSyncCount() }} cambios en cola para futura sincronización con servidor).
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
            <label
              class="inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold cursor-pointer"
              style="background: var(--m3-surface-low); color: var(--m3-on-surface)"
            >
              <app-icon name="upload" [size]="15" />
              Importar JSON
              <input type="file" accept="application/json" class="hidden" (change)="onImportFile($event)" />
            </label>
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
  private readonly snack = inject(MatSnackBar);

  readonly swatches = PASTEL_SWATCHES;
  readonly activeTab = signal<SettingsTab>('categories');

  readonly tabs: { id: SettingsTab; label: string }[] = [
    { id: 'categories', label: 'Categorías' },
    { id: 'origins', label: 'Orígenes' },
    { id: 'cards', label: 'Tarjetas' },
    { id: 'general', label: 'General' },
  ];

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
  readonly newCatName = signal('');
  readonly newCatFlow = signal<CategoryFlow>('out');
  readonly newCatColor = signal(PASTEL_SWATCHES[0]);

  // Origin form
  readonly newOriginName = signal('');
  readonly newOriginKind = signal<OriginKind>('digital');
  readonly newOriginUsd = signal(false);
  readonly newOriginReconcile = signal(true);
  readonly newOriginColor = signal(PASTEL_SWATCHES[3]);

  // Card form
  readonly newCardName = signal('');
  readonly newCardClosing = signal(28);
  readonly newCardDue = signal(10);
  readonly newCardColor = signal(PASTEL_SWATCHES[5]);

  // Dollar manual override
  readonly manualOverrideInput = signal<number | null>(
    this.store.preferences().manualDollarOverride,
  );

  async addCategory(): Promise<void> {
    if (!this.newCatName().trim()) return;
    await this.store.saveCategory({
      name: this.newCatName(),
      defaultFlow: this.newCatFlow(),
      color: this.newCatColor(),
    });
    this.newCatName.set('');
    this.snack.open('Categoría agregada', 'OK', { duration: 1800 });
  }

  async addOrigin(): Promise<void> {
    if (!this.newOriginName().trim()) return;
    await this.store.saveOrigin({
      name: this.newOriginName(),
      kind: this.newOriginKind(),
      supportsArs: true,
      supportsUsd: this.newOriginUsd(),
      includeInReconciliation: this.newOriginReconcile(),
      color: this.newOriginColor(),
    });
    this.newOriginName.set('');
    this.snack.open('Origen agregado', 'OK', { duration: 1800 });
  }

  async addCard(): Promise<void> {
    if (!this.newCardName().trim()) return;
    await this.store.saveCreditCard({
      name: this.newCardName(),
      color: this.newCardColor(),
      closingDay: this.newCardClosing(),
      dueDay: this.newCardDue(),
      supportsArs: true,
      supportsUsd: true,
    });
    this.newCardName.set('');
    this.snack.open('Tarjeta agregada', 'OK', { duration: 1800 });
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
