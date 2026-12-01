import { describe, expect, it } from 'vitest';
import {
  analyzeExcelWorkbook,
  excelSerialToIso,
  parseAmountNumber,
  parseMonthYearHeader,
  resolveImportedFixedEntryStatus,
} from './excel-import';

describe('excel-import parser', () => {
  it('converts Excel date serials and Argentine amount formats accurately', () => {
    expect(excelSerialToIso(46327)).toBe('2026-11-01');
    expect(parseAmountNumber('1.234,56')).toBeCloseTo(1234.56, 2);
    expect(parseAmountNumber('$ 5.600')).toBe(5600);
    expect(parseMonthYearHeader('junio 2024')).toEqual({ year: 2024, month: 6 });
    expect(parseMonthYearHeader('45444.0')).toEqual({ year: 2024, month: 6 });
  });

  it('parses Registro Gastos Mensuales sheets (ARS + USD) and flags carry-over rows in later months', () => {
    const analysis = analyzeExcelWorkbook([
      {
        name: 'Noviembre 2026',
        rows: [
          ['Dia', 'Nombre', 'Categoría', 'Debe', 'Haber', 'Origen', null, null, null, 'Dia', 'Nombre', 'Categoría', 'Debe', 'Haber', 'Origen'],
          [46327, 'Restante Efectivo', 'Ingreso', 2420, null, 'Efectivo', null, null, null, 46331, 'Compra Dolares', 'Retiro/Deposito', 46, null, 'BBVA'],
          [46327, 'Heladito', 'Comida', null, 5600, 'MercadoPago', null, null, null, 46331, 'Credito BBVA', 'Tarjeta Credito', null, 46, 'BBVA'],
        ],
      },
      {
        name: 'Octubre 2026',
        rows: [
          ['Dia', 'Nombre', 'Categoría', 'Debe', 'Haber', 'Origen'],
          [46296, 'Restante Efectivo', 'Ingreso', 10000, null, 'Efectivo'],
          [46297, 'Super', 'Comida', null, 7580, 'MercadoPago'],
        ],
      },
      {
        name: 'Fijos Mensuales 2026',
        rows: [
          ['Cosa', 'Enero', 'Febrero', 'Marzo'],
          ['Ros - Alquiler', 550000, 550000, 599300],
          ['Total Servicios', 550000, 550000, 599300],
        ],
      },
    ]);

    expect(analysis.kind).toBe('registro_gastos');
    expect(analysis.monthlySheets.length).toBe(2);
    // Octubre 2026 es el mes más antiguo => su Restante Efectivo NO es carryOver
    const octCarry = analysis.transactions.find(
      (t) => t.sheetName === 'Octubre 2026' && t.description === 'Restante Efectivo',
    );
    expect(octCarry?.isCarryOver).toBe(false);

    // Noviembre 2026 es posterior => su Restante Efectivo SÍ es carryOver
    const novCarry = analysis.transactions.find(
      (t) => t.sheetName === 'Noviembre 2026' && t.description === 'Restante Efectivo',
    );
    expect(novCarry?.isCarryOver).toBe(true);

    // Detecta el bloque USD en columnas J..O
    const usdTxs = analysis.transactions.filter((t) => t.currency === 'USD');
    expect(usdTxs.length).toBe(2);
    expect(usdTxs[0].amountMinorUnits).toBe(4600);

    // Detecta fijos mensuales ignorando fila Total
    expect(analysis.fixedRows.length).toBe(1);
    expect(analysis.fixedRows[0].name).toBe('Ros - Alquiler');
    expect(analysis.fixedRows[0].monthlyAmounts.length).toBe(3);
  });

  it('parses Deudas Tarjeta matrix sheets for ARS and USD and marks best sheet recommended', () => {
    const analysis = analyzeExcelWorkbook([
      {
        name: 'TABLA JUN 2024 - JUL 2028',
        rows: [
          ['Producto / Mes', 'junio 2024', 'julio 2024', 'agosto 2024'],
          ['Total', 100000, 100000, 50000],
          ['Pax asistance', 54442.5, 54442.5, 54442.5],
          ['Zapatillas', 169398, null, null],
        ],
      },
      {
        name: 'DOLARES TABLA JUN 2024 - JUL 20',
        rows: [
          ['Producto / Mes', 'junio 2024', 'julio 2024', 'agosto 2024'],
          ['Invencible Compendium', null, 123.43, null],
        ],
      },
    ]);

    expect(analysis.kind).toBe('deudas_tarjeta');
    expect(analysis.cardSheets.length).toBe(2);
    expect(analysis.cardSheets.every((s) => s.recommended)).toBe(true);

    const pax = analysis.cardPurchases.find((p) => p.description === 'Pax asistance');
    expect(pax?.installments.length).toBe(3);
    expect(pax?.currency).toBe('ARS');
    expect(pax?.totalAmountMinorUnits).toBe(16332750);

    const usd = analysis.cardPurchases.find((p) => p.description === 'Invencible Compendium');
    expect(usd?.currency).toBe('USD');
    expect(usd?.firstStatementMonth).toBe(7);
    expect(usd?.totalAmountMinorUnits).toBe(12343);
  });

  it('eliminates chained USD carry-overs (Restante Junio & Dolares Banco) so final USD balance is exact', () => {
    const analysis = analyzeExcelWorkbook([
      {
        name: 'Junio 2025',
        rows: [
          ['Dia', 'Nombre', 'Categoría', 'Debe', 'Haber', 'Origen', null, null, null, 'Dia', 'Nombre', 'Categoría', 'Debe', 'Haber', 'Origen'],
          [45810, 'Gasto', 'Comida', null, 1000, 'MercadoPago', null, null, null, 45810, 'Sobrante Dolar', 'Ingreso', 76.57, null, 'BBVA'],
          [45811, 'Gasto2', 'Comida', null, 500, 'MercadoPago', null, null, null, 45811, 'Compra', 'Ingreso', 125.25, null, 'BBVA'],
          [45812, 'Gasto3', 'Comida', null, 500, 'MercadoPago', null, null, null, 45812, 'Pago', 'Tarjeta Credito', null, 76.57, 'BBVA'],
        ],
      },
      {
        name: 'Julio 2025',
        rows: [
          ['Dia', 'Nombre', 'Categoría', 'Debe', 'Haber', 'Origen', null, null, null, 'Dia', 'Nombre', 'Categoría', 'Debe', 'Haber', 'Origen'],
          [45840, 'Restante Efectivo', 'Ingreso', 100, null, 'Efectivo', null, null, null, 45840, 'Restante Junio', 'Ingreso', 125.25, null, 'BBVA'],
          [45841, 'Super', 'Comida', null, 100, 'MercadoPago', null, null, null, 45841, 'Pago TC', 'Tarjeta Credito', null, 125.25, 'BBVA'],
        ],
      },
      {
        name: 'Abril 2026',
        rows: [
          ['Dia', 'Nombre', 'Categoría', 'Debe', 'Haber', 'Origen', null, null, null, 'Dia', 'Nombre', 'Categoría', 'Debe', 'Haber', 'Origen'],
          [46113, 'Restante Efectivo', 'Ingreso', 100, null, 'Efectivo', null, null, null, 46113, 'Dolares Banco', 'Ingreso', 560, null, 'BBVA'],
          [46114, 'Super', 'Comida', null, 100, 'MercadoPago', null, null, null, 46114, 'Tarjeta BBVA', 'Tarjeta Credito', null, 389.76, 'BBVA'],
        ],
      },
      {
        name: 'Mayo 2026',
        rows: [
          ['Dia', 'Nombre', 'Categoría', 'Debe', 'Haber', 'Origen', null, null, null, 'Dia', 'Nombre', 'Categoría', 'Debe', 'Haber', 'Origen'],
          [46143, 'Restante Efectivo', 'Ingreso', 100, null, 'Efectivo', null, null, null, 46143, 'Dolares Banco', 'Ingreso', 170.24, null, 'BBVA'],
          [46144, 'Super', 'Comida', null, 100, 'MercadoPago', null, null, null, 46144, 'Pago TC', 'Tarjeta Credito', null, 170.24, 'BBVA'],
        ],
      },
    ]);

    const nonCarryUsd = analysis.transactions.filter((t) => t.currency === 'USD' && !t.isCarryOver);
    const usdNet = nonCarryUsd.reduce(
      (sum, t) => sum + (t.type === 'in' ? t.amountMinorUnits : -t.amountMinorUnits),
      0,
    );
    expect(usdNet).toBe(0);
  });

  it('classifies Deudas Tarjeta rows by fill color (yellow=MP, orange=BBVA, green=paid)', () => {
    const analysis = analyzeExcelWorkbook([
      {
        name: 'TABLA JUN 2024 - JUL 2028',
        rows: [
          ['Producto / Mes', 'octubre 2026', 'noviembre 2026', 'diciembre 2026'],
          ['Lavarropas', 176992, 176992, 176992],
          ['Comics DC', 28933, 28933, 28933],
        ],
        cellColors: [
          [null, null, null, null],
          ['FFFF00', '00FF00', 'FFFF00', 'FFFF00'],
          ['FF9900', '00FF00', 'FF9900', 'FF9900'],
        ],
      },
    ]);

    const lav = analysis.cardPurchases.find((p) => p.description === 'Lavarropas');
    const dc = analysis.cardPurchases.find((p) => p.description === 'Comics DC');
    expect(lav?.colorHint).toBe('mercadopago');
    expect(lav?.installments[0].isPaidByColor).toBe(true);
    expect(lav?.installments[1].isPaidByColor).toBe(false);
    expect(dc?.colorHint).toBe('bbva');
  });

  it('ignores credential/note rows in Fijos Mensuales and resolves paid/pending status by mode', () => {
    const analysis = analyzeExcelWorkbook([
      {
        name: 'Fijos Mensuales 2026',
        rows: [
          ['Cosa', 'Octubre', 'Noviembre', 'Diciembre'],
          ['Ros - Alquiler', 599300, 599300, 636959],
          ['Claude', 20, 20, null],
          ['usuario@gmail.com', 1.61, null, null],
          ['msampjcf8N', 5.38, null, null],
          ['Cuenta Litoral Gas', 0.8, null, null],
        ],
      },
    ]);

    expect(analysis.fixedRows.map((r) => r.name)).toEqual(['Ros - Alquiler', 'Claude']);
    expect(analysis.fixedRows[1].currency).toBe('USD');

    // Importando en Noviembre 2026:
    expect(resolveImportedFixedEntryStatus(2026, 11, 2026, 11, 'through_current')).toBe('paid');
    expect(resolveImportedFixedEntryStatus(2026, 12, 2026, 11, 'through_current')).toBe('pending');
    expect(resolveImportedFixedEntryStatus(2026, 11, 2026, 11, 'before_current')).toBe('pending');
    expect(resolveImportedFixedEntryStatus(2026, 10, 2026, 11, 'before_current')).toBe('paid');
    expect(resolveImportedFixedEntryStatus(2026, 10, 2026, 11, 'all_pending')).toBe('pending');
  });
});
