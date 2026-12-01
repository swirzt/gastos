import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatSnackBar } from '@angular/material/snack-bar';
import { RouterLink } from '@angular/router';
import { FinanceStoreService, LEGACY_CARD_SENTINEL } from '../../core/services/finance-store.service';
import {
  analyzeExcelWorkbook,
  type CardColorHint,
  type ExcelWorkbookAnalysis,
  type FixedImportPaidMode,
  type ParsedExcelCardPurchase,
  resolveImportedFixedEntryStatus,
} from '../../core/utils/excel-import';
import { readXlsxBuffer } from '../../core/utils/xlsx-reader';
import { AppIconComponent } from '../../shared/components/app-icon.component';
import { MoneyDisplayComponent } from '../../shared/components/money-display.component';

@Component({
  selector: 'app-import',
  standalone: true,
  imports: [FormsModule, RouterLink, AppIconComponent, MoneyDisplayComponent],
  template: `
    <div class="space-y-4">
      <!-- Header -->
      <div class="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 class="text-xl md:text-2xl font-bold tracking-tight">Importar Excels Históricos</h1>
          <p class="text-xs md:text-sm" style="color: var(--m3-on-surface-var)">
            Migración asistida 100% local en tu navegador de <strong>Registro Gastos Mensuales.xlsx</strong> y <strong>Deudas Tarjeta.xlsx</strong>.
          </p>
        </div>
        <a
          routerLink="/configuracion"
          class="rounded-full px-3.5 py-2 text-xs font-bold no-underline"
          style="background: var(--m3-surface); border: 1px solid var(--m3-outline); color: var(--m3-on-surface)"
        >
          ← Configuración
        </a>
      </div>

      <!-- Selector de archivo -->
      <div class="m3-card p-5 space-y-3">
        <div class="flex items-center justify-between gap-3 flex-wrap">
          <div class="flex items-center gap-3">
            <div
              class="flex h-11 w-11 items-center justify-center rounded-2xl"
              style="background: var(--m3-primary-container); color: var(--m3-on-primary-container)"
            >
              <app-icon name="upload" [size]="20" />
            </div>
            <div>
              <div class="text-sm font-bold">
                {{ fileName() || 'Seleccioná un archivo Excel (.xlsx)' }}
              </div>
              <div class="text-xs" style="color: var(--m3-on-surface-var)">
                El archivo se procesa en tu dispositivo con previsualización, detección de colores y validación antes de guardar.
              </div>
            </div>
          </div>

          <label
            class="inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-xs font-bold cursor-pointer"
            style="background: var(--m3-primary); color: var(--m3-primary-fg)"
          >
            <app-icon name="upload" [size]="15" />
            Elegir .xlsx
            <input
              type="file"
              accept=".xlsx,.xls"
              (change)="onFileSelected($event)"
              class="hidden"
            />
          </label>
        </div>

        @if (parseError()) {
          <div
            class="rounded-2xl px-3.5 py-2.5 text-xs font-semibold"
            style="background: var(--m3-negative-bg); color: var(--m3-negative-fg)"
          >
            {{ parseError() }}
          </div>
        }
      </div>

      <!-- Resultado post-importación -->
      @if (importResult(); as res) {
        <div
          class="rounded-[22px] p-5 space-y-3"
          style="background: var(--m3-positive-bg); color: var(--m3-positive-fg)"
        >
          <div class="flex items-center gap-2 text-sm font-bold">
            <app-icon name="check-circle" [size]="18" />
            Importación completada
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
            <div>Movimientos: <strong>{{ res.importedTransactions }}</strong></div>
            <div>Fijos creados: <strong>{{ res.importedFixedExpenses }}</strong></div>
            <div>Registros fijos: <strong>{{ res.importedFixedEntries }}</strong></div>
            <div>Compras TC: <strong>{{ res.importedCardPurchases }}</strong></div>
            <div>Categorías nuevas: <strong>{{ res.createdCategories }}</strong></div>
            <div>Orígenes nuevos: <strong>{{ res.createdOrigins }}</strong></div>
          </div>
          <div class="flex gap-2 flex-wrap pt-1">
            <a
              routerLink="/movimientos"
              class="rounded-full px-3.5 py-1.5 text-xs font-bold no-underline"
              style="background: rgba(255,255,255,0.55); color: inherit"
            >
              Ver Movimientos →
            </a>
            <a
              routerLink="/tarjetas"
              class="rounded-full px-3.5 py-1.5 text-xs font-bold no-underline"
              style="background: rgba(255,255,255,0.55); color: inherit"
            >
              Ver Tarjetas →
            </a>
            <a
              routerLink="/fijos"
              class="rounded-full px-3.5 py-1.5 text-xs font-bold no-underline"
              style="background: rgba(255,255,255,0.55); color: inherit"
            >
              Ver Fijos →
            </a>
          </div>
        </div>
      }

      <!-- Previsualización del análisis -->
      @if (analysis(); as a) {
        <!-- Resumen de totales a importar -->
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div class="m3-card p-3.5">
            <div class="text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">
              Movimientos a importar
            </div>
            <div class="mt-1 text-lg font-bold tabular-nums">{{ selectedTransactions().length }}</div>
            @if (skippedCarryOverCount() > 0) {
              <div class="text-[10px]" style="color: var(--m3-on-surface-var)">
                {{ skippedCarryOverCount() }} arrastres omitidos
              </div>
            }
          </div>

          <div class="m3-card p-3.5">
            <div class="text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">
              Fijos mensuales
            </div>
            <div class="mt-1 text-lg font-bold tabular-nums">{{ selectedFixedRows().length }}</div>
          </div>

          <div class="m3-card p-3.5">
            <div class="text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">
              Compras en tarjeta
            </div>
            <div class="mt-1 text-lg font-bold tabular-nums">{{ selectedCardPurchases().length }}</div>
          </div>

          <div class="m3-card p-3.5">
            <div class="text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">
              Cat. / Orígenes detectados
            </div>
            <div class="mt-1 text-lg font-bold tabular-nums">
              {{ a.detectedCategories.length }} / {{ a.detectedOrigins.length }}
            </div>
          </div>
        </div>

        <!-- Hojas mensuales detectadas -->
        @if (a.monthlySheets.length > 0) {
          <div class="m3-card p-4 space-y-3">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <h2 class="text-sm font-bold">
                Hojas mensuales de movimientos ({{ a.monthlySheets.length }})
              </h2>
              <div class="flex gap-2 text-xs">
                <button
                  type="button"
                  (click)="toggleAllMonthly(true)"
                  class="font-bold bg-transparent border-0 cursor-pointer"
                  style="color: var(--m3-primary)"
                >
                  Todas
                </button>
                <button
                  type="button"
                  (click)="toggleAllMonthly(false)"
                  class="font-bold bg-transparent border-0 cursor-pointer"
                  style="color: var(--m3-on-surface-var)"
                >
                  Ninguna
                </button>
              </div>
            </div>

            <label
              class="flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 cursor-pointer"
              style="background: var(--m3-surface-low)"
            >
              <div>
                <div class="text-xs font-bold">
                  Omitir arrastres de meses posteriores ("Restante...", "Dolares Banco" repetido)
                </div>
                <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
                  Recomendado: en el libro continuo solo el primer mes lleva saldo inicial; así los saldos finales en ARS y USD quedan exactos sin duplicarse.
                </div>
              </div>
              <input
                type="checkbox"
                [ngModel]="skipCarryOverRows()"
                (ngModelChange)="skipCarryOverRows.set($event)"
                class="h-4 w-4 accent-[#4357A6]"
              />
            </label>

            <div class="flex flex-wrap gap-1.5">
              @for (s of a.monthlySheets; track s.name) {
                <button
                  type="button"
                  (click)="toggleSheet(s.name)"
                  class="rounded-full px-3 py-1.5 text-xs font-semibold cursor-pointer"
                  [style.background]="isSheetSelected(s.name) ? 'var(--m3-primary-container)' : 'var(--m3-surface-low)'"
                  [style.color]="isSheetSelected(s.name) ? 'var(--m3-on-primary-container)' : 'var(--m3-on-surface-var)'"
                  [style.border]="isSheetSelected(s.name) ? '1.5px solid var(--m3-primary)' : '1px solid transparent'"
                >
                  {{ s.name }} ({{ s.txCount }})
                </button>
              }
            </div>

            <!-- Validación de totales ARS y USD -->
            <div
              class="rounded-2xl p-3 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs"
              style="background: var(--m3-surface-low)"
            >
              <div>
                <div class="text-[10px]" style="color: var(--m3-on-surface-var)">Ingresos ARS</div>
                <strong style="color: var(--m3-positive-fg)">
                  <app-money [minorUnits]="previewTotals().inArs" currency="ARS" />
                </strong>
              </div>
              <div>
                <div class="text-[10px]" style="color: var(--m3-on-surface-var)">Salidas ARS</div>
                <strong style="color: var(--m3-negative-fg)">
                  <app-money [minorUnits]="previewTotals().outArs" currency="ARS" />
                </strong>
              </div>
              <div>
                <div class="text-[10px]" style="color: var(--m3-on-surface-var)">Saldo neto ARS</div>
                <strong>
                  <app-money [minorUnits]="previewTotals().inArs - previewTotals().outArs" currency="ARS" />
                </strong>
              </div>
              <div>
                <div class="text-[10px]" style="color: var(--m3-on-surface-var)">Saldo neto USD</div>
                <strong style="color: var(--m3-usd-fg)">
                  <app-money [minorUnits]="previewTotals().inUsd - previewTotals().outUsd" currency="USD" />
                </strong>
              </div>
            </div>
          </div>
        }

        <!-- Hojas de Fijos Mensuales -->
        @if (a.fixedSheets.length > 0) {
          <div class="m3-card p-4 space-y-3">
            <h2 class="text-sm font-bold">Hojas de Fijos Mensuales ({{ a.fixedSheets.length }})</h2>
            <p class="text-[11px]" style="color: var(--m3-on-surface-var)">
              Solo se importan nombres de servicios y montos mensuales (las notas o credenciales nunca se importan).
            </p>
            <div class="flex flex-wrap gap-1.5">
              @for (s of a.fixedSheets; track s.name) {
                <button
                  type="button"
                  (click)="toggleSheet(s.name)"
                  class="rounded-full px-3 py-1.5 text-xs font-semibold cursor-pointer"
                  [style.background]="isSheetSelected(s.name) ? 'var(--m3-amber-bg)' : 'var(--m3-surface-low)'"
                  [style.color]="isSheetSelected(s.name) ? 'var(--m3-amber-fg)' : 'var(--m3-on-surface-var)'"
                  [style.border]="isSheetSelected(s.name) ? '1.5px solid var(--m3-amber-fg)' : '1px solid transparent'"
                >
                  {{ s.name }} ({{ s.itemCount }} ítems)
                </button>
              }
            </div>

            <div class="rounded-2xl px-3.5 py-2.5 space-y-2" style="background: var(--m3-surface-low)">
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <div class="text-xs font-bold">Estado inicial de los meses importados</div>
                  <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
                    Marcar como pagados no crea movimientos duplicados en el libro diario.
                  </div>
                </div>
                <select
                  [ngModel]="fixedPaidMode()"
                  (ngModelChange)="fixedPaidMode.set($event)"
                  class="rounded-xl px-2.5 py-1.5 text-xs font-bold outline-none"
                  style="background: var(--m3-surface); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
                >
                  <option value="through_current">Mes actual y anteriores → Pagados</option>
                  <option value="before_current">Solo meses anteriores → Pagados</option>
                  <option value="all_pending">Todos → Pendientes</option>
                </select>
              </div>
              <div class="text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">
                Vista previa:
                <span style="color: var(--m3-positive-fg)">{{ fixedPreviewStatusCounts().paid }} pagados</span>
                ·
                <span style="color: var(--m3-amber-fg)">{{ fixedPreviewStatusCounts().pending }} pendientes</span>
              </div>
            </div>
          </div>
        }

        <!-- Hojas de Deudas Tarjeta + Mapeo por color e individual -->
        @if (a.cardSheets.length > 0) {
          <div class="m3-card p-4 space-y-3.5">
            <h2 class="text-sm font-bold">Hojas de Deudas Tarjeta ({{ a.cardSheets.length }})</h2>
            <p class="text-[11px]" style="color: var(--m3-on-surface-var)">
              Detectamos los colores de las filas del Excel (ej. Amarillo → MercadoPago, Naranja → BBVA). Podés ajustar la tarjeta por color o por compra individual abajo.
            </p>

            <div class="flex flex-wrap gap-1.5">
              @for (s of a.cardSheets; track s.name) {
                <button
                  type="button"
                  (click)="toggleSheet(s.name)"
                  class="rounded-full px-3 py-1.5 text-xs font-semibold cursor-pointer"
                  [style.background]="isSheetSelected(s.name) ? 'var(--m3-terracotta-bg)' : 'var(--m3-surface-low)'"
                  [style.color]="isSheetSelected(s.name) ? 'var(--m3-terracotta-fg)' : 'var(--m3-on-surface-var)'"
                  [style.border]="isSheetSelected(s.name) ? '1.5px solid var(--m3-terracotta-fg)' : '1px solid transparent'"
                >
                  {{ s.name }} · {{ s.currency }} ({{ s.purchaseCount }})
                </button>
              }
            </div>

            <!-- Mapeo por color detectado -->
            @if (selectedCardColors().length > 0) {
              <div class="rounded-2xl p-3 space-y-2" style="background: var(--m3-surface-low)">
                <div class="text-xs font-bold">Asignar tarjeta según color de fila</div>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  @for (c of selectedCardColors(); track c.hex) {
                    <div
                      class="flex items-center justify-between gap-2 rounded-xl px-3 py-2"
                      style="background: var(--m3-surface); border: 1px solid var(--m3-outline)"
                    >
                      <div class="flex items-center gap-2 min-w-0">
                        <span
                          class="h-3.5 w-3.5 rounded-full shrink-0 border"
                          [style.background]="c.hex === 'NONE' ? 'var(--m3-outline)' : '#' + c.hex"
                          style="border-color: var(--m3-outline)"
                        ></span>
                        <span class="text-xs font-semibold truncate">
                          {{ c.label }} ({{ c.count }})
                        </span>
                      </div>
                      <select
                        [ngModel]="colorToCardId()[c.hex] ?? defaultCardId()"
                        (ngModelChange)="setColorCardMapping(c.hex, $event)"
                        class="rounded-xl px-2 py-1 text-[11px] font-bold outline-none shrink-0"
                        style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
                      >
                        @for (card of store.activeCreditCards(); track card.id) {
                          <option [value]="card.id">{{ card.name }}</option>
                        }
                        <option [value]="legacyCardSentinel">Tarjeta Histórica (Legacy)</option>
                      </select>
                    </div>
                  }
                </div>
              </div>
            }

            <label
              class="flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 cursor-pointer"
              style="background: var(--m3-surface-low)"
            >
              <div>
                <div class="text-xs font-semibold">Marcar cuotas pasadas (y celdas verdes) como Pagadas</div>
                <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
                  Las celdas en verde y meses anteriores al mes actual se importan liquidadas.
                </div>
              </div>
              <input
                type="checkbox"
                [ngModel]="markPastInstallmentsPaid()"
                (ngModelChange)="markPastInstallmentsPaid.set($event)"
                class="h-4 w-4 accent-[#4357A6]"
              />
            </label>

            <!-- Detalle editable por compra (priorizando las que tienen cuotas pendientes o recientes) -->
            @if (selectedCardPurchases().length > 0) {
              <div class="space-y-1.5">
                <div class="flex items-center justify-between">
                  <span class="text-xs font-bold" style="color: var(--m3-on-surface-var)">
                    Compras con cuotas pendientes / activas ({{ editablePendingPurchases().length }})
                  </span>
                  <button
                    type="button"
                    (click)="showAllCardPurchases.set(!showAllCardPurchases())"
                    class="text-[11px] font-bold bg-transparent border-0 cursor-pointer"
                    style="color: var(--m3-primary)"
                  >
                    {{ showAllCardPurchases() ? 'Ver solo pendientes' : 'Ver las ' + selectedCardPurchases().length + ' compras' }}
                  </button>
                </div>

                <div
                  class="max-h-72 overflow-y-auto rounded-2xl divide-y"
                  style="border: 1px solid var(--m3-outline)"
                >
                  @for (p of visibleCardPurchases(); track p.key) {
                    <div class="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                      <div class="flex items-center gap-2 min-w-0 flex-1">
                        <span
                          class="h-3 w-3 rounded-full shrink-0 border"
                          [style.background]="p.rowColorHex ? '#' + p.rowColorHex : 'var(--m3-outline)'"
                          style="border-color: var(--m3-outline)"
                        ></span>
                        <div class="min-w-0">
                          <div class="font-semibold truncate">{{ p.description }}</div>
                          <div class="text-[10px]" style="color: var(--m3-on-surface-var)">
                            {{ p.installments.length }} {{ p.installments.length === 1 ? 'pago' : 'cuotas' }} ·
                            <app-money [minorUnits]="p.totalAmountMinorUnits" [currency]="p.currency" />
                          </div>
                        </div>
                      </div>
                      <select
                        [ngModel]="resolveCardIdForPurchase(p)"
                        (ngModelChange)="setPurchaseCardOverride(p.key, $event)"
                        class="rounded-xl px-2 py-1 text-[11px] font-bold outline-none shrink-0"
                        style="background: var(--m3-surface-low); color: var(--m3-on-surface); border: 1px solid var(--m3-outline)"
                      >
                        @for (card of store.activeCreditCards(); track card.id) {
                          <option [value]="card.id">{{ card.name }}</option>
                        }
                        <option [value]="legacyCardSentinel">Tarjeta Histórica (Legacy)</option>
                      </select>
                    </div>
                  }
                </div>
              </div>
            }
          </div>
        }

        <!-- Muestra de primeros movimientos -->
        @if (selectedTransactions().length > 0) {
          <div class="m3-card p-4 space-y-2">
            <h3 class="text-xs font-bold uppercase tracking-wide" style="color: var(--m3-on-surface-var)">
              Muestra previa (primeros 10 movimientos)
            </h3>
            <div class="divide-y text-xs" style="border-color: var(--m3-outline)">
              @for (tx of selectedTransactions().slice(0, 10); track $index) {
                <div class="flex items-center justify-between py-2 gap-2">
                  <div class="min-w-0">
                    <span class="font-semibold">{{ tx.description }}</span>
                    <span class="ml-1.5 text-[11px]" style="color: var(--m3-on-surface-var)">
                      {{ tx.date }} · {{ tx.categoryName || 'Sin cat.' }} · {{ tx.originName }}
                    </span>
                  </div>
                  <strong
                    class="shrink-0 tabular-nums"
                    [style.color]="tx.type === 'in' ? 'var(--m3-positive-fg)' : 'var(--m3-negative-fg)'"
                  >
                    <app-money
                      [minorUnits]="tx.type === 'out' ? -tx.amountMinorUnits : tx.amountMinorUnits"
                      [currency]="tx.currency"
                      [showSign]="tx.type === 'in'"
                    />
                  </strong>
                </div>
              }
            </div>
          </div>
        }

        <!-- Botón Confirmar -->
        <button
          type="button"
          (click)="confirmImport()"
          [disabled]="importing() || totalToImport() === 0"
          class="w-full rounded-full py-3.5 text-sm font-bold border-0 cursor-pointer disabled:opacity-40"
          style="background: var(--m3-positive-fg); color: #FFFFFF"
        >
          {{ importing() ? 'Importando...' : 'Confirmar importación (' + totalToImport() + ' registros)' }}
        </button>
      }
    </div>
  `,
})
export class ImportComponent {
  readonly store = inject(FinanceStoreService);
  private readonly snack = inject(MatSnackBar);
  readonly legacyCardSentinel = LEGACY_CARD_SENTINEL;

