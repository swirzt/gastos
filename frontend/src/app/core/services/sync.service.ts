import { computed, inject, Injectable, signal } from '@angular/core';
import { db, deduplicateLocalCatalogs } from '../db/gastos-db';
import {
  type BaseEntity,
  type CardInstallment,
  type CardPurchase,
  type CardStatementAdjustment,
  type Category,
  type CreditCard,
  type ExpenseGroup,
  type FixedEntry,
  type FixedExpense,
  type FixedGroup,
  generateId,
  LOCAL_USER_ID,
  type Origin,
  type Reconciliation,
  type ReimbursementLink,
  type SyncEntityType,
  type Transaction,
} from '../models/finance.models';
import { FinanceStoreService } from './finance-store.service';

const SYNC_CONFIG_KEY = 'gastos_sync_session_v1';

export interface SyncSessionState {
  /** Vacío ('') usa el mismo origen (`/api/...`) detrás de Nginx. */
  apiBaseUrl: string;
  accessToken: string | null;
  expiresAtUtc: string | null;
  userId: string | null;
  email: string | null;
  displayName: string | null;
  lastSyncedAtUtc: string | null;
  lastSyncedUserId?: string | null;
  lastSyncedApiBaseUrl?: string | null;
}

interface AuthResponse {
  accessToken: string;
  expiresAtUtc: string;
  userId: string;
  email: string;
  displayName: string;
}

export interface ServerHealthInfo {
  status: string;
  service: string;
  version?: string;
  commit?: string;
  builtAtUtc?: string;
  serverTimeUtc?: string;
}

interface SyncPushResponse {
  serverTimeUtc: string;
  appliedCount: number;
  skippedCount: number;
  appliedMutationIds: string[];
  errors: { clientMutationId: string; entityType: string; entityId: string; error: string }[];
}

interface SyncPullResponse {
  serverTimeUtc: string;
  origins: Origin[];
  categories: Category[];
  creditCards: CreditCard[];
  transactions: Transaction[];
  reconciliations: Reconciliation[];
  cardPurchases: CardPurchase[];
  cardInstallments: CardInstallment[];
  fixedGroups: FixedGroup[];
  fixedExpenses: FixedExpense[];
  fixedEntries: FixedEntry[];
  expenseGroups: ExpenseGroup[];
  reimbursementLinks: ReimbursementLink[];
  cardStatementAdjustments?: CardStatementAdjustment[];
}

const DEFAULT_SESSION: SyncSessionState = {
  apiBaseUrl: '',
  accessToken: null,
  expiresAtUtc: null,
  userId: null,
  email: null,
  displayName: null,
  lastSyncedAtUtc: null,
  lastSyncedUserId: null,
  lastSyncedApiBaseUrl: null,
};

export type IncomingMergeAction = 'apply_and_count' | 'sync_user_id_only' | 'skip';

/**
 * Decide cómo aplicar un registro recibido en /api/sync/pull respecto del estado local.
 * - Solo cuenta como recibido si no existía localmente o si trae un updatedAtUtc estrictamente más nuevo.
 * - Si tiene el mismo timestamp pero en local seguía con LOCAL_USER_ID (eco del push propio), actualiza
 *   el registro para reflejar el userId real del servidor sin contarlo como recibido.
 */
export function classifyIncomingEntity(
  local: Pick<BaseEntity, 'updatedAtUtc' | 'userId'> | undefined,
  incoming: Pick<BaseEntity, 'updatedAtUtc' | 'userId'>,
): IncomingMergeAction {
  if (!local) return 'apply_and_count';

  const incomingMs = Date.parse(incoming.updatedAtUtc);
  const localMs = Date.parse(local.updatedAtUtc);
  const hasValidMs = Number.isFinite(incomingMs) && Number.isFinite(localMs);

  const isNewer = hasValidMs
    ? incomingMs > localMs
    : incoming.updatedAtUtc > local.updatedAtUtc;
  if (isNewer) return 'apply_and_count';

  const isSameTimestamp = hasValidMs
    ? incomingMs === localMs
    : incoming.updatedAtUtc === local.updatedAtUtc;
  if (isSameTimestamp && local.userId === LOCAL_USER_ID && incoming.userId !== LOCAL_USER_ID) {
    return 'sync_user_id_only';
  }

  return 'skip';
}

@Injectable({ providedIn: 'root' })
export class SyncService {
  private readonly store = inject(FinanceStoreService);

  readonly session = signal<SyncSessionState>(this.loadSession());
  readonly syncing = signal<boolean>(false);
  readonly lastError = signal<string | null>(null);
  readonly lastSummary = signal<string | null>(null);
  readonly online = signal<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  private lastAutoSyncMs = 0;
  /** Site key de Turnstile por URL de servidor (solo respuestas exitosas). */
  private readonly turnstileSiteKeys = new Map<string, string | null>();

