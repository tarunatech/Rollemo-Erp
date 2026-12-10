import axios, { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appConfig } from '@/app/config/app.config';
import {
  createCrossTabAuthCoordinator,
  type CrossTabAuthMessage,
} from '@/modules/auth/services/crossTabAuthCoordinator';
import { evaluateCsrfDeploymentTopology } from '@/modules/auth/utils/csrfTopology';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import { attachInterceptors, detachInterceptors } from '@/services/api/interceptors';
import { createTokenStorage } from '@/services/storage/tokenStorage';
import {
  MockBroadcastChannelBus,
  MockWebLockManager,
} from '@/tests/helpers/mockBrowserAuthEnv';

function makeAuth401(config: InternalAxiosRequestConfig, message = 'Unauthorized') {
  return new AxiosError(message, 'ERR_BAD_REQUEST', config, undefined, {
    status: 401,
    statusText: 'Unauthorized',
    headers: {},
    config,
    data: {
      success: false,
      error: { code: 'UNAUTHORIZED', message },
    },
  });
}

describe('Phase 3D.1 Cross-tab refresh coordination & CSRF deployment topologies', () => {
  const disposables: Array<() => void> = [];

  afterEach(() => {
    while (disposables.length > 0) {
      disposables.pop()?.();
    }
  });

  function createSimulatedMultiTabCluster(opts: {
    withBroadcastChannel?: boolean;
    withLocks?: boolean;
    frontendOrigin?: string;
    apiBaseUrl?: string;
    lockTimeoutMs?: number;
  } = {}) {
    const lockManager = opts.withLocks === false ? undefined : new MockWebLockManager();
    const bus = opts.withBroadcastChannel === false ? undefined : new MockBroadcastChannelBus();

    // Shared browser cookie jar + strict server refresh-token family enforcement (replay = family revoked!)
    let serverActiveRt = 'rt-gen-1';
    let serverCsrfCookie = 'csrf-gen-1';
    const consumedRts = new Set<string>();
    let familyRevoked = false;
    let refreshSeq = 0;

    function createTabClient(tabName: string) {
      const store = createTokenStorage({
        readCookie: (name) => (name === appConfig.csrfCookieName ? serverCsrfCookie : null),
      });
      const eventsObserved: CrossTabAuthMessage[] = [];
      const invalidatedSpy = vi.fn();

      const coordinator = createCrossTabAuthCoordinator({
        tokenStore: store,
        onSessionInvalidated: invalidatedSpy,
        getLocks: () => lockManager,
        createBroadcastChannel: () => bus?.createChannel(),
        getFrontendOrigin: () => opts.frontendOrigin ?? 'https://erp.rollamo.com',
        getApiBaseUrl: () => opts.apiBaseUrl ?? 'https://erp.rollamo.com/api/v1',
        lockTimeoutMs: opts.lockTimeoutMs ?? 2000,
        onCrossTabEvent: (msg) => eventsObserved.push(msg),
      });

      const client = axios.create({
        baseURL: opts.apiBaseUrl ?? 'https://erp.rollamo.com/api/v1',
        withCredentials: true,
      });

      const tabExpiredToken = `jwt-expired-${tabName}`;
      store.setSessionTokens({ accessToken: tabExpiredToken, csrfToken: 'csrf-gen-1' });

      const adapter: AxiosAdapter = async (config) => {
        if (config.url === API_ENDPOINTS.AUTH.REFRESH) {
          await new Promise((r) => setTimeout(r, 15));
          const headerCsrf = config.headers?.get(appConfig.csrfHeaderName);
          if (headerCsrf !== serverCsrfCookie) {
            throw new AxiosError('CSRF mismatch', 'ERR_BAD_REQUEST', config, undefined, {
              status: 403,
              statusText: 'Forbidden',
              headers: {},
              config,
              data: { success: false, error: { code: 'FORBIDDEN', message: 'Invalid CSRF token' } },
            });
          }

          if (familyRevoked || consumedRts.has(serverActiveRt)) {
            familyRevoked = true;
            throw makeAuth401(config, 'TOKEN_REUSE_DETECTED');
          }

          const presentedRt = serverActiveRt;
          consumedRts.add(presentedRt);
          refreshSeq += 1;
          serverActiveRt = `rt-gen-${refreshSeq + 1}`;
          serverCsrfCookie = `csrf-gen-${refreshSeq + 1}`;
          const newJwt = `jwt-fresh-${refreshSeq}`;

          return {
            status: 200,
            statusText: 'OK',
            headers: { 'x-csrf-token': serverCsrfCookie },
            config,
            data: {
              success: true,
              data: {
                accessToken: newJwt,
                expiresInSeconds: 900,
                csrfToken: serverCsrfCookie,
                user: {
                  id: 'u-1',
                  email: 'operator@rollamo.com',
                  status: 'ACTIVE',
                  employeeProfileId: null,
                  roles: [],
                  permissions: [],
                },
              },
            },
          };
        }

        const auth = config.headers?.get('Authorization');
        if (!auth || auth === `Bearer ${tabExpiredToken}`) {
          throw makeAuth401(config);
        }

        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, data: { tabName, authUsed: auth } },
        };
      };

      client.defaults.adapter = adapter;
      attachInterceptors(client, { coordinator, tokenStore: store });
      disposables.push(() => {
        detachInterceptors(client);
        coordinator.dispose();
      });

      return { store, coordinator, client, eventsObserved, invalidatedSpy };
    }

    return {
      bus,
      createTabClient,
      setServerFailNextRefresh: () => {
        familyRevoked = true;
      },
      setServerCookies: (rt: string, csrf: string) => {
        serverActiveRt = rt;
        serverCsrfCookie = csrf;
      },
      isFamilyRevoked: () => familyRevoked,
    };
  }

  it('serializes two tabs attempting simultaneous refresh without token reuse and keeps broadcast messages secret-free', async () => {
    const cluster = createSimulatedMultiTabCluster();
    const tab1 = cluster.createTabClient('tab1');
    const tab2 = cluster.createTabClient('tab2');

    // Trigger simultaneous 401 refreshes across Tab 1 and Tab 2
    const [res1, res2] = await Promise.all([
      tab1.client.get('/orders'),
      tab2.client.get('/production'),
    ]);

    expect(res1.data.data.tabName).toBe('tab1');
    expect(res2.data.data.tabName).toBe('tab2');
    expect(cluster.isFamilyRevoked()).toBe(false);

    // Waiting tab 2 observed Tab 1's REFRESH_COMPLETED coordination event
    expect(tab2.eventsObserved.some((e) => e.type === 'REFRESH_COMPLETED')).toBe(true);

    // Verify ZERO tokens, cookies, passwords, or secrets ever crossed BroadcastChannel
    expect(cluster.bus!.postedMessages.length).toBeGreaterThanOrEqual(2);
    for (const msg of cluster.bus!.postedMessages) {
      const record = msg as Record<string, unknown>;
      expect(Object.keys(record).sort()).toEqual(['generation', 'senderId', 'timestamp', 'type']);
      const serialized = JSON.stringify(record);
      expect(serialized).not.toContain('jwt-');
      expect(serialized).not.toContain('rt-gen-');
      expect(serialized).not.toContain('csrf-gen-');
    }
  });

  it('reuses a refreshed local token inside the lock without issuing a duplicate refresh request', async () => {
    const store = createTokenStorage({ readCookie: () => 'csrf-1' });
    const lockManager = new MockWebLockManager();
    const bus = new MockBroadcastChannelBus();
    let refreshExecutions = 0;

    const coordinator = createCrossTabAuthCoordinator({
      tokenStore: store,
      getLocks: () => lockManager,
      createBroadcastChannel: () => bus.createChannel(),
      getFrontendOrigin: () => 'https://erp.rollamo.com',
      getApiBaseUrl: () => 'https://erp.rollamo.com/api/v1',
    });
    disposables.push(() => coordinator.dispose());

    store.setSessionTokens({ accessToken: 'jwt-old', csrfToken: 'csrf-1' });

    // Hold lock externally while caller starts waiting, mutate local store as if concurrent refresh finished, then release lock
    let waitingCall: Promise<string> | undefined;
    await lockManager.request('rollamo_erp_auth_refresh', { mode: 'exclusive' }, async () => {
      waitingCall = coordinator.runCoordinatedRefresh(async () => {
        refreshExecutions += 1;
        return { accessToken: 'jwt-should-not-run', csrfToken: 'csrf-new' };
      });
      await new Promise((r) => setTimeout(r, 15));
      store.setSessionTokens({ accessToken: 'jwt-already-fresh', csrfToken: 'csrf-2' });
    });

    const token = await waitingCall!;
    expect(token).toBe('jwt-already-fresh');
    expect(refreshExecutions).toBe(0);
  });

  it('recovers when a refresh lock owner aborts/closes before completion so waiting tabs do not deadlock', async () => {
    const lockManager = new MockWebLockManager();
    const store2 = createTokenStorage({ readCookie: () => 'csrf-clean' });
    const tab2 = createCrossTabAuthCoordinator({
      tokenStore: store2,
      getLocks: () => lockManager,
      getFrontendOrigin: () => 'https://erp.rollamo.com',
      getApiBaseUrl: () => 'https://erp.rollamo.com/api/v1',
    });
    disposables.push(() => tab2.dispose());

    // Simulate Tab 1 holding lock and crashing/closing abruptly
    const deadOwnerPromise = lockManager
      .request('rollamo_erp_auth_refresh', { mode: 'exclusive' }, async () => {
        await new Promise((r) => setTimeout(r, 15));
        throw new Error('Tab closed unexpectedly');
      })
      .catch(() => 'closed');

    // Tab 2 starts concurrently while lock is held and acquires cleanly once owner closes
    store2.setSessionTokens({ accessToken: 'jwt-old', csrfToken: 'csrf-clean' });
    const recovered = await tab2.runCoordinatedRefresh(async () => ({
      accessToken: 'jwt-tab2-recovered',
      csrfToken: 'csrf-tab2',
    }));

    expect(await deadOwnerPromise).toBe('closed');
    expect(recovered).toBe('jwt-tab2-recovered');
  });

  it('fails closed on lock acquisition timeout without calling refresh', async () => {
    const lockManager = new MockWebLockManager();
    const store = createTokenStorage({ readCookie: () => 'csrf-1' });
    const invalidatedSpy = vi.fn();
    let refreshExecutions = 0;

    const coordinator = createCrossTabAuthCoordinator({
      tokenStore: store,
      onSessionInvalidated: invalidatedSpy,
      getLocks: () => lockManager,
      getFrontendOrigin: () => 'https://erp.rollamo.com',
      getApiBaseUrl: () => 'https://erp.rollamo.com/api/v1',
      lockTimeoutMs: 30,
    });
    disposables.push(() => coordinator.dispose());
    store.setSessionTokens({ accessToken: 'jwt-old', csrfToken: 'csrf-1' });

    // Externally starve the lock past lockTimeoutMs
    const blocker = lockManager.request('rollamo_erp_auth_refresh', { mode: 'exclusive' }, async () => {
      await new Promise((r) => setTimeout(r, 90));
    });

    await expect(
      coordinator.runCoordinatedRefresh(async () => {
        refreshExecutions += 1;
        return { accessToken: 'never' };
      }),
    ).rejects.toMatchObject({ code: 'CROSS_TAB_LOCK_TIMEOUT' });

    await blocker;
    expect(refreshExecutions).toBe(0);
    expect(store.getAccessToken()).toBeNull();
    expect(invalidatedSpy).toHaveBeenCalledTimes(1);
  });

  it('fails closed when Web Locks API is unavailable without issuing uncoordinated refresh requests', async () => {
    const cluster = createSimulatedMultiTabCluster({ withLocks: false });
    const tab1 = cluster.createTabClient('no-locks');

    await expect(tab1.client.get('/orders')).rejects.toMatchObject({
      code: 'CROSS_TAB_LOCK_UNAVAILABLE',
    });

    expect(tab1.store.getAccessToken()).toBeNull();
    expect(tab1.invalidatedSpy).toHaveBeenCalledTimes(1);
  });

  it('coordinates cleanly with Web Locks and cookie CSRF sync even when BroadcastChannel is unavailable', async () => {
    const cluster = createSimulatedMultiTabCluster({ withBroadcastChannel: false });
    const tab1 = cluster.createTabClient('tab1-no-bc');
    const tab2 = cluster.createTabClient('tab2-no-bc');

    const [res1, res2] = await Promise.all([
      tab1.client.get('/orders'),
      tab2.client.get('/inventory'),
    ]);

    expect(res1.data.data.tabName).toBe('tab1-no-bc');
    expect(res2.data.data.tabName).toBe('tab2-no-bc');
    expect(cluster.isFamilyRevoked()).toBe(false);
  });

  it('propagates logout and refresh failure across tabs and blocks waiting tabs from calling refresh', async () => {
    const cluster = createSimulatedMultiTabCluster();
    const tab1 = cluster.createTabClient('tab1');
    const tab2 = cluster.createTabClient('tab2');

    // 1. Logout in Tab 1 invalidates Tab 2 immediately via BroadcastChannel
    tab1.store.clearAll();
    tab1.coordinator.notifyLogout();
    expect(tab2.store.getAccessToken()).toBeNull();
    expect(tab2.invalidatedSpy).toHaveBeenCalledTimes(1);

    // 2. Refresh failure in Tab 1 propagates to waiting Tab 2 (Tab 2 aborts without hitting refresh)
    const clusterFail = createSimulatedMultiTabCluster();
    const t1 = clusterFail.createTabClient('t1');
    const t2 = clusterFail.createTabClient('t2');
    clusterFail.setServerFailNextRefresh();

    const settled = await Promise.allSettled([t1.client.get('/me'), t2.client.get('/orders')]);
    expect(settled.every((s) => s.status === 'rejected')).toBe(true);
    expect(t1.invalidatedSpy).toHaveBeenCalled();
    expect(t2.invalidatedSpy).toHaveBeenCalled();
    expect(t2.eventsObserved.some((e) => e.type === 'AUTH_INVALIDATED')).toBe(true);
  });

  it('validates same-origin and same-host-dev-port CSRF topologies while failing closed on cross-subdomain and cross-origin topologies', async () => {
    expect(
      evaluateCsrfDeploymentTopology({
        frontendOrigin: 'https://erp.rollamo.com',
        apiBaseUrl: 'https://erp.rollamo.com/api/v1',
      }),
    ).toMatchObject({
      topology: 'same-origin',
      supported: true,
      reloadBootstrapSupported: true,
    });

    expect(
      evaluateCsrfDeploymentTopology({
        frontendOrigin: 'http://localhost:5173',
        apiBaseUrl: 'http://localhost:5000/api/v1',
      }),
    ).toMatchObject({
      topology: 'same-host-dev-port',
      supported: true,
      reloadBootstrapSupported: true,
    });

    // Cross-subdomain without shared backend COOKIE_DOMAIN -> reload bootstrap unsupported & fails safely closed
    const subDomainStore = createTokenStorage({ readCookie: () => null });
    const subDomainCoord = createCrossTabAuthCoordinator({
      tokenStore: subDomainStore,
      getLocks: () => new MockWebLockManager(),
      getFrontendOrigin: () => 'https://app.rollamo.com',
      getApiBaseUrl: () => 'https://api.rollamo.com/api/v1',
    });
    disposables.push(() => subDomainCoord.dispose());
    expect(subDomainCoord.evaluateTopology()).toMatchObject({
      topology: 'cross-subdomain',
      supported: false,
      reloadBootstrapSupported: false,
    });
    await expect(
      subDomainCoord.runCoordinatedRefresh(async () => ({ accessToken: 'never' })),
    ).rejects.toMatchObject({ code: 'CSRF_TOPOLOGY_UNSUPPORTED' });

    // Unrelated cross-origin fails safely closed
    const crossOriginStore = createTokenStorage({ readCookie: () => null });
    const crossOriginCoord = createCrossTabAuthCoordinator({
      tokenStore: crossOriginStore,
      getLocks: () => new MockWebLockManager(),
      getFrontendOrigin: () => 'https://app.example.com',
      getApiBaseUrl: () => 'https://api.other.com/api/v1',
    });
    disposables.push(() => crossOriginCoord.dispose());
    expect(crossOriginCoord.evaluateTopology()).toMatchObject({
      topology: 'cross-origin',
      supported: false,
      reloadBootstrapSupported: false,
    });
    await expect(
      crossOriginCoord.runCoordinatedRefresh(async () => ({ accessToken: 'never' })),
    ).rejects.toMatchObject({ code: 'CSRF_TOPOLOGY_UNSUPPORTED' });
  });
});
