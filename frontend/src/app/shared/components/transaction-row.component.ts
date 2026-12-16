import { Component, computed, inject, input, output } from '@angular/core';
import type { Category, Origin, Transaction } from '../../core/models/finance.models';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import { AppIconComponent } from './app-icon.component';
import { MoneyDisplayComponent } from './money-display.component';

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

export interface TransactionRowVisual {
  accentColor: string | null;
  categoryName: string | null;
  metaText: string;
  iconName: 'arrow-down' | 'arrow-up' | 'arrow-left-right';
  fallbackIconBg: string;
  fallbackIconFg: string;
  amountColor: string;
}

export function sanitizeHexColor(color: string | null | undefined): string | null {
  if (!color) return null;
  const trimmed = color.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed : null;
}

export function resolveTransactionRowVisual(
  tx: Transaction,
  categoriesMap: ReadonlyMap<string, Category>,
  originsMap: ReadonlyMap<string, Origin>,
  showDate: boolean,
): TransactionRowVisual {
  const originName = originsMap.get(tx.originId)?.name ?? 'Origen';
  const dateSuffix = showDate ? ` · ${tx.date}` : '';

  const iconName: TransactionRowVisual['iconName'] =
    tx.type === 'in' ? 'arrow-down' : tx.type === 'out' ? 'arrow-up' : 'arrow-left-right';

  const fallbackIconBg =
    tx.type === 'in'
      ? 'var(--m3-positive-bg)'
      : tx.type === 'out'
        ? 'var(--m3-negative-bg)'
        : tx.type === 'exchange'
          ? 'var(--m3-usd-bg)'
          : 'var(--m3-digital-bg)';

  const fallbackIconFg =
    tx.type === 'in'
      ? 'var(--m3-positive-fg)'
      : tx.type === 'out'
        ? 'var(--m3-negative-fg)'
        : tx.type === 'exchange'
          ? 'var(--m3-usd-fg)'
          : 'var(--m3-digital-fg)';

  const amountColor =
    tx.type === 'in'
      ? 'var(--m3-positive-fg)'
      : tx.type === 'out'
        ? 'var(--m3-negative-fg)'
        : 'var(--m3-on-surface)';

  if (tx.type === 'transfer') {
    const destName = tx.destinationOriginId ? originsMap.get(tx.destinationOriginId)?.name ?? '' : '';
    return {
      accentColor: null,
      categoryName: null,
      metaText: `Transferencia · ${originName} → ${destName}${dateSuffix}`,
      iconName,
      fallbackIconBg,
      fallbackIconFg,
      amountColor,
    };
  }

  if (tx.type === 'exchange') {
    return {
      accentColor: null,
      categoryName: null,
      metaText: `Cambio USD · ${originName}${dateSuffix}`,
      iconName,
      fallbackIconBg,
      fallbackIconFg,
      amountColor,
    };
  }

  const category = tx.categoryId ? categoriesMap.get(tx.categoryId) ?? null : null;
  const accentColor = sanitizeHexColor(category?.color);
  const categoryName = category?.name ?? null;
  const metaText = categoryName
    ? `${originName}${dateSuffix}`
    : `Sin categoría · ${originName}${dateSuffix}`;

  return {
    accentColor,
    categoryName,
    metaText,
    iconName,
    fallbackIconBg,
    fallbackIconFg,
    amountColor,
  };
}

@Component({
  selector: 'app-transaction-row',
  standalone: true,
  imports: [AppIconComponent, MoneyDisplayComponent],
  host: { class: 'block' },
  template: `
    <button
      type="button"
      (click)="selected.emit(transaction())"
      class="tx-row flex w-full items-center justify-between gap-3 px-4 py-3 text-left border-0 cursor-pointer"
      [class.tx-row-categorized]="!!visual().accentColor"
      [style.--tx-accent]="visual().accentColor"
    >
      <div class="flex items-center gap-3 min-w-0 flex-1">
        <div
          class="tx-icon-badge flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-xs font-bold"
          [style.background]="visual().accentColor ? null : visual().fallbackIconBg"
          [style.color]="visual().accentColor ? null : visual().fallbackIconFg"
        >
          <app-icon [name]="visual().iconName" [size]="18" />
        </div>
        <div class="min-w-0 flex-1">
          <div class="truncate text-sm font-semibold">{{ transaction().description }}</div>
          <div
            class="mt-0.5 flex items-center gap-1.5 text-xs min-w-0"
            style="color: var(--m3-on-surface-var)"
          >
            @if (visual().categoryName) {
              <span
                class="tx-cat-pill inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold shrink-0 max-w-[55%]"
                [style.background]="visual().accentColor ? null : 'var(--m3-surface-low)'"
                [style.color]="visual().accentColor ? null : 'var(--m3-on-surface-var)'"
              >
                @if (visual().accentColor) {
                  <span
                    class="h-1.5 w-1.5 rounded-full shrink-0"
                    style="background: currentColor"
                  ></span>
                }
                <span class="truncate">{{ visual().categoryName }}</span>
              </span>
            }
            <span class="truncate">{{ visual().metaText }}</span>
          </div>
        </div>
      </div>

      <div class="text-right shrink-0">
        <div class="text-sm font-bold" [style.color]="visual().amountColor">
          <app-money
            [minorUnits]="
              transaction().type === 'out'
                ? -transaction().amountMinorUnits
                : transaction().amountMinorUnits
            "
            [currency]="transaction().currency"
            [showSign]="transaction().type === 'in'"
          />
        </div>
        @if (transaction().type === 'exchange' && transaction().destinationAmountMinorUnits) {
          <div class="text-[11px] font-semibold" style="color: var(--m3-positive-fg)">
            +<app-money
              [minorUnits]="transaction().destinationAmountMinorUnits!"
              [currency]="transaction().destinationCurrency ?? 'USD'"
            />
          </div>
        }
      </div>
    </button>
  `,
})
export class TransactionRowComponent {
  private readonly store = inject(FinanceStoreService);

  readonly transaction = input.required<Transaction>();
  readonly showDate = input(false);
  readonly selected = output<Transaction>();

  readonly visual = computed(() =>
    resolveTransactionRowVisual(
      this.transaction(),
      this.store.categoriesMap(),
      this.store.originsMap(),
      this.showDate(),
    ),
  );
}
