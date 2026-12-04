import {
  type BaseEntity,
  type CardPurchase,
  type CardStatementAdjustment,
  type Category,
  type CreditCard,
  type FixedExpense,
  type FixedGroup,
  LOCAL_USER_ID,
  type Origin,
  type Reconciliation,
  type Transaction,
} from '../models/finance.models';

export interface DedupCandidate extends BaseEntity {
  name: string;
}

export interface DedupPlan<T extends DedupCandidate> {
  /** Mapa de duplicateId -> canonicalId para re-apuntar foreign keys. */
  remap: Map<string, string>;
  /** Registros duplicados a eliminar o marcar deletedAtUtc. */
  duplicates: T[];
}

/**
 * Detecta entidades de catálogo duplicadas por nombre (case-insensitive) entre registros activos
 * y elige un único ganador canónico priorizando:
 *  1) Mayor cantidad de referencias existentes en transacciones/compras/fijos/arqueos.
 *  2) Registro que ya pertenece a un usuario sincronizado (userId !== LOCAL_USER_ID).
 *  3) Registro creado más recientemente actualizado o más antiguo estable.
 */
export function buildCatalogDedupPlan<T extends DedupCandidate>(
  entities: T[],
  referenceCounts: Map<string, number>,
): DedupPlan<T> {
  const active = entities.filter((e) => !e.deletedAtUtc);
  const byName = new Map<string, T[]>();

  for (const item of active) {
    const key = item.name.trim().toLowerCase();
    if (!key) continue;
    const list = byName.get(key) ?? [];
    list.push(item);
    byName.set(key, list);
  }

  const remap = new Map<string, string>();
  const duplicates: T[] = [];

  for (const group of byName.values()) {
    if (group.length < 2) continue;

    const sorted = [...group].sort((a, b) => {
      const refsDiff = (referenceCounts.get(b.id) ?? 0) - (referenceCounts.get(a.id) ?? 0);
      if (refsDiff !== 0) return refsDiff;

      const aSynced = a.userId !== LOCAL_USER_ID ? 1 : 0;
      const bSynced = b.userId !== LOCAL_USER_ID ? 1 : 0;
      if (bSynced !== aSynced) return bSynced - aSynced;

      return a.createdAtUtc.localeCompare(b.createdAtUtc) || a.id.localeCompare(b.id);
    });

    const canonical = sorted[0];
    for (let i = 1; i < sorted.length; i++) {
      remap.set(sorted[i].id, canonical.id);
      duplicates.push(sorted[i]);
    }
  }

  return { remap, duplicates };
}

export function countCatalogReferences(data: {
  transactions: Transaction[];
  reconciliations: Reconciliation[];
  cardPurchases: CardPurchase[];
  cardStatementAdjustments?: CardStatementAdjustment[];
  fixedExpenses: FixedExpense[];
}): {
  originRefs: Map<string, number>;
  categoryRefs: Map<string, number>;
  cardRefs: Map<string, number>;
  fixedGroupRefs: Map<string, number>;
} {
  const originRefs = new Map<string, number>();
  const categoryRefs = new Map<string, number>();
  const cardRefs = new Map<string, number>();
  const fixedGroupRefs = new Map<string, number>();

  const inc = (map: Map<string, number>, id: string | null | undefined) => {
    if (!id) return;
    map.set(id, (map.get(id) ?? 0) + 1);
  };

  for (const tx of data.transactions) {
    if (tx.deletedAtUtc) continue;
    inc(originRefs, tx.originId);
    inc(originRefs, tx.destinationOriginId);
    inc(categoryRefs, tx.categoryId);
  }
  for (const rec of data.reconciliations) {
    if (rec.deletedAtUtc) continue;
    for (const item of rec.items ?? []) {
      inc(originRefs, item.originId);
    }
  }
  for (const p of data.cardPurchases) {
    if (p.deletedAtUtc) continue;
    inc(cardRefs, p.creditCardId);
    inc(categoryRefs, p.categoryId);
  }
  for (const adj of data.cardStatementAdjustments ?? []) {
    if (adj.deletedAtUtc) continue;
    inc(cardRefs, adj.creditCardId);
  }
  for (const f of data.fixedExpenses) {
    if (f.deletedAtUtc) continue;
    inc(fixedGroupRefs, f.groupId);
    inc(categoryRefs, f.defaultCategoryId);
    inc(originRefs, f.defaultOriginId);
    inc(cardRefs, f.creditCardId);
  }

  return { originRefs, categoryRefs, cardRefs, fixedGroupRefs };
}

export type CatalogTableSummary = {
  origins: Origin[];
  categories: Category[];
  creditCards: CreditCard[];
  fixedGroups: FixedGroup[];
};
