import { Component, computed, inject, signal } from '@angular/core';
import { MatBottomSheet } from '@angular/material/bottom-sheet';
import { MatSnackBar } from '@angular/material/snack-bar';
import { type ExpenseGroup } from '../../core/models/finance.models';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import {
  computeGroupSummary,
  type ExpenseGroupSummary,
  type OwedToMeItem,
  partitionExpenseGroupSummaries,
} from '../../core/utils/phase3-calculations';
import { AppIconComponent } from '../../shared/components/app-icon.component';
import { MoneyDisplayComponent } from '../../shared/components/money-display.component';
import { TransactionFormSheetComponent } from '../../shared/components/transaction-form-sheet.component';
import { GroupFormSheetComponent } from './group-form-sheet.component';
import { ReimbursementLinkSheetComponent } from './reimbursement-link-sheet.component';

type GroupsTab = 'groups' | 'owed' | 'links';

@Component({
  selector: 'app-groups',
  standalone: true,
  imports: [AppIconComponent, MoneyDisplayComponent],
  template: `
    <div class="space-y-4">
      <!-- Header -->
      <div class="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 class="text-xl md:text-2xl font-bold tracking-tight">Gastos compartidos</h1>
          <p class="text-xs md:text-sm" style="color: var(--m3-on-surface-var)">
            Agrupá gastos entre varios, controlá qué te deben y calculá tu costo neto real.
          </p>
        </div>
        <div class="flex items-center gap-2">
          <button
            type="button"
            (click)="openReimbursement()"
            class="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold border-0 cursor-pointer"
            style="background: var(--m3-positive-bg); color: var(--m3-positive-fg)"
          >
            <app-icon name="arrow-down" [size]="14" />
            Devolución
          </button>
          <button
            type="button"
            (click)="openNewGroup()"
            class="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold border-0 cursor-pointer"
            style="background: var(--m3-primary); color: var(--m3-primary-fg)"
          >
            <app-icon name="plus" [size]="15" />
            Nuevo grupo
          </button>
        </div>
      </div>

      <!-- KPIs -->
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div
          class="rounded-[22px] p-4"
          style="background: var(--m3-lavender-bg); color: var(--m3-lavender-fg)"
        >
          <div class="text-[11px] font-semibold opacity-85">Me deben (pendiente)</div>
          <div class="mt-1 text-xl font-bold">
            <app-money [minorUnits]="store.owedToMe().totalPendingArs" currency="ARS" />
          </div>
          @if (store.owedToMe().totalPendingUsd > 0) {
            <div class="text-xs font-bold">
              + <app-money [minorUnits]="store.owedToMe().totalPendingUsd" currency="USD" />
            </div>
          }
        </div>

        <div class="m3-card p-4">
          <div class="text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">
            Grupos abiertos
          </div>
          <div class="mt-1 text-xl font-bold tabular-nums">
            {{ openGroupSummaries().length }}
          </div>
          <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
            @if (settledGroupSummaries().length > 0) {
              {{ settledGroupSummaries().length }} saldado{{ settledGroupSummaries().length === 1 ? '' : 's' }} · {{ store.activeExpenseGroups().length }} totales
            } @else {
              {{ store.activeExpenseGroups().length }} totales registrados
            }
          </div>
        </div>

        <div class="m3-card p-4">
          <div class="text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">
            Devoluciones vinculadas
          </div>
          <div class="mt-1 text-xl font-bold tabular-nums" style="color: var(--m3-positive-fg)">
            {{ store.activeReimbursementLinks().length }}
          </div>
          <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
            Descontadas en Estadísticas Netas
          </div>
        </div>
      </div>

      <!-- Tabs -->
      <div class="grid grid-cols-3 gap-1 rounded-full p-1" style="background: var(--m3-surface-low)">
        <button
          type="button"
          (click)="activeTab.set('groups')"
          class="rounded-full py-2 text-xs font-bold border-0 cursor-pointer transition"
          [style.background]="activeTab() === 'groups' ? 'var(--m3-surface)' : 'transparent'"
          [style.color]="activeTab() === 'groups' ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-var)'"
        >
          Grupos ({{ openGroupSummaries().length }})
        </button>
        <button
          type="button"
          (click)="activeTab.set('owed')"
          class="rounded-full py-2 text-xs font-bold border-0 cursor-pointer transition"
          [style.background]="activeTab() === 'owed' ? 'var(--m3-surface)' : 'transparent'"
          [style.color]="activeTab() === 'owed' ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-var)'"
        >
          Me deben ({{ store.owedToMe().items.length }})
        </button>
        <button
          type="button"
          (click)="activeTab.set('links')"
          class="rounded-full py-2 text-xs font-bold border-0 cursor-pointer transition"
          [style.background]="activeTab() === 'links' ? 'var(--m3-surface)' : 'transparent'"
          [style.color]="activeTab() === 'links' ? 'var(--m3-on-surface)' : 'var(--m3-on-surface-var)'"
        >
          Devoluciones ({{ store.activeReimbursementLinks().length }})
        </button>
      </div>

      <!-- TAB 1: GRUPOS COMPARTIDOS -->
      @if (activeTab() === 'groups') {
        @if (groupSummaries().length === 0) {
          <div class="m3-card p-6 text-center space-y-3">
            <div
              class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl"
              style="background: var(--m3-lavender-bg); color: var(--m3-lavender-fg)"
            >
              <app-icon name="users" [size]="22" />
            </div>
            <div>
              <p class="text-sm font-bold">Todavía no creaste grupos compartidos</p>
              <p class="mt-1 text-xs" style="color: var(--m3-on-surface-var)">
                Creá un grupo (ej: "Regalo recibida", "Asado y padel" o "Viaje VGB") para asociar varios gastos de distintas categorías y prorratear las devoluciones.
              </p>
            </div>
            <button
              type="button"
              (click)="openNewGroup()"
              class="rounded-full px-4 py-2 text-xs font-bold border-0 cursor-pointer"
              style="background: var(--m3-primary-container); color: var(--m3-on-primary-container)"
            >
              + Crear primer grupo
            </button>
          </div>
        } @else {
          <div class="space-y-4">
            <!-- Grupos abiertos -->
            @if (openGroupSummaries().length === 0) {
              <div class="m3-card p-5 text-center space-y-2.5">
                <div
                  class="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl"
                  style="background: var(--m3-positive-bg); color: var(--m3-positive-fg)"
                >
                  <app-icon name="check-circle" [size]="20" />
                </div>
                <div>
                  <p class="text-sm font-bold">No tenés grupos abiertos</p>
                  <p class="mt-0.5 text-xs" style="color: var(--m3-on-surface-var)">
                    Todos tus grupos están saldados. Creá uno nuevo o revisá el historial abajo.
                  </p>
                </div>
                <button
                  type="button"
                  (click)="openNewGroup()"
                  class="rounded-full px-4 py-2 text-xs font-bold border-0 cursor-pointer"
                  style="background: var(--m3-primary-container); color: var(--m3-on-primary-container)"
                >
                  + Nuevo grupo
                </button>
              </div>
            } @else {
              <div class="space-y-3">
                @for (summary of openGroupSummaries(); track summary.group.id) {
                  <div class="m3-card overflow-hidden">
                    <!-- Header del grupo -->
                    <div class="p-4 space-y-3">
                      <div class="flex items-start justify-between gap-2 flex-wrap">
                        <button
                          type="button"
                          (click)="toggleExpand(summary.group.id)"
                          class="text-left bg-transparent border-0 cursor-pointer p-0 flex-1 min-w-0"
                          style="color: var(--m3-on-surface)"
                        >
                          <div class="flex items-center gap-2 flex-wrap">
                            <span class="text-base font-bold">{{ summary.group.name }}</span>
                            <span
                              class="rounded-full px-2.5 py-0.5 text-[10px] font-bold"
                              style="background: var(--m3-amber-bg); color: var(--m3-amber-fg)"
                            >
                              Abierto
                            </span>
                          </div>
                          <div class="mt-0.5 text-xs" style="color: var(--m3-on-surface-var)">
                            {{ summary.group.date }} · {{ summary.transactions.length + summary.purchases.length }} gastos · {{ summary.links.length }} devoluciones
                          </div>
                        </button>

                        <div class="flex items-center gap-1.5">
                          <button
                            type="button"
                            (click)="openEditGroup(summary.group)"
                            class="flex h-8 w-8 items-center justify-center rounded-full border-0 cursor-pointer"
                            style="background: var(--m3-surface-low); color: var(--m3-on-surface-var)"
                            title="Editar grupo"
                          >
                            <app-icon name="edit" [size]="14" />
                          </button>
                          <button
                            type="button"
                            (click)="toggleGroupStatus(summary.group)"
                            class="rounded-full px-3 py-1.5 text-[11px] font-bold border-0 cursor-pointer"
                            style="background: var(--m3-surface-low); color: var(--m3-on-surface)"
                          >
                            Saldar
                          </button>
                        </div>
                      </div>

                      <!-- Métricas Pagado / Recuperado / Costo Neto Real -->
                      <div class="grid grid-cols-3 gap-2">
                        <div class="rounded-2xl p-2.5" style="background: var(--m3-surface-low)">
                          <div class="text-[10px] font-semibold" style="color: var(--m3-on-surface-var)">
                            Pagado
                          </div>
                          <div class="mt-0.5 text-sm font-bold">
                            <app-money [minorUnits]="summary.totalPaidArs" currency="ARS" />
                          </div>
                          @if (summary.totalPaidUsd > 0) {
                            <div class="text-[10px] font-bold" style="color: var(--m3-usd-fg)">
                              + <app-money [minorUnits]="summary.totalPaidUsd" currency="USD" />
                            </div>
                          }
                        </div>

                        <div class="rounded-2xl p-2.5" style="background: var(--m3-positive-bg); color: var(--m3-positive-fg)">
                          <div class="text-[10px] font-semibold opacity-80">Recuperado</div>
                          <div class="mt-0.5 text-sm font-bold">
                            <app-money [minorUnits]="summary.totalReimbursedArs" currency="ARS" />
                          </div>
                          @if (summary.totalReimbursedUsd > 0) {
                            <div class="text-[10px] font-bold">
                              + <app-money [minorUnits]="summary.totalReimbursedUsd" currency="USD" />
                            </div>
                          }
                        </div>

                        <div class="rounded-2xl p-2.5" style="background: var(--m3-lavender-bg); color: var(--m3-lavender-fg)">
                          <div class="text-[10px] font-semibold opacity-80">Tu costo neto</div>
                          <div class="mt-0.5 text-sm font-bold">
                            <app-money [minorUnits]="summary.netCostArs" currency="ARS" />
                          </div>
                          @if (summary.totalPaidUsd > 0 || summary.totalReimbursedUsd > 0) {
                            <div class="text-[10px] font-bold">
                              + <app-money [minorUnits]="summary.netCostUsd" currency="USD" />
                            </div>
                          }
                        </div>
                      </div>

                      @if (summary.pendingToCollectArs > 0) {
                        <div
                          class="rounded-xl px-3 py-2 text-xs flex items-center justify-between"
                          style="background: var(--m3-amber-bg); color: var(--m3-amber-fg)"
                        >
                          <span>Falta cobrar (sobre esperado)</span>
                          <strong class="tabular-nums">
                            <app-money [minorUnits]="summary.pendingToCollectArs" currency="ARS" />
                          </strong>
                        </div>
                      }

                      <!-- Prorrateo por categoría -->
                      @if (summary.categorySharesArs.length > 0) {
                        <div class="space-y-1.5 pt-1">
                          <div class="text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">
                            Desglose y prorrateo por categoría
                          </div>
                          @for (share of summary.categorySharesArs; track share.categoryName) {
                            <div class="flex items-center justify-between gap-2 text-xs">
                              <div class="flex items-center gap-2 min-w-0">
                                <span
                                  class="h-2.5 w-2.5 rounded-full shrink-0"
                                  [style.background]="share.color"
                                ></span>
                                <span class="truncate font-semibold">{{ share.categoryName }}</span>
                                <span class="text-[11px]" style="color: var(--m3-on-surface-var)">
                                  ({{ (share.weight * 100).toFixed(0) }}%)
                                </span>
                              </div>
                              <div class="text-right shrink-0 tabular-nums">
                                <span class="font-bold">
                                  <app-money [minorUnits]="share.netMinorUnits" currency="ARS" />
                                </span>
                                @if (share.proratedReimbursedMinorUnits > 0) {
                                  <span class="text-[10px] ml-1" style="color: var(--m3-on-surface-var)">
                                    (bruto <app-money [minorUnits]="share.paidMinorUnits" currency="ARS" />)
                                  </span>
                                }
                              </div>
                            </div>
                          }
                        </div>
                      }
                    </div>

                    <!-- Detalle expandido (gastos + devoluciones) -->
                    @if (expandedGroupId() === summary.group.id) {
                      <div
                        class="px-4 py-3 space-y-3 text-xs"
                        style="border-top: 1px solid var(--m3-outline); background: var(--m3-surface-low)"
                      >
                        @if (summary.group.notes) {
                          <p class="m-0 text-[11px]" style="color: var(--m3-on-surface-var)">
                            {{ summary.group.notes }}
                          </p>
                        }

                        @if (summary.transactions.length > 0 || summary.purchases.length > 0) {
                          <div>
                            <div class="mb-1 font-bold" style="color: var(--m3-on-surface-var)">
                              Gastos del grupo
                            </div>
                            <div class="space-y-1">
                              @for (tx of summary.transactions; track tx.id) {
                                <div class="flex items-center justify-between gap-2">
                                  <span class="truncate">{{ tx.date }} · {{ tx.description }}</span>
                                  <strong class="tabular-nums shrink-0">
                                    <app-money [minorUnits]="tx.amountMinorUnits" [currency]="tx.currency" />
                                  </strong>
                                </div>
                              }
                              @for (p of summary.purchases; track p.id) {
                                <div class="flex items-center justify-between gap-2">
                                  <span class="truncate">Tarjeta · {{ p.description }} ({{ p.installmentsCount }} cuotas)</span>
                                  <strong class="tabular-nums shrink-0">
                                    <app-money [minorUnits]="p.totalAmountMinorUnits" [currency]="p.currency" />
                                  </strong>
                                </div>
                              }
                            </div>
                          </div>
                        }

                        @if (summary.links.length > 0) {
                          <div>
                            <div class="mb-1 font-bold" style="color: var(--m3-positive-fg)">
                              Devoluciones recibidas
                            </div>
                            <div class="space-y-1">
                              @for (l of summary.links; track l.id) {
                                <div class="flex items-center justify-between gap-2">
                                  <span class="truncate">{{ l.personName || 'Devolución' }}</span>
                                  <strong class="tabular-nums shrink-0" style="color: var(--m3-positive-fg)">
                                    +<app-money [minorUnits]="l.allocatedAmountMinorUnits" currency="ARS" />
                                  </strong>
                                </div>
                              }
                            </div>
                          </div>
                        }
                      </div>
                    }

                    <!-- Acciones del grupo -->
                    <div
                      class="px-4 py-2.5 flex items-center justify-between gap-2 flex-wrap"
                      style="border-top: 1px solid var(--m3-outline); background: var(--m3-surface-low)"
                    >
                      <div class="flex items-center gap-2">
                        <button
                          type="button"
                          (click)="addExpenseToGroup(summary.group)"
                          class="rounded-full px-3 py-1.5 text-xs font-bold border-0 cursor-pointer"
                          style="background: var(--m3-surface); color: var(--m3-on-surface)"
                        >
                          + Gasto
                        </button>
                        <button
                          type="button"
                          (click)="openReimbursementForGroup(summary)"
                          class="rounded-full px-3 py-1.5 text-xs font-bold border-0 cursor-pointer"
                          style="background: var(--m3-positive-bg); color: var(--m3-positive-fg)"
                        >
                          + Devolución
                        </button>
                      </div>

                      <button
                        type="button"
                        (click)="toggleExpand(summary.group.id)"
                        class="text-xs font-bold bg-transparent border-0 cursor-pointer"
                        style="color: var(--m3-primary)"
                      >
                        {{ expandedGroupId() === summary.group.id ? 'Ocultar detalle' : 'Ver detalle' }}
                      </button>
                    </div>
                  </div>
                }
              </div>
            }

            <!-- Sección colapsable de grupos saldados -->
            @if (settledGroupSummaries().length > 0) {
              <div class="m3-card overflow-hidden">
                <button
                  type="button"
                  (click)="toggleSettledSection()"
                  [attr.aria-expanded]="settledSectionExpanded()"
                  class="w-full p-4 flex items-center justify-between gap-3 text-left bg-transparent border-0 cursor-pointer hover:opacity-90 transition"
                  style="color: var(--m3-on-surface)"
                >
                  <div class="flex items-center gap-3 min-w-0">
                    <span
                      class="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl"
                      style="background: var(--m3-positive-bg); color: var(--m3-positive-fg)"
                    >
                      <app-icon name="check-circle" [size]="18" />
                    </span>
                    <div class="min-w-0">
                      <div class="flex items-center gap-2 flex-wrap">
                        <span class="text-sm font-bold">Saldados</span>
                        <span
                          class="rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums"
                          style="background: var(--m3-positive-bg); color: var(--m3-positive-fg)"
                        >
                          {{ settledGroupSummaries().length }}
                        </span>
                      </div>
                      <div class="mt-0.5 text-[11px]" style="color: var(--m3-on-surface-var)">
                        {{ settledSectionExpanded() ? 'Tocá para ocultar grupos cerrados' : 'Grupos cerrados · Tocá para ver historial' }}
                      </div>
                    </div>
                  </div>

                  <span
                    class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-transform duration-200"
                    [style.transform]="settledSectionExpanded() ? 'rotate(90deg)' : 'rotate(0deg)'"
                    style="background: var(--m3-surface-low); color: var(--m3-on-surface-var)"
                  >
                    <app-icon name="chevron-right" [size]="15" />
                  </span>
                </button>

                @if (settledSectionExpanded()) {
                  <div class="divide-y" style="border-top: 1px solid var(--m3-outline); border-color: var(--m3-outline)">
                    @for (summary of settledGroupSummaries(); track summary.group.id) {
                      <div>
                        <!-- Fila minimizada de grupo saldado -->
                        <button
                          type="button"
                          (click)="toggleSettledGroup(summary.group.id)"
                          [attr.aria-expanded]="isSettledGroupExpanded(summary.group.id)"
                          class="w-full px-4 py-3 flex items-center justify-between gap-3 text-left bg-transparent border-0 cursor-pointer hover:opacity-90 transition"
                          style="color: var(--m3-on-surface)"
                          [title]="isSettledGroupExpanded(summary.group.id) ? 'Minimizar grupo saldado' : 'Ver detalle de grupo saldado'"
                        >
                          <div class="min-w-0 flex-1">
                            <div class="flex items-center gap-2 flex-wrap">
                              <span class="truncate text-sm font-bold">{{ summary.group.name }}</span>
                              <span
                                class="rounded-full px-2 py-0.5 text-[10px] font-bold shrink-0"
                                style="background: var(--m3-positive-bg); color: var(--m3-positive-fg)"
                              >
                                Saldado ✓
                              </span>
                            </div>
                            <div class="mt-0.5 text-[11px]" style="color: var(--m3-on-surface-var)">
                              {{ summary.group.date }} · {{ summary.transactions.length + summary.purchases.length }} gastos · {{ summary.links.length }} devoluciones
                            </div>
                          </div>

                          <div class="flex items-center gap-2.5 shrink-0">
                            <div class="text-right">
                              <div class="text-[10px] font-semibold" style="color: var(--m3-on-surface-var)">
                                Tu costo neto
                              </div>
                              <div class="text-sm font-bold tabular-nums">
                                <app-money [minorUnits]="summary.netCostArs" currency="ARS" />
                              </div>
                              @if (summary.totalPaidUsd > 0 || summary.totalReimbursedUsd > 0) {
                                <div class="text-[10px] font-bold tabular-nums" style="color: var(--m3-usd-fg)">
                                  + <app-money [minorUnits]="summary.netCostUsd" currency="USD" />
                                </div>
                              }
                            </div>
                            <span
                              class="flex h-6 w-6 items-center justify-center rounded-full transition-transform duration-200"
                              [style.transform]="isSettledGroupExpanded(summary.group.id) ? 'rotate(90deg)' : 'rotate(0deg)'"
                              style="background: var(--m3-surface-low); color: var(--m3-on-surface-var)"
                            >
                              <app-icon name="chevron-right" [size]="14" />
                            </span>
                          </div>
                        </button>

                        <!-- Detalle completo al expandir el grupo saldado -->
                        @if (isSettledGroupExpanded(summary.group.id)) {
                          <div
                            class="px-4 py-3.5 space-y-3"
                            style="border-top: 1px solid var(--m3-outline); background: var(--m3-surface-low)"
                          >
                            <!-- Métricas Pagado / Recuperado / Costo Neto Real -->
                            <div class="grid grid-cols-3 gap-2">
                              <div class="rounded-2xl p-2.5" style="background: var(--m3-surface)">
                                <div class="text-[10px] font-semibold" style="color: var(--m3-on-surface-var)">
                                  Pagado
                                </div>
                                <div class="mt-0.5 text-sm font-bold">
                                  <app-money [minorUnits]="summary.totalPaidArs" currency="ARS" />
                                </div>
                                @if (summary.totalPaidUsd > 0) {
                                  <div class="text-[10px] font-bold" style="color: var(--m3-usd-fg)">
                                    + <app-money [minorUnits]="summary.totalPaidUsd" currency="USD" />
                                  </div>
                                }
                              </div>

                              <div class="rounded-2xl p-2.5" style="background: var(--m3-positive-bg); color: var(--m3-positive-fg)">
                                <div class="text-[10px] font-semibold opacity-80">Recuperado</div>
                                <div class="mt-0.5 text-sm font-bold">
                                  <app-money [minorUnits]="summary.totalReimbursedArs" currency="ARS" />
                                </div>
                                @if (summary.totalReimbursedUsd > 0) {
                                  <div class="text-[10px] font-bold">
                                    + <app-money [minorUnits]="summary.totalReimbursedUsd" currency="USD" />
                                  </div>
                                }
                              </div>

                              <div class="rounded-2xl p-2.5" style="background: var(--m3-lavender-bg); color: var(--m3-lavender-fg)">
                                <div class="text-[10px] font-semibold opacity-80">Tu costo neto</div>
                                <div class="mt-0.5 text-sm font-bold">
                                  <app-money [minorUnits]="summary.netCostArs" currency="ARS" />
                                </div>
                                @if (summary.totalPaidUsd > 0 || summary.totalReimbursedUsd > 0) {
                                  <div class="text-[10px] font-bold">
                                    + <app-money [minorUnits]="summary.netCostUsd" currency="USD" />
                                  </div>
                                }
                              </div>
                            </div>

                            @if (summary.group.notes) {
                              <p class="m-0 text-[11px]" style="color: var(--m3-on-surface-var)">
                                {{ summary.group.notes }}
                              </p>
                            }

                            <!-- Prorrateo por categoría -->
                            @if (summary.categorySharesArs.length > 0) {
                              <div class="space-y-1.5">
                                <div class="text-[11px] font-semibold" style="color: var(--m3-on-surface-var)">
                                  Desglose y prorrateo por categoría
                                </div>
                                @for (share of summary.categorySharesArs; track share.categoryName) {
                                  <div class="flex items-center justify-between gap-2 text-xs">
                                    <div class="flex items-center gap-2 min-w-0">
                                      <span
                                        class="h-2.5 w-2.5 rounded-full shrink-0"
                                        [style.background]="share.color"
                                      ></span>
                                      <span class="truncate font-semibold">{{ share.categoryName }}</span>
                                      <span class="text-[11px]" style="color: var(--m3-on-surface-var)">
                                        ({{ (share.weight * 100).toFixed(0) }}%)
                                      </span>
                                    </div>
                                    <div class="text-right shrink-0 tabular-nums">
                                      <span class="font-bold">
                                        <app-money [minorUnits]="share.netMinorUnits" currency="ARS" />
                                      </span>
                                      @if (share.proratedReimbursedMinorUnits > 0) {
                                        <span class="text-[10px] ml-1" style="color: var(--m3-on-surface-var)">
                                          (bruto <app-money [minorUnits]="share.paidMinorUnits" currency="ARS" />)
                                        </span>
                                      }
                                    </div>
                                  </div>
                                }
                              </div>
                            }

                            <!-- Gastos del grupo -->
                            @if (summary.transactions.length > 0 || summary.purchases.length > 0) {
                              <div class="text-xs">
                                <div class="mb-1 font-bold" style="color: var(--m3-on-surface-var)">
                                  Gastos del grupo
                                </div>
                                <div class="space-y-1">
                                  @for (tx of summary.transactions; track tx.id) {
                                    <div class="flex items-center justify-between gap-2">
                                      <span class="truncate">{{ tx.date }} · {{ tx.description }}</span>
                                      <strong class="tabular-nums shrink-0">
                                        <app-money [minorUnits]="tx.amountMinorUnits" [currency]="tx.currency" />
                                      </strong>
                                    </div>
                                  }
                                  @for (p of summary.purchases; track p.id) {
                                    <div class="flex items-center justify-between gap-2">
                                      <span class="truncate">Tarjeta · {{ p.description }} ({{ p.installmentsCount }} cuotas)</span>
                                      <strong class="tabular-nums shrink-0">
                                        <app-money [minorUnits]="p.totalAmountMinorUnits" [currency]="p.currency" />
                                      </strong>
                                    </div>
                                  }
                                </div>
                              </div>
                            }

                            <!-- Devoluciones recibidas -->
                            @if (summary.links.length > 0) {
                              <div class="text-xs">
                                <div class="mb-1 font-bold" style="color: var(--m3-positive-fg)">
                                  Devoluciones recibidas
                                </div>
                                <div class="space-y-1">
                                  @for (l of summary.links; track l.id) {
                                    <div class="flex items-center justify-between gap-2">
                                      <span class="truncate">{{ l.personName || 'Devolución' }}</span>
                                      <strong class="tabular-nums shrink-0" style="color: var(--m3-positive-fg)">
                                        +<app-money [minorUnits]="l.allocatedAmountMinorUnits" currency="ARS" />
                                      </strong>
                                    </div>
                                  }
                                </div>
                              </div>
                            }

                            <!-- Acciones del grupo saldado -->
                            <div
                              class="pt-2.5 flex items-center justify-between gap-2 flex-wrap"
                              style="border-top: 1px solid var(--m3-outline)"
                            >
                              <div class="flex items-center gap-2">
                                <button
                                  type="button"
                                  (click)="openEditGroup(summary.group)"
                                  class="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold border-0 cursor-pointer"
                                  style="background: var(--m3-surface); color: var(--m3-on-surface)"
                                >
                                  <app-icon name="edit" [size]="12" />
                                  Editar
                                </button>
                                <button
                                  type="button"
                                  (click)="openReimbursementForGroup(summary)"
                                  class="rounded-full px-3 py-1.5 text-xs font-bold border-0 cursor-pointer"
                                  style="background: var(--m3-positive-bg); color: var(--m3-positive-fg)"
                                >
                                  + Devolución
                                </button>
                              </div>

                              <button
                                type="button"
                                (click)="toggleGroupStatus(summary.group)"
                                class="rounded-full px-3.5 py-1.5 text-xs font-bold border-0 cursor-pointer"
                                style="background: var(--m3-amber-bg); color: var(--m3-amber-fg)"
                              >
                                Reabrir
                              </button>
                            </div>
                          </div>
                        }
                      </div>
                    }
                  </div>
                }
              </div>
            }
          </div>
        }
      }

      <!-- TAB 2: ME DEBEN -->
      @if (activeTab() === 'owed') {
        @if (store.owedToMe().items.length === 0) {
          <div class="m3-card p-6 text-center space-y-2">
            <p class="text-sm font-bold">Nadie te debe plata pendiente 🎉</p>
            <p class="text-xs" style="color: var(--m3-on-surface-var)">
              Cuando marques un gasto como <strong>Esperando devolución</strong>, una compra en tarjeta como <strong>Reembolsable</strong> o un grupo con monto esperado, aparecerá acá hasta que se cobre.
            </p>
          </div>
        } @else {
          <div class="m3-card divide-y" style="border-color: var(--m3-outline)">
            @for (item of store.owedToMe().items; track item.id) {
              <div class="flex items-center justify-between gap-3 px-4 py-3.5">
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <span class="truncate text-sm font-bold">{{ item.title }}</span>
                    <span
                      class="rounded-full px-2 py-0.5 text-[10px] font-bold"
                      [style.background]="owedBadgeBg(item.kind)"
                      [style.color]="owedBadgeFg(item.kind)"
                    >
                      {{ item.kind === 'group' ? 'Grupo' : item.kind === 'installment' ? 'Cuota TC' : 'Gasto' }}
                    </span>
                  </div>
                  <div class="mt-0.5 text-[11px]" style="color: var(--m3-on-surface-var)">
                    {{ item.subtitle }}
                    @if (item.reimbursedMinorUnits > 0) {
                      · Cobrado: <app-money [minorUnits]="item.reimbursedMinorUnits" [currency]="item.currency" />
                    }
                  </div>
                </div>

                <div class="flex items-center gap-2.5 shrink-0">
                  <div class="text-right">
                    <div class="text-sm font-bold" style="color: var(--m3-lavender-fg)">
                      <app-money [minorUnits]="item.pendingMinorUnits" [currency]="item.currency" />
                    </div>
                    <div class="text-[10px]" style="color: var(--m3-on-surface-var)">pendiente</div>
                  </div>
                  <button
                    type="button"
                    (click)="openReimbursementForOwed(item)"
                    class="rounded-full px-3 py-1.5 text-xs font-bold border-0 cursor-pointer"
                    style="background: var(--m3-positive-bg); color: var(--m3-positive-fg)"
                  >
                    Cobrar
                  </button>
                </div>
              </div>
            }
          </div>
        }
      }

      <!-- TAB 3: HISTORIAL DE DEVOLUCIONES VINCULADAS -->
      @if (activeTab() === 'links') {
        @if (enrichedLinks().length === 0) {
          <div class="m3-card p-6 text-center space-y-2">
            <p class="text-sm font-bold">Todavía no vinculaste devoluciones</p>
            <p class="text-xs" style="color: var(--m3-on-surface-var)">
              Usá el botón <strong>Devolución</strong> para asociar un ingreso recibido a un gasto puntual, una cuota de tarjeta o un grupo compartido.
            </p>
          </div>
        } @else {
          <div class="m3-card divide-y" style="border-color: var(--m3-outline)">
            @for (row of enrichedLinks(); track row.link.id) {
              <div class="flex items-center justify-between gap-3 px-4 py-3.5">
                <div class="min-w-0 flex-1">
                  <div class="text-sm font-bold truncate">
                    {{ row.sourceTitle }}
                    @if (row.link.personName) {
                      <span class="font-semibold" style="color: var(--m3-primary)">
                        · {{ row.link.personName }}
                      </span>
                    }
                  </div>
                  <div class="text-[11px]" style="color: var(--m3-on-surface-var)">
                    {{ row.date }} → Aplicado a: <strong>{{ row.targetLabel }}</strong>
                  </div>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                  <span class="text-sm font-bold" style="color: var(--m3-positive-fg)">
                    +<app-money [minorUnits]="row.link.allocatedAmountMinorUnits" [currency]="row.currency" />
                  </span>
                  <button
                    type="button"
                    (click)="store.deleteReimbursementLink(row.link.id)"
                    class="flex h-7 w-7 items-center justify-center rounded-full border-0 cursor-pointer"
                    style="background: var(--m3-negative-bg); color: var(--m3-negative-fg)"
                    title="Quitar vínculo (no borra el movimiento)"
                  >
                    <app-icon name="x" [size]="13" />
                  </button>
                </div>
              </div>
            }
          </div>
        }
      }
    </div>
  `,
})
export class GroupsComponent {
  readonly store = inject(FinanceStoreService);
  private readonly bottomSheet = inject(MatBottomSheet);
  private readonly snack = inject(MatSnackBar);