  readonly fileName = signal<string>('');
  readonly parseError = signal<string | null>(null);
  readonly analysis = signal<ExcelWorkbookAnalysis | null>(null);
  readonly selectedSheets = signal<Set<string>>(new Set());
  readonly skipCarryOverRows = signal<boolean>(true);
  readonly markPastInstallmentsPaid = signal<boolean>(true);
  readonly fixedPaidMode = signal<FixedImportPaidMode>('through_current');
  readonly showAllCardPurchases = signal<boolean>(false);

  /** Mapeo por color hex (ej. 'FFFF00' -> id Tarjeta MP, 'FF9900' -> id Tarjeta BBVA). */
  readonly colorToCardId = signal<Record<string, string>>({});
  /** Override manual individual por purchase.key -> cardId. */
  readonly purchaseCardOverrides = signal<Record<string, string>>({});

  readonly importing = signal<boolean>(false);
  readonly importResult = signal<{
    importedTransactions: number;
    importedFixedExpenses: number;
    importedFixedEntries: number;
    importedCardPurchases: number;
    createdCategories: number;
    createdOrigins: number;
  } | null>(null);

  readonly defaultCardId = computed(() => this.store.activeCreditCards()[0]?.id ?? '');

  readonly selectedTransactions = computed(() => {
    const a = this.analysis();
    if (!a) return [];
    const sel = this.selectedSheets();
    const skipCarry = this.skipCarryOverRows();
    return a.transactions.filter((t) => sel.has(t.sheetName) && (!skipCarry || !t.isCarryOver));
  });

