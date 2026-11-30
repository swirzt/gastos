import { describe, expect, it } from 'vitest';
import {
  firstDayOfNextMonth,
  formatMoney,
  fromMinorUnits,
  toMinorUnits,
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

  it('formats ARS and USD amounts with signs', () => {
    expect(formatMoney(4250000, 'ARS')).toContain('$ ');
    expect(formatMoney(-900000, 'ARS')).toContain('-$ ');
    expect(formatMoney(12000, 'USD')).toContain('US$ ');
    expect(formatMoney(3000000, 'ARS', true)).toContain('+$ ');
  });
});