  readonly activeTab = signal<GroupsTab>('groups');
  readonly expandedGroupId = signal<string | null>(null);
  readonly settledSectionExpanded = signal<boolean>(false);
  readonly expandedSettledIds = signal<Set<string>>(new Set());

  readonly groupSummaries = computed<ExpenseGroupSummary[]>(() => {
    const txs = this.store.activeTransactions();
    const purchases = this.store.activeCardPurchases();
    const links = this.store.activeReimbursementLinks();
    const catMap = this.store.categoriesMap();

    return this.store
      .activeExpenseGroups()
      .map((g) => computeGroupSummary(g, txs, purchases, links, catMap));
  });

  readonly partitionedGroupSummaries = computed(() =>
    partitionExpenseGroupSummaries(this.groupSummaries()),
  );

  readonly openGroupSummaries = computed(() => this.partitionedGroupSummaries().open);
  readonly settledGroupSummaries = computed(() => this.partitionedGroupSummaries().settled);

  readonly enrichedLinks = computed(() => {
    const txMap = new Map(this.store.activeTransactions().map((t) => [t.id, t]));
    const grpMap = this.store.expenseGroupsMap();
    const instMap = new Map(this.store.activeCardInstallments().map((i) => [i.id, i]));
    const purchaseMap = new Map(this.store.activeCardPurchases().map((p) => [p.id, p]));

    return this.store.activeReimbursementLinks().map((link) => {
      const src = txMap.get(link.reimbursementTransactionId);
      let targetLabel = 'Sin destino';
      if (link.targetGroupId) {
        targetLabel = `Grupo: ${grpMap.get(link.targetGroupId)?.name ?? 'Grupo'}`;
      } else if (link.targetTransactionId) {
        targetLabel = `Gasto: ${txMap.get(link.targetTransactionId)?.description ?? 'Movimiento'}`;
      } else if (link.targetCardInstallmentId) {
        const inst = instMap.get(link.targetCardInstallmentId);
        const purchase = inst ? purchaseMap.get(inst.purchaseId) : undefined;
        targetLabel = purchase
          ? `Cuota ${inst!.installmentNumber}/${purchase.installmentsCount} · ${purchase.description}`
          : 'Cuota de tarjeta';
      }

      return {
        link,
        sourceTitle: src?.description ?? 'Devolución',
        date: src?.date ?? link.createdAtUtc.slice(0, 10),
        currency: src?.currency ?? ('ARS' as const),
        targetLabel,
      };
    });
  });