  readonly isAuthenticated = computed(() => {
    const s = this.session();
    if (!s.accessToken) return false;
    if (s.expiresAtUtc && new Date(s.expiresAtUtc).getTime() <= Date.now()) return false;
    return true;
  });

  readonly statusBadge = computed(() => {
    if (!this.isAuthenticated()) {
      return { label: 'Guardado local', tone: 'local' as const };
    }
    if (!this.online()) {
      return { label: 'Offline (local)', tone: 'warn' as const };
    }
    if (this.syncing()) {
      return { label: 'Sincronizando...', tone: 'info' as const };
    }
    const pending = this.store.pendingSyncCount();
    if (pending > 0) {
      return { label: `Pendiente (${pending})`, tone: 'warn' as const };
    }
    return { label: 'Sincronizado', tone: 'ok' as const };
  });

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        this.online.set(true);
        this.triggerBackgroundSync(0);
      });
      window.addEventListener('offline', () => this.online.set(false));
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          this.triggerBackgroundSync(30_000);
        }
      });
    }
  }

  /** Lanza un sync incremental silencioso en segundo plano (sin bloquear el arranque offline). */
  triggerBackgroundSync(minIntervalMs = 30_000): void {
    if (!this.isAuthenticated() || !this.online() || this.syncing()) return;
    const now = Date.now();
    if (minIntervalMs > 0 && now - this.lastAutoSyncMs < minIntervalMs) return;
    this.lastAutoSyncMs = now;
    void this.syncNow().catch(() => {});
  }

  setApiBaseUrl(url: string): void {
    const cleaned = url.trim().replace(/\/+$/, '');
    this.saveSession({ ...this.session(), apiBaseUrl: cleaned });
  }

  async fetchServerHealth(): Promise<ServerHealthInfo> {
    const s = this.session();
    const res = await fetch(`${s.apiBaseUrl}/api/health`, {
      method: 'GET',
      cache: 'no-store',
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as ServerHealthInfo;
  }

  /** `GET /api/auth/config`. Devuelve null si el servidor no exige Turnstile. */
  async fetchTurnstileSiteKey(): Promise<string | null> {
    const baseUrl = this.session().apiBaseUrl;
    const cached = this.turnstileSiteKeys.get(baseUrl);
    if (cached !== undefined) return cached;

    const res = await fetch(`${baseUrl}/api/auth/config`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const body = (await res.json()) as { turnstileSiteKey?: string | null };
    const siteKey = body.turnstileSiteKey || null;
    this.turnstileSiteKeys.set(baseUrl, siteKey);
    return siteKey;
  }

  /** Descarta la config cacheada (por si cambió en el servidor). */
  clearTurnstileConfig(): void {
    this.turnstileSiteKeys.clear();
  }

  async register(
    email: string,
    password: string,
    displayName: string,
    turnstileToken?: string,
  ): Promise<void> {
    this.lastError.set(null);
    let res: AuthResponse;
    try {
      res = await this.fetchJson<AuthResponse>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim(),
          password,
          displayName: displayName.trim(),
          turnstileToken,
        }),
      });
    } catch (err) {
      this.lastError.set(err instanceof Error ? err.message : 'No se pudo crear la cuenta');
      throw err;
    }
    this.applyAuthResponse(res);
  }

  async login(email: string, password: string): Promise<void> {
    this.lastError.set(null);
    let res: AuthResponse;
    try {
      res = await this.fetchJson<AuthResponse>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password }),
      });
    } catch (err) {
      this.lastError.set(err instanceof Error ? err.message : 'No se pudo iniciar sesión');
      throw err;
    }
    this.applyAuthResponse(res);
  }

  private applyAuthResponse(res: AuthResponse): void {
    const current = this.session();
    const prevSyncUserId = current.lastSyncedUserId ?? current.userId;
    const prevSyncApiBaseUrl = current.lastSyncedApiBaseUrl ?? current.apiBaseUrl;
    const keepLastSync =
      Boolean(current.lastSyncedAtUtc) &&
      prevSyncUserId === res.userId &&
      prevSyncApiBaseUrl === current.apiBaseUrl;

    this.saveSession({
      ...current,
      accessToken: res.accessToken,
      expiresAtUtc: res.expiresAtUtc,
      userId: res.userId,
      email: res.email,
      displayName: res.displayName,
      lastSyncedAtUtc: keepLastSync ? current.lastSyncedAtUtc : null,
      lastSyncedUserId: keepLastSync ? res.userId : null,
      lastSyncedApiBaseUrl: keepLastSync ? current.apiBaseUrl : null,
    });
  }

  logout(): void {
    const current = this.session();
    const hasLastSync = Boolean(current.lastSyncedAtUtc);
    this.saveSession({
      ...DEFAULT_SESSION,
      apiBaseUrl: current.apiBaseUrl,
      lastSyncedAtUtc: current.lastSyncedAtUtc,
      lastSyncedUserId: hasLastSync ? (current.lastSyncedUserId ?? current.userId) : null,
      lastSyncedApiBaseUrl: hasLastSync
        ? (current.lastSyncedApiBaseUrl ?? current.apiBaseUrl)
        : null,
    });
    this.lastSummary.set(null);
    this.lastError.set(null);
  }

  /**
   * Encola todas las tablas locales actuales en syncOutbox y las sube al servidor.
   * Útil al vincular una cuenta por primera vez después de usar la app offline.
   */
  async pushFullLocalBackup(): Promise<{ applied: number; errors: number }> {
    const tables: { type: SyncEntityType; rows: BaseEntity[] }[] = [
      { type: 'origin', rows: await db.origins.toArray() },
      { type: 'category', rows: await db.categories.toArray() },
      { type: 'creditCard', rows: await db.creditCards.toArray() },
      { type: 'fixedGroup', rows: await db.fixedGroups.toArray() },
      { type: 'expenseGroup', rows: await db.expenseGroups.toArray() },
      { type: 'transaction', rows: await db.transactions.toArray() },
      { type: 'cardPurchase', rows: await db.cardPurchases.toArray() },
      { type: 'cardInstallment', rows: await db.cardInstallments.toArray() },
      { type: 'fixedExpense', rows: await db.fixedExpenses.toArray() },
      { type: 'fixedEntry', rows: await db.fixedEntries.toArray() },
      { type: 'reconciliation', rows: await db.reconciliations.toArray() },
      { type: 'reimbursementLink', rows: await db.reimbursementLinks.toArray() },
      { type: 'cardStatementAdjustment', rows: await db.cardStatementAdjustments.toArray() },
    ];

    const now = new Date().toISOString();
    await db.transaction('rw', [db.syncOutbox], async () => {
      await db.syncOutbox.clear();
      for (const t of tables) {
        for (const row of t.rows) {
          await db.syncOutbox.add({
            clientMutationId: generateId(),
            entityType: t.type,
            entityId: row.id,
            operation: row.deletedAtUtc ? 'delete' : 'upsert',
            payloadJson: JSON.stringify(row),
            createdAtUtc: now,
          });
        }
      }
    });

    return this.syncNow();
  }

  /** Ejecuta Push (outbox local -> server) y luego Pull incremental (server -> local). */
  async syncNow(fullPull = false): Promise<{ applied: number; errors: number }> {
    if (!this.isAuthenticated()) {
      throw new Error('Iniciá sesión en tu servidor para sincronizar.');
    }
    if (this.syncing()) {
      return { applied: 0, errors: 0 };
    }

    this.syncing.set(true);
    this.lastError.set(null);

    try {
      let totalApplied = 0;
      let totalErrors = 0;

      // 1. PUSH en lotes de 150 mutaciones
      const outbox = await db.syncOutbox.orderBy('id').toArray();
      const batchSize = 150;
      for (let i = 0; i < outbox.length; i += batchSize) {
        const batch = outbox.slice(i, i + batchSize);
        const mutations = batch.map((m) => ({
          clientMutationId: m.clientMutationId,
          entityType: m.entityType,
          entityId: m.entityId,
          operation: m.operation,
          payload: JSON.parse(m.payloadJson),
          createdAtUtc: m.createdAtUtc,
        }));

        const pushRes = await this.fetchJson<SyncPushResponse>('/api/sync/push', {
          method: 'POST',
          body: JSON.stringify({ mutations }),
        });

        totalApplied += pushRes.appliedCount;
        totalErrors += pushRes.errors.length;

        const appliedSet = new Set(pushRes.appliedMutationIds);
        const idsToRemove = batch
          .filter((b) => appliedSet.has(b.clientMutationId) && b.id != null)
          .map((b) => b.id!);

        if (idsToRemove.length > 0) {
          await db.syncOutbox.bulkDelete(idsToRemove);
        }
      }

      // 2. PULL incremental (o completo si fullPull = true)
      const currentSession = this.session();
      const canIncremental =
        !fullPull &&
        Boolean(currentSession.lastSyncedAtUtc) &&
        (currentSession.lastSyncedUserId == null ||
          currentSession.lastSyncedUserId === currentSession.userId) &&
        (currentSession.lastSyncedApiBaseUrl == null ||
          currentSession.lastSyncedApiBaseUrl === currentSession.apiBaseUrl);
      const since = canIncremental ? currentSession.lastSyncedAtUtc : null;
      const query = since ? `?sinceUtc=${encodeURIComponent(since)}` : '';
      const pullRes = await this.fetchJson<SyncPullResponse>(`/api/sync/pull${query}`, {
        method: 'GET',
      });

      const mergedCount = await this.mergePullResponse(pullRes, fullPull);
      await deduplicateLocalCatalogs(true);

      const latestSession = this.session();
      this.saveSession({
        ...latestSession,
        lastSyncedAtUtc: pullRes.serverTimeUtc,
        lastSyncedUserId: latestSession.userId,
        lastSyncedApiBaseUrl: latestSession.apiBaseUrl,
      });

      this.lastSummary.set(
        `Subidos: ${totalApplied} · Recibidos: ${mergedCount}` +
          (totalErrors > 0 ? ` · Errores: ${totalErrors}` : ''),
      );

      return { applied: totalApplied, errors: totalErrors };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error de red al sincronizar';
      this.lastError.set(msg);
      throw err;
    } finally {
      this.syncing.set(false);
    }
  }

  private async mergePullResponse(pull: SyncPullResponse, replaceLocal = false): Promise<number> {
    let merged = 0;

    const serverHasData =
      pull.origins.length > 0 ||
      pull.categories.length > 0 ||
      pull.transactions.length > 0;

    const mergeTable = async <T extends BaseEntity>(
      table: {
        clear: () => Promise<void>;
        get: (id: string) => Promise<T | undefined>;
        put: (row: T) => Promise<unknown>;
        bulkPut: (rows: T[]) => Promise<unknown>;
      },
      incoming: T[] | undefined,
    ) => {
      if (replaceLocal && serverHasData) {
        await table.clear();
        if (incoming?.length) {
          await table.bulkPut(incoming);
          merged += incoming.length;
        }
        return;
      }
      if (!incoming?.length) return;
      for (const row of incoming) {
        const local = await table.get(row.id);
        const action = classifyIncomingEntity(local, row);
        if (action === 'apply_and_count') {
          await table.put(row);
          merged++;
        } else if (action === 'sync_user_id_only') {
          await table.put(row);
        }
      }
    };

    await db.transaction(
      'rw',
      [
        db.origins,
        db.categories,
        db.creditCards,
        db.transactions,
        db.reconciliations,
        db.cardPurchases,
        db.cardInstallments,
        db.cardStatementAdjustments,
        db.fixedGroups,
        db.fixedExpenses,
        db.fixedEntries,
        db.expenseGroups,
        db.reimbursementLinks,
      ],
      async () => {
        await mergeTable(db.origins, pull.origins);
        await mergeTable(db.categories, pull.categories);
        await mergeTable(db.creditCards, pull.creditCards);
        await mergeTable(db.fixedGroups, pull.fixedGroups);
        await mergeTable(db.expenseGroups, pull.expenseGroups);
        await mergeTable(db.transactions, pull.transactions);
        await mergeTable(db.cardPurchases, pull.cardPurchases);
        await mergeTable(db.cardInstallments, pull.cardInstallments);
        await mergeTable(db.cardStatementAdjustments, pull.cardStatementAdjustments);
        await mergeTable(db.fixedExpenses, pull.fixedExpenses);
        await mergeTable(db.fixedEntries, pull.fixedEntries);
        await mergeTable(db.reconciliations, pull.reconciliations);
        await mergeTable(db.reimbursementLinks, pull.reimbursementLinks);
      },
    );

    return merged;
  }

  private async fetchJson<T>(path: string, init: RequestInit): Promise<T> {
    const s = this.session();
    const url = `${s.apiBaseUrl}${path}`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(init.headers as Record<string, string> | undefined),
    };
    if (s.accessToken) {
      headers['Authorization'] = `Bearer ${s.accessToken}`;
    }

    const res = await fetch(url, { ...init, headers });
    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const body = await res.json();
        if (body?.message) detail = body.message;
        else if (Array.isArray(body?.errors)) detail = body.errors.join(' · ');
      } catch {
        // ignore JSON parse error
      }
      if (res.status === 401) {
        this.logout();
      }
      throw new Error(detail);
    }
    return (await res.json()) as T;
  }

  private loadSession(): SyncSessionState {
    try {
      const raw = localStorage.getItem(SYNC_CONFIG_KEY);
      if (!raw) return { ...DEFAULT_SESSION };
      return { ...DEFAULT_SESSION, ...(JSON.parse(raw) as Partial<SyncSessionState>) };
    } catch {
      return { ...DEFAULT_SESSION };
    }
  }

  private saveSession(next: SyncSessionState): void {
    this.session.set(next);
    try {
      localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
}
