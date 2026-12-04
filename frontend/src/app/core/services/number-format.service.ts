import { Injectable, signal } from '@angular/core';
import {
  DEFAULT_NUMBER_FORMAT,
  type DecimalSeparator,
  formatMoney,
  formatRate,
  type NumberFormatConfig,
  sanitizeNumberFormatConfig,
  setActiveNumberFormat,
  type ThousandsSeparator,
} from '../models/finance.models';

const NUMBER_FORMAT_STORAGE_KEY = 'gastos_number_format_v1';

export interface NumberCulturePreset {
  id: string;
  label: string;
  example: string;
  config: NumberFormatConfig;
}

export const NUMBER_CULTURE_PRESETS: NumberCulturePreset[] = [
  {
    id: 'es-AR',
    label: 'Argentina / Europa',
    example: '1.234,56',
    config: { thousandsSeparator: '.', decimalSeparator: ',' },
  },
  {
    id: 'en-US',
    label: 'EE.UU. / Internacional',
    example: '1,234.56',
    config: { thousandsSeparator: ',', decimalSeparator: '.' },
  },
  {
    id: 'iso-comma',
    label: 'Espacio y coma',
    example: '1 234,56',
    config: { thousandsSeparator: ' ', decimalSeparator: ',' },
  },
  {
    id: 'plain-comma',
    label: 'Sin miles (coma)',
    example: '1234,56',
    config: { thousandsSeparator: '', decimalSeparator: ',' },
  },
];

@Injectable({ providedIn: 'root' })
export class NumberFormatService {
  readonly config = signal<NumberFormatConfig>(this.loadInitial());

  constructor() {
    setActiveNumberFormat(this.config());
  }

  setConfig(next: Partial<NumberFormatConfig>): NumberFormatConfig {
    const sanitized = sanitizeNumberFormatConfig({
      ...this.config(),
      ...next,
    });
    this.config.set(sanitized);
    setActiveNumberFormat(sanitized);
    this.persistLocal(sanitized);
    return sanitized;
  }

  setThousandsSeparator(sep: ThousandsSeparator): NumberFormatConfig {
    const curr = this.config();
    const decimalSeparator: DecimalSeparator =
      sep === curr.decimalSeparator ? (sep === ',' ? '.' : ',') : curr.decimalSeparator;
    return this.setConfig({ thousandsSeparator: sep, decimalSeparator });
  }

  setDecimalSeparator(sep: DecimalSeparator): NumberFormatConfig {
    const curr = this.config();
    const thousandsSeparator: ThousandsSeparator =
      curr.thousandsSeparator === sep ? (sep === ',' ? '.' : ',') : curr.thousandsSeparator;
    return this.setConfig({ thousandsSeparator, decimalSeparator: sep });
  }

  applyStoredPreference(pref?: NumberFormatConfig | null): void {
    if (!pref) return;
    const sanitized = sanitizeNumberFormatConfig(pref);
    this.config.set(sanitized);
    setActiveNumberFormat(sanitized);
    this.persistLocal(sanitized);
  }

  formatMoney(minorUnits: number, currency: 'ARS' | 'USD' = 'ARS', showSign = false): string {
    return formatMoney(minorUnits, currency, showSign, this.config());
  }

  formatRate(value: number): string {
    return formatRate(value, this.config());
  }

  private loadInitial(): NumberFormatConfig {
    try {
      const raw = localStorage.getItem(NUMBER_FORMAT_STORAGE_KEY);
      if (raw) {
        return sanitizeNumberFormatConfig(JSON.parse(raw) as Partial<NumberFormatConfig>);
      }
    } catch {
      // ignore storage errors
    }
    return { ...DEFAULT_NUMBER_FORMAT };
  }

  private persistLocal(cfg: NumberFormatConfig): void {
    try {
      localStorage.setItem(NUMBER_FORMAT_STORAGE_KEY, JSON.stringify(cfg));
    } catch {
      // ignore storage errors
    }
  }
}