  toggleExpand(groupId: string): void {
    this.expandedGroupId.set(this.expandedGroupId() === groupId ? null : groupId);
  }

  toggleSettledSection(): void {
    this.settledSectionExpanded.update((open) => !open);
  }

  isSettledGroupExpanded(groupId: string): boolean {
    return this.expandedSettledIds().has(groupId);
  }

  toggleSettledGroup(groupId: string): void {
    const next = new Set(this.expandedSettledIds());
    if (next.has(groupId)) next.delete(groupId);
    else next.add(groupId);
    this.expandedSettledIds.set(next);
  }

  async toggleGroupStatus(group: ExpenseGroup): Promise<void> {
    const settling = group.status === 'open';
    if (settling && this.expandedGroupId() === group.id) {
      this.expandedGroupId.set(null);
    }
    if (!settling && this.expandedSettledIds().has(group.id)) {
      const next = new Set(this.expandedSettledIds());
      next.delete(group.id);
      this.expandedSettledIds.set(next);
    }

    await this.store.toggleExpenseGroupStatus(group.id);

    if (settling) {
      const ref = this.snack.open(`"${group.name}" pasó a Saldados`, 'Deshacer', {
        duration: 4000,
      });
      ref.onAction().subscribe(() => {
        void this.store.toggleExpenseGroupStatus(group.id);
      });
    } else {
      this.snack.open(`"${group.name}" reabierto`, 'OK', { duration: 2200 });
    }
  }

