import { describe, expect, it } from 'vitest';
import {
  DEFAULT_NUMBER_FORMAT,
  firstDayOfNextMonth,
  formatMoney,
  formatRate,
  fromMinorUnits,
  parseFlexibleDecimal,
  sanitizeNumberFormatConfig,
  setActiveNumberFormat,
  toMinorUnits,
  toNullableNumber,
} from './core/models/finance.models';

describe('finance.models helpers', () => {
  it('converts between decimal and minor units without floating drift', () => {
    expect(toMinorUnits(1592240.21)).toBe(159224021);
    expect(fromMinorUnits(159224021)).toBe(1592240.21);
    expect(toMinorUnits(0.1 + 0.2)).toBe(30);
  });

  it('computes first day of next month correctly including December rollover', () => {
    expect(firstDayOfNextMonth('2026-11-30')).toBe('2026-12-01');
    expect(firstDayOfNextMonth('2026-12-31')).toBe('2027-01-01');
  });

  it('formats ARS and USD amounts always with 2 decimal digits and respects culture separators', () => {
    setActiveNumberFormat(DEFAULT_NUMBER_FORMAT);
    expect(formatMoney(4250000, 'ARS')).toBe('$ 42.500,00');
    expect(formatMoney(-900000, 'ARS')).toBe('-$ 9.000,00');
    expect(formatMoney(2000, 'USD')).toBe('US$ 20,00');
    expect(formatMoney(167, 'USD')).toBe('US$ 1,67');
    expect(formatMoney(3000000, 'ARS', true)).toBe('+$ 30.000,00');

    // Cultura EE.UU. / Internacional
    const enUs = { thousandsSeparator: ',' as const, decimalSeparator: '.' as const };
    expect(formatMoney(123456789, 'ARS', false, enUs)).toBe('$ 1,234,567.89');
    expect(formatMoney(2000, 'USD', false, enUs)).toBe('US$ 20.00');
    expect(formatRate(1250.5, enUs)).toBe('1,250.50');

    // Espacio + coma y sin miles
    expect(
      formatMoney(123450, 'ARS', false, { thousandsSeparator: ' ', decimalSeparator: ',' }),
    ).toBe('$ 1 234,50');
    expect(
      formatMoney(123450, 'ARS', false, { thousandsSeparator: '', decimalSeparator: ',' }),
    ).toBe('$ 1234,50');

    // Evita separadores idénticos
    expect(
      sanitizeNumberFormatConfig({ thousandsSeparator: ',', decimalSeparator: ',' }),
    ).toEqual({ thousandsSeparator: '.', decimalSeparator: ',' });
  });

  it('parses flexible decimal inputs accepting both comma and dot for cents', () => {
    expect(toNullableNumber('')).toBeNull();
    expect(toNullableNumber(null)).toBeNull();
    expect(toNullableNumber(undefined)).toBeNull();
    expect(toNullableNumber('-')).toBeNull();
    expect(toNullableNumber('0')).toBe(0);
    expect(toNullableNumber(1234.5)).toBe(1234.5);
    expect(parseFlexibleDecimal('20,5')).toBe(20.5);
    expect(parseFlexibleDecimal('20.5')).toBe(20.5);
    expect(parseFlexibleDecimal('1,67')).toBe(1.67);
    expect(parseFlexibleDecimal('1.67')).toBe(1.67);
    expect(parseFlexibleDecimal('1.234,56')).toBe(1234.56);
    expect(parseFlexibleDecimal('1,234.56')).toBe(1234.56);
    expect(parseFlexibleDecimal('1 234,56')).toBe(1234.56);
    expect(parseFlexibleDecimal('-45,25')).toBe(-45.25);
    expect(parseFlexibleDecimal('20,')).toBe(20);
    expect(parseFlexibleDecimal('20.')).toBe(20);
  });
});
