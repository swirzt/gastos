import { Directive, ElementRef, forwardRef, HostListener, inject, input } from '@angular/core';
import { type ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { parseFlexibleDecimal } from '../../core/models/finance.models';
import { NumberFormatService } from '../../core/services/number-format.service';

/**
 * ControlValueAccessor para inputs de montos/decimales que acepta tanto coma (`,`) como punto (`.`)
 * como separador decimal válido sin borrar el carácter mientras el usuario escribe.
 */
@Directive({
  selector: 'input[appDecimalInput]',
  standalone: true,
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => DecimalInputDirective),
      multi: true,
    },
  ],
  host: {
    inputmode: 'decimal',
    autocomplete: 'off',
  },
})
export class DecimalInputDirective implements ControlValueAccessor {
  private readonly el = inject<ElementRef<HTMLInputElement>>(ElementRef);
  private readonly numberFormat = inject(NumberFormatService);

  readonly allowNegative = input<boolean>(false);

  private onChange: (val: number | null) => void = () => {};
  private onTouched: () => void = () => {};
  private lastEmittedValue: number | null = null;
  private focused = false;

  @HostListener('focus')
  onFocus(): void {
    this.focused = true;
  }

  @HostListener('input')
  onInput(): void {
    const inputEl = this.el.nativeElement;
    const raw = inputEl.value;

    // Filtrar caracteres no permitidos preservando coma, punto, dígitos y signo opcional al inicio
    let cleaned = raw.replace(this.allowNegative() ? /[^\d.,\s-]/g : /[^\d.,\s]/g, '');
    if (this.allowNegative() && cleaned.includes('-')) {
      const hasLeadingMinus = cleaned.trimStart().startsWith('-');
      cleaned = (hasLeadingMinus ? '-' : '') + cleaned.replace(/-/g, '');
    }
    if (cleaned !== raw) {
      const pos = inputEl.selectionStart;
      inputEl.value = cleaned;
      if (pos != null) {
        const nextPos = Math.max(0, pos - (raw.length - cleaned.length));
        inputEl.setSelectionRange(nextPos, nextPos);
      }
    }

    const parsed = parseFlexibleDecimal(cleaned);
    const bounded =
      parsed !== null && !this.allowNegative() ? Math.abs(parsed) : parsed;
    this.lastEmittedValue = bounded;
    this.onChange(bounded);
  }

  @HostListener('blur')
  onBlur(): void {
    this.focused = false;
    this.onTouched();
    const inputEl = this.el.nativeElement;
    const parsed = parseFlexibleDecimal(inputEl.value);
    const bounded =
      parsed !== null && !this.allowNegative() ? Math.abs(parsed) : parsed;
    this.lastEmittedValue = bounded;
    inputEl.value = this.formatForInput(bounded);
  }

  writeValue(value: unknown): void {
    const parsed = parseFlexibleDecimal(value);
    if (this.focused && parsed === this.lastEmittedValue) {
      return;
    }
    this.lastEmittedValue = parsed;
    this.el.nativeElement.value = this.formatForInput(parsed);
  }

  registerOnChange(fn: (val: number | null) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.el.nativeElement.disabled = isDisabled;
  }

  private formatForInput(value: number | null): string {
    if (value === null || !Number.isFinite(value)) return '';
    const decSep = this.numberFormat.config().decimalSeparator;
    return String(value).replace('.', decSep);
  }
}