  readonly skippedCarryOverCount = computed(() => {
    const a = this.analysis();
    if (!a || !this.skipCarryOverRows()) return 0;
    const sel = this.selectedSheets();
    return a.transactions.filter((t) => sel.has(t.sheetName) && t.isCarryOver).length;
  });

  readonly selectedFixedRows = computed(() => {
    const a = this.analysis();
    if (!a) return [];
    const sel = this.selectedSheets();
    return a.fixedRows.filter((f) => sel.has(f.sheetName));
  });

  readonly fixedPreviewStatusCounts = computed(() => {
    const mode = this.fixedPaidMode();
    const now = new Date();
    const cy = now.getFullYear();
    const cm = now.getMonth() + 1;
    let paid = 0;
    let pending = 0;
    for (const row of this.selectedFixedRows()) {
      for (const m of row.monthlyAmounts) {
        if (resolveImportedFixedEntryStatus(row.year, m.month, cy, cm, mode) === 'paid') paid++;
        else pending++;
      }
    }
    return { paid, pending };
  });

  readonly selectedCardPurchases = computed(() => {
    const a = this.analysis();
    if (!a) return [];
    const sel = this.selectedSheets();
    return a.cardPurchases.filter((p) => sel.has(p.sheetName));
  });

  readonly selectedCardColors = computed(() => {
    const list = this.selectedCardPurchases();
    const counts = new Map<string, { hex: string; label: string; hint: CardColorHint; count: number }>();
    const allMeta = new Map((this.analysis()?.detectedCardColors ?? []).map((c) => [c.hex, c]));
    for (const p of list) {
      const hex = p.rowColorHex ?? 'NONE';
      const existing = counts.get(hex);
      if (existing) {
        existing.count++;
      } else {
        const meta = allMeta.get(hex);
        counts.set(hex, {
          hex,
          label: meta?.label ?? (hex === 'NONE' ? 'Sin color' : `Color #${hex}`),
          hint: p.colorHint,
          count: 1,
        });
      }
    }
    return [...counts.values()].sort((a, b) => b.count - a.count);
  });

