import { Component, computed, inject, input, output } from '@angular/core';
import type { Category, Origin, Transaction } from '../../core/models/finance.models';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import { AppIconComponent } from './app-icon.component';
import { MoneyDisplayComponent } from './money-display.component';

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

export interface TransactionTag {
  label: string;
  color: string | null;
}

export interface TransactionRowVisual {
  kindLabel: string | null;
  categoryTag: TransactionTag | null;
  originTag: TransactionTag;
  destinationOriginTag: TransactionTag | null;
  dateLabel: string | null;
  iconName: 'arrow-down' | 'arrow-up' | 'arrow-left-right';
  iconBg: string;
  iconFg: string;
  rowStripeColor: string;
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
  const origin = originsMap.get(tx.originId) ?? null;
  const originTag: TransactionTag = {
    label: origin?.name ?? 'Origen',
    color: sanitizeHexColor(origin?.color),
  };

  const iconName: TransactionRowVisual['iconName'] =
    tx.type === 'in' ? 'arrow-down' : tx.type === 'out' ? 'arrow-up' : 'arrow-left-right';

  const iconBg =
    tx.type === 'in'
      ? 'var(--m3-positive-bg)'
      : tx.type === 'out'
        ? 'var(--m3-negative-bg)'
        : tx.type === 'exchange'
          ? 'var(--m3-usd-bg)'
          : 'var(--m3-digital-bg)';

  const iconFg =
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

  const rowStripeColor = iconFg;

  const dateLabel = showDate ? tx.date : null;

  if (tx.type === 'transfer') {
    const destOrigin = tx.destinationOriginId ? originsMap.get(tx.destinationOriginId) ?? null : null;
    const destinationOriginTag: TransactionTag | null = destOrigin
      ? { label: destOrigin.name, color: sanitizeHexColor(destOrigin.color) }
      : null;

    return {
      kindLabel: 'Transferencia',
      categoryTag: null,
      originTag,
      destinationOriginTag,
      dateLabel,
      iconName,
      iconBg,
      iconFg,
      rowStripeColor,
      amountColor,
    };
  }

  if (tx.type === 'exchange') {
    return {
      kindLabel: 'Cambio USD',
      categoryTag: null,
      originTag,
      destinationOriginTag: null,
      dateLabel,
      iconName,
      iconBg,
      iconFg,
      rowStripeColor,
      amountColor,
    };
  }

  const category = tx.categoryId ? categoriesMap.get(tx.categoryId) ?? null : null;
  const categoryTag: TransactionTag = category
    ? { label: category.name, color: sanitizeHexColor(category.color) }
    : { label: 'Sin categoría', color: null };

  return {
    kindLabel: null,
    categoryTag,
    originTag,
    destinationOriginTag: null,
    dateLabel,
    iconName,
    iconBg,
    iconFg,
    rowStripeColor,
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
      [style.--tx-stripe]="visual().rowStripeColor"
    >
      <div class="flex items-center gap-3 min-w-0 flex-1">
        <div
          class="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-xs font-bold"
          [style.background]="visual().iconBg"
          [style.color]="visual().iconFg"
        >
          <app-icon [name]="visual().iconName" [size]="18" />
        </div>
        <div class="min-w-0 flex-1">
          <div class="truncate text-sm font-semibold">{{ transaction().description }}</div>
          <div
            class="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] min-w-0"
            style="color: var(--m3-on-surface-var)"
          >
            @if (visual().kindLabel) {
              <span class="font-semibold shrink-0">{{ visual().kindLabel }}</span>
            }

            @if (visual().categoryTag; as catTag) {
              <span
                class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold max-w-full min-w-0"
                [class.tx-tag]="!!catTag.color"
                [class.tx-tag-neutral]="!catTag.color"
                [style.--tag-color]="catTag.color"
              >
                @if (catTag.color) {
                  <span
                    class="h-1.5 w-1.5 rounded-full shrink-0"
                    style="background: currentColor"
                  ></span>
                }
                <span class="truncate">{{ catTag.label }}</span>
              </span>
            }

            <span
              class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold max-w-full min-w-0"
              [class.tx-tag]="!!visual().originTag.color"
              [class.tx-tag-neutral]="!visual().originTag.color"
              [style.--tag-color]="visual().originTag.color"
            >
              @if (visual().originTag.color) {
                <span
                  class="h-1.5 w-1.5 rounded-full shrink-0"
                  style="background: currentColor"
                ></span>
              }
              <span class="truncate">{{ visual().originTag.label }}</span>
            </span>

            @if (visual().destinationOriginTag; as destTag) {
              <span class="text-[10px] font-semibold opacity-75">→</span>
              <span
                class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold max-w-full min-w-0"
                [class.tx-tag]="!!destTag.color"
                [class.tx-tag-neutral]="!destTag.color"
                [style.--tag-color]="destTag.color"
              >
                @if (destTag.color) {
                  <span
                    class="h-1.5 w-1.5 rounded-full shrink-0"
                    style="background: currentColor"
                  ></span>
                }
                <span class="truncate">{{ destTag.label }}</span>
              </span>
            }

            @if (visual().dateLabel) {
              <span class="text-[11px] shrink-0">· {{ visual().dateLabel }}</span>
            }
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
