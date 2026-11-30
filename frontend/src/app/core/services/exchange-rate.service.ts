import { computed, Injectable, signal } from '@angular/core';
import { db } from '../db/gastos-db';
import type { ExchangeRateEntry, ExchangeRateType } from '../models/finance.models';

const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hora
const PUBLIC_API_URL = 'https://dolarapi.com/v1/dolares';

interface DolarApiItem {
  casa: string;
  compra: number | null;
  venta: number | null;
}

const RATE_LABELS: Record<ExchangeRateType, string> = {
  oficial: 'Oficial',
  bolsa: 'MEP',
  tarjeta: 'Tarjeta',
  blue: 'Blue',
  cripto: 'Cripto',
};

@Injectable({ providedIn: 'root' })
export class ExchangeRateService {
  readonly rates = signal<ExchangeRateEntry[]>([]);
  readonly loading = signal<boolean>(false);
  readonly lastError = signal<string | null>(null);

  readonly ratesMap = computed(() => {
    const map = new Map<ExchangeRateType, ExchangeRateEntry>();
    for (const r of this.rates()) {
      map.set(r.rateType, r);
    }
    return map;
  });

  async init(): Promise<void> {
    const cached = await db.exchangeRates.toArray();
    if (cached.length > 0) {
      this.rates.set(cached);
    }
    await this.refresh(false);
  }

  async refresh(force = false): Promise<void> {
    const now = Date.now();
    const cached = await db.exchangeRates.toArray();
    const isFresh =
      !force &&
      cached.length > 0 &&
      cached.every((c) => new Date(c.expiresAtUtc).getTime() > now);

    if (isFresh) {
      this.rates.set(cached);
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.rates.set(cached);
      this.lastError.set('Sin conexión · usando última cotización guardada');
      return;
    }

    this.loading.set(true);
    this.lastError.set(null);

    try {
      const response = await fetch(PUBLIC_API_URL);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = (await response.json()) as DolarApiItem[];

      const fetchedAt = new Date(now).toISOString();
      const expiresAt = new Date(now + CACHE_TTL_MS).toISOString();
      const mapped: ExchangeRateEntry[] = [];

      for (const item of payload) {
        const casa = item.casa?.toLowerCase() as ExchangeRateType;
        if (casa in RATE_LABELS && typeof item.venta === 'number') {
          mapped.push({
            rateType: casa,
            label: RATE_LABELS[casa],
            buy: item.compra ?? item.venta,
            sell: item.venta,
            source: 'dolarapi.com',
            fetchedAtUtc: fetchedAt,
            expiresAtUtc: expiresAt,
          });
        }
      }

      if (mapped.length > 0) {
        await db.exchangeRates.bulkPut(mapped);
        this.rates.set(mapped);
      }
    } catch {
      this.lastError.set('No se pudo actualizar · usando último valor local');
      if (cached.length > 0) {
        this.rates.set(cached);
      }
    } finally {
      this.loading.set(false);
    }
  }

  formatAge(fetchedAtUtc: string | undefined): string {
    if (!fetchedAtUtc) return 'sin actualizar';
    const diffMin = Math.max(0, Math.round((Date.now() - new Date(fetchedAtUtc).getTime()) / 60000));
    if (diffMin < 1) return 'recién';
    if (diffMin < 60) return `hace ${diffMin}m`;
    const hours = Math.floor(diffMin / 60);
    return `hace ${hours}h`;
  }
}
