import {
  type Category,
  type ExpenseGroup,
  fromMinorUnits,
  type Origin,
  type Transaction,
} from '../models/finance.models';

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value == null ? '' : String(value);
  if (/[",\n\r;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Genera un archivo CSV UTF-8 con BOM (compatible con Excel en español)
 * para exportar todos los movimientos del libro diario.
 */
export function buildTransactionsCsv(
  transactions: Transaction[],
  categoriesMap: Map<string, Category>,
  originsMap: Map<string, Origin>,
  groupsMap: Map<string, ExpenseGroup>,
): string {
  const header = [
    'Fecha',
    'Tipo',
    'Descripcion',
    'Categoria',
    'Origen',
    'Destino',
    'Moneda',
    'Monto',
    'MonedaDestino',
    'MontoDestino',
    'Grupo',
    'Notas',
  ];

  const rows = transactions
    .filter((t) => !t.deletedAtUtc)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAtUtc.localeCompare(b.createdAtUtc))
    .map((tx) => {
      const cat = tx.categoryId ? (categoriesMap.get(tx.categoryId)?.name ?? '') : '';
      const orig = originsMap.get(tx.originId)?.name ?? '';
      const dest = tx.destinationOriginId ? (originsMap.get(tx.destinationOriginId)?.name ?? '') : '';
      const grp = tx.groupId ? (groupsMap.get(tx.groupId)?.name ?? '') : '';
      return [
        tx.date,
        tx.type,
        tx.description,
        cat,
        orig,
        dest,
        tx.currency,
        fromMinorUnits(tx.amountMinorUnits).toFixed(2),
        tx.destinationCurrency ?? '',
        tx.destinationAmountMinorUnits != null
          ? fromMinorUnits(tx.destinationAmountMinorUnits).toFixed(2)
          : '',
        grp,
        tx.notes ?? '',
      ]
        .map(escapeCsvCell)
        .join(',');
    });

  return '\uFEFF' + [header.join(','), ...rows].join('\r\n');
}