  readonly editablePendingPurchases = computed(() => {
    const now = new Date();
    const cy = now.getFullYear();
    const cm = now.getMonth() + 1;
    return this.selectedCardPurchases().filter((p) =>
      p.installments.some(
        (i) => !i.isPaidByColor && (i.year > cy || (i.year === cy && i.month >= cm)),
      ),
    );
  });

  readonly visibleCardPurchases = computed(() => {
    if (this.showAllCardPurchases() || this.editablePendingPurchases().length === 0) {
      return this.selectedCardPurchases();
    }
    return this.editablePendingPurchases();
  });

  readonly totalToImport = computed(
    () =>
      this.selectedTransactions().length +
      this.selectedFixedRows().length +
      this.selectedCardPurchases().length,
  );

  readonly previewTotals = computed(() => {
    let inArs = 0;
    let outArs = 0;
    let inUsd = 0;
    let outUsd = 0;
    for (const tx of this.selectedTransactions()) {
      if (tx.currency === 'USD') {
        if (tx.type === 'in') inUsd += tx.amountMinorUnits;
        else outUsd += tx.amountMinorUnits;
      } else {
        if (tx.type === 'in') inArs += tx.amountMinorUnits;
        else outArs += tx.amountMinorUnits;
      }
    }
    return { inArs, outArs, inUsd, outUsd };
  });