  owedBadgeBg(kind: OwedToMeItem['kind']): string {
    if (kind === 'group') return 'var(--m3-lavender-bg)';
    if (kind === 'installment') return 'var(--m3-terracotta-bg)';
    return 'var(--m3-primary-container)';
  }

  owedBadgeFg(kind: OwedToMeItem['kind']): string {
    if (kind === 'group') return 'var(--m3-lavender-fg)';
    if (kind === 'installment') return 'var(--m3-terracotta-fg)';
    return 'var(--m3-on-primary-container)';
  }

  openNewGroup(): void {
    this.bottomSheet.open(GroupFormSheetComponent, {
      panelClass: 'gastos-bottom-sheet',
    });
  }

  openEditGroup(group: ExpenseGroup): void {
    this.bottomSheet.open(GroupFormSheetComponent, {
      panelClass: 'gastos-bottom-sheet',
      data: { group },
    });
  }

  addExpenseToGroup(group: ExpenseGroup): void {
    this.bottomSheet.open(TransactionFormSheetComponent, {
      panelClass: 'gastos-bottom-sheet',
      data: { defaultType: 'out', defaultGroupId: group.id },
    });
  }

  openReimbursement(): void {
    this.bottomSheet.open(ReimbursementLinkSheetComponent, {
      panelClass: 'gastos-bottom-sheet',
    });
  }

  openReimbursementForGroup(summary: ExpenseGroupSummary): void {
    this.bottomSheet.open(ReimbursementLinkSheetComponent, {
      panelClass: 'gastos-bottom-sheet',
      data: {
        defaultTargetKind: 'group',
        targetGroupId: summary.group.id,
        suggestedAmountMinorUnits:
          summary.pendingToCollectArs > 0 ? summary.pendingToCollectArs : undefined,
        suggestedDescription: `Devolución ${summary.group.name}`,
      },
    });
  }

  openReimbursementForOwed(item: OwedToMeItem): void {
    this.bottomSheet.open(ReimbursementLinkSheetComponent, {
      panelClass: 'gastos-bottom-sheet',
      data: {
        defaultTargetKind: item.kind,
        targetGroupId: item.targetGroupId ?? null,
        targetTransactionId: item.targetTransactionId ?? null,
        targetCardInstallmentId: item.targetCardInstallmentId ?? null,
        suggestedAmountMinorUnits: item.pendingMinorUnits,
        suggestedCurrency: item.currency,
        suggestedDescription: `Devolución ${item.title}`,
      },
    });
  }
}
