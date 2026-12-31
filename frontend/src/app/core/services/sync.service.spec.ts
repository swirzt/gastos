import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCAL_USER_ID } from '../models/finance.models';
import { FinanceStoreService } from './finance-store.service';
import { classifyIncomingEntity, SyncService } from './sync.service';

const SYNC_CONFIG_KEY = 'gastos_sync_session_v1';
const USER_A = '11111111-1111-1111-1111-111111111111';
const USER_B = '22222222-2222-2222-2222-222222222222';
const FUTURE_EXPIRY = '2099-01-01T00:00:00.000Z';

describe('classifyIncomingEntity', () => {
  const ts = '2026-12-30T12:00:00.000Z';
  const newerTs = '2026-12-30T12:05:00.000Z';
  const olderTs = '2026-12-30T11:55:00.000Z';

  it('applies and counts when entity does not exist locally', () => {
    expect(classifyIncomingEntity(undefined, { userId: USER_A, updatedAtUtc: ts })).toBe(
      'apply_and_count',
    );
  });

  it('applies and counts when server entity is strictly newer', () => {
    expect(
      classifyIncomingEntity(
        { userId: USER_A, updatedAtUtc: ts },
        { userId: USER_A, updatedAtUtc: newerTs },
      ),
    ).toBe('apply_and_count');
  });

  it('skips when server entity has the same timestamp and same userId', () => {
    expect(
      classifyIncomingEntity(
        { userId: USER_A, updatedAtUtc: ts },
        { userId: USER_A, updatedAtUtc: ts },
      ),
    ).toBe('skip');
  });

  it('skips when local entity is newer than server entity', () => {
    expect(
      classifyIncomingEntity(
        { userId: USER_A, updatedAtUtc: ts },
        { userId: USER_A, updatedAtUtc: olderTs },
      ),
    ).toBe('skip');
  });

  it('updates userId silently without counting when server echoes a freshly pushed local record', () => {
    expect(
      classifyIncomingEntity(
        { userId: LOCAL_USER_ID, updatedAtUtc: ts },
        { userId: USER_A, updatedAtUtc: ts },
      ),
    ).toBe('sync_user_id_only');
  });
});

describe('SyncService session persistence across logout/login', () => {
  let service: SyncService;
  const fetchSpy = vi.fn<typeof fetch>();

  beforeEach(() => {
    localStorage.clear();
    fetchSpy.mockReset();
    vi.stubGlobal('fetch', fetchSpy);

    TestBed.configureTestingModule({
      providers: [
        SyncService,
        {
          provide: FinanceStoreService,
          useValue: { pendingSyncCount: signal(0) },
        },
      ],
    });
    service = TestBed.inject(SyncService);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  function mockLoginResponse(userId: string, email: string): void {
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          accessToken: `token-${userId}`,
          expiresAtUtc: FUTURE_EXPIRY,
          userId,
          email,
          displayName: email,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
  }

  it('preserves lastSyncedAtUtc when re-logging into the same account after logout', async () => {
    localStorage.setItem(
      SYNC_CONFIG_KEY,
      JSON.stringify({
        apiBaseUrl: '',
        accessToken: 'expired-token',
        expiresAtUtc: FUTURE_EXPIRY,
        userId: USER_A,
        email: 'a@example.com',
        displayName: 'User A',
        lastSyncedAtUtc: '2026-12-30T10:00:00.000Z',
      }),
    );

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        SyncService,
        {
          provide: FinanceStoreService,
          useValue: { pendingSyncCount: signal(0) },
        },
      ],
    });
    service = TestBed.inject(SyncService);

    service.logout();
    expect(service.isAuthenticated()).toBe(false);
    expect(service.session().lastSyncedAtUtc).toBe('2026-12-30T10:00:00.000Z');
    expect(service.session().lastSyncedUserId).toBe(USER_A);

    mockLoginResponse(USER_A, 'a@example.com');
    await service.login('a@example.com', 'password123');

    expect(service.isAuthenticated()).toBe(true);
    expect(service.session().lastSyncedAtUtc).toBe('2026-12-30T10:00:00.000Z');
    expect(service.session().lastSyncedUserId).toBe(USER_A);
  });

  it('clears lastSyncedAtUtc when logging into a different account', async () => {
    localStorage.setItem(
      SYNC_CONFIG_KEY,
      JSON.stringify({
        apiBaseUrl: '',
        accessToken: 'token-a',
        expiresAtUtc: FUTURE_EXPIRY,
        userId: USER_A,
        email: 'a@example.com',
        displayName: 'User A',
        lastSyncedAtUtc: '2026-12-30T10:00:00.000Z',
      }),
    );

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        SyncService,
        {
          provide: FinanceStoreService,
          useValue: { pendingSyncCount: signal(0) },
        },
      ],
    });
    service = TestBed.inject(SyncService);

    service.logout();

    mockLoginResponse(USER_B, 'b@example.com');
    await service.login('b@example.com', 'password123');

    expect(service.isAuthenticated()).toBe(true);
    expect(service.session().userId).toBe(USER_B);
    expect(service.session().lastSyncedAtUtc).toBeNull();
    expect(service.session().lastSyncedUserId).toBeNull();
  });

  it('clears lastSyncedAtUtc when switching server apiBaseUrl before re-logging in', async () => {
    localStorage.setItem(
      SYNC_CONFIG_KEY,
      JSON.stringify({
        apiBaseUrl: '',
        accessToken: 'token-a',
        expiresAtUtc: FUTURE_EXPIRY,
        userId: USER_A,
        email: 'a@example.com',
        displayName: 'User A',
        lastSyncedAtUtc: '2026-12-30T10:00:00.000Z',
      }),
    );

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        SyncService,
        {
          provide: FinanceStoreService,
          useValue: { pendingSyncCount: signal(0) },
        },
      ],
    });
    service = TestBed.inject(SyncService);

    service.logout();
    service.setApiBaseUrl('https://otro-servidor.example.com');

    mockLoginResponse(USER_A, 'a@example.com');
    await service.login('a@example.com', 'password123');

    expect(service.session().lastSyncedAtUtc).toBeNull();
  });
});
