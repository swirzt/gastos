import { describe, expect, it } from 'vitest';
import { LOCAL_USER_ID, type Origin } from '../models/finance.models';
import { buildCatalogDedupPlan } from './catalog-dedup';

describe('catalog-dedup', () => {
  it('picks the referenced or synced origin as canonical and remaps local seed duplicates', () => {
    const serverUserId = '11111111-1111-1111-1111-111111111111';
    const mpLocalSeed: Origin = {
      id: 'local-mp',
      userId: LOCAL_USER_ID,
      name: 'MercadoPago',
      kind: 'digital',
      supportsArs: true,
      supportsUsd: false,
      includeInReconciliation: true,
      color: '#23437D',
      sortOrder: 2,
      archived: false,
      createdAtUtc: '2026-11-30T10:00:00.000Z',
      updatedAtUtc: '2026-11-30T10:00:00.000Z',
      deletedAtUtc: null,
    };

    const mpFromServer: Origin = {
      ...mpLocalSeed,
      id: 'server-mp',
      userId: serverUserId,
      createdAtUtc: '2026-11-30T12:00:00.000Z',
    };

    const plan = buildCatalogDedupPlan([mpLocalSeed, mpFromServer], new Map());
    expect(plan.duplicates.map((d) => d.id)).toEqual(['local-mp']);
    expect(plan.remap.get('local-mp')).toBe('server-mp');

    // If local-mp actually had more transactions referencing it, it wins
    const planWithRefs = buildCatalogDedupPlan(
      [mpLocalSeed, mpFromServer],
      new Map([['local-mp', 15], ['server-mp', 2]]),
    );
    expect(planWithRefs.duplicates.map((d) => d.id)).toEqual(['server-mp']);
    expect(planWithRefs.remap.get('server-mp')).toBe('local-mp');
  });
});