  async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    this.parseError.set(null);
    this.importResult.set(null);
    this.fileName.set(file.name);

    try {
      const buffer = await file.arrayBuffer();
      const rawSheets = readXlsxBuffer(buffer);
      const analyzed = analyzeExcelWorkbook(rawSheets);
      if (analyzed.kind === 'unknown') {
        this.parseError.set(
          'No se detectaron hojas con el formato esperado de Registro Gastos Mensuales ni Deudas Tarjeta.',
        );
        this.analysis.set(null);
        return;
      }

      const defaultSelected = new Set<string>();
      for (const s of analyzed.monthlySheets) defaultSelected.add(s.name);
      for (const s of analyzed.fixedSheets) defaultSelected.add(s.name);
      for (const s of analyzed.cardSheets) {
        if (s.recommended) defaultSelected.add(s.name);
      }

      this.analysis.set(analyzed);
      this.selectedSheets.set(defaultSelected);
      this.purchaseCardOverrides.set({});
      this.initColorMappings(analyzed);
    } catch (err) {
      this.parseError.set(
        err instanceof Error ? err.message : 'No se pudo leer el archivo Excel.',
      );
      this.analysis.set(null);
    } finally {
      input.value = '';
    }
  }

  resolveCardIdForPurchase(p: ParsedExcelCardPurchase): string {
    const override = this.purchaseCardOverrides()[p.key];
    if (override) return override;
    const hexKey = p.rowColorHex ?? 'NONE';
    return this.colorToCardId()[hexKey] ?? this.defaultCardId();
  }

  setColorCardMapping(hexKey: string, cardId: string): void {
    this.colorToCardId.set({ ...this.colorToCardId(), [hexKey]: cardId });
  }

  setPurchaseCardOverride(purchaseKey: string, cardId: string): void {
    this.purchaseCardOverrides.set({ ...this.purchaseCardOverrides(), [purchaseKey]: cardId });
  }

  isSheetSelected(name: string): boolean {
    return this.selectedSheets().has(name);
  }

  toggleSheet(name: string): void {
    const next = new Set(this.selectedSheets());
    if (next.has(name)) next.delete(name);
    else next.add(name);
    this.selectedSheets.set(next);
  }

  toggleAllMonthly(selected: boolean): void {
    const a = this.analysis();
    if (!a) return;
    const next = new Set(this.selectedSheets());
    for (const s of a.monthlySheets) {
      if (selected) next.add(s.name);
      else next.delete(s.name);
    }
    this.selectedSheets.set(next);
  }

  async confirmImport(): Promise<void> {
    if (this.importing() || this.totalToImport() === 0) return;
    this.importing.set(true);
    try {
      const mappedPurchases = this.selectedCardPurchases().map((p) => ({
        ...p,
        targetCardId: this.resolveCardIdForPurchase(p),
      }));

      const res = await this.store.importExcelData({
        transactions: this.selectedTransactions(),
        fixedRows: this.selectedFixedRows(),
        cardPurchases: mappedPurchases,
        markPastInstallmentsPaid: this.markPastInstallmentsPaid(),
        fixedPaidMode: this.fixedPaidMode(),
      });
      this.importResult.set(res);
      this.snack.open('Datos importados correctamente', 'OK', { duration: 3000 });
    } catch (err) {
      this.parseError.set(err instanceof Error ? err.message : 'Error durante la importación.');
    } finally {
      this.importing.set(false);
    }
  }

  private initColorMappings(analyzed: ExcelWorkbookAnalysis): void {
    const cards = this.store.activeCreditCards();
    const mpCard = cards.find((c) => c.name.toLowerCase().includes('mercado') || c.name.toLowerCase().includes('mp'));
    const bbvaCard = cards.find((c) => c.name.toLowerCase().includes('bbva'));

    const map: Record<string, string> = {};
    for (const c of analyzed.detectedCardColors) {
      if (c.hint === 'mercadopago' && mpCard) map[c.hex] = mpCard.id;
      else if (c.hint === 'bbva' && bbvaCard) map[c.hex] = bbvaCard.id;
      else map[c.hex] = LEGACY_CARD_SENTINEL;
    }
    this.colorToCardId.set(map);
  }
}
