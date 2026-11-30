import { Component, computed, inject, input } from '@angular/core';
import { type CurrencyCode, formatMoney } from '../../core/models/finance.models';
import { PrivacyService } from '../../core/services/privacy.service';

@Component({
  selector: 'app-money',
  standalone: true,
  template: `<span class="tabular-nums whitespace-nowrap">{{ displayText() }}</span>`,
})
export class MoneyDisplayComponent {
  private readonly privacy = inject(PrivacyService);

  readonly minorUnits = input.required<number>();
  readonly currency = input<CurrencyCode>('ARS');
  readonly showSign = input<boolean>(false);

  readonly displayText = computed(() => {
    if (this.privacy.hidden()) {
      return this.currency() === 'USD' ? 'US$ •••••' : '$ ••••••';
    }
    return formatMoney(this.minorUnits(), this.currency(), this.showSign());
  });
}
