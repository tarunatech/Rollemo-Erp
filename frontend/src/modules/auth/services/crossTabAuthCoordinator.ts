import { appConfig } from '@/app/config/app.config';
import {
  evaluateCsrfDeploymentTopology,
  type CsrfTopologyEvaluation,
} from '@/modules/auth/utils/csrfTopology';
import { NormalizedApiError } from '@/services/api/errors';
import { tokenStorage as defaultTokenStorage, type TokenStorage } from '@/services/storage/tokenStorage';

export const AUTH_REFRESH_LOCK_NAME = 'rollamo_erp_auth_refresh';
export const AUTH_SYNC_CHANNEL_NAME = 'rollamo_erp_auth_sync';
const DEFAULT_LOCK_TIMEOUT_MS = 10_000;

export type CrossTabEventType = 'REFRESH_COMPLETED' | 'AUTH_INVALIDATED' | 'LOGOUT';

export interface CrossTabAuthMessage {
  type: CrossTabEventType;
  senderId: string;
  generation: number;
  timestamp: number;
}

export interface LockManagerLike {
  request<T>(
    name: string,
    options: { mode?: 'exclusive' | 'shared'; signal?: AbortSignal },
    callback: () => Promise<T>,
  ): Promise<T>;
}

export interface BroadcastChannelLike {
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  postMessage(message: unknown): void;
  close(): void;
}

export interface CrossTabCoordinatorDependencies {
  tokenStore?: TokenStorage;
  onSessionInvalidated?: () => void;
  getLocks?: () => LockManagerLike | undefined;
  createBroadcastChannel?: (name: string) => BroadcastChannelLike | undefined;
  getFrontendOrigin?: () => string | null;
  getApiBaseUrl?: () => string;
  lockTimeoutMs?: number;
  onCrossTabEvent?: (event: CrossTabAuthMessage) => void;
}

export interface RefreshExecutionResult {
  accessToken: string;
  csrfToken?: string | null;
}

function generateSenderId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function parseCrossTabMessage(raw: unknown): CrossTabAuthMessage | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const candidate = raw as Record<string, unknown>;
  const type = candidate.type;
  if (type !== 'REFRESH_COMPLETED' && type !== 'AUTH_INVALIDATED' && type !== 'LOGOUT') {
    return null;
  }
  if (
    typeof candidate.senderId !== 'string' ||
    typeof candidate.generation !== 'number' ||
    typeof candidate.timestamp !== 'number'
  ) {
    return null;
  }
  // Never pass along or retain any extra properties so only metadata is ever accepted.
  return {
    type,
    senderId: candidate.senderId,
    generation: candidate.generation,
    timestamp: candidate.timestamp,
  };
}

export interface CrossTabAuthCoordinator {
  runCoordinatedRefresh(
    executeRefresh: () => Promise<RefreshExecutionResult>,
  ): Promise<string>;
  evaluateTopology(): CsrfTopologyEvaluation;
  notifyLogout(): void;
  setSessionInvalidatedHandler(handler: (() => void) | null): void;
  dispose(): void;
}

export function createCrossTabAuthCoordinator(
  deps: CrossTabCoordinatorDependencies = {},
): CrossTabAuthCoordinator {
  const tokenStore = deps.tokenStore ?? defaultTokenStorage;
  let sessionInvalidatedHandler = deps.onSessionInvalidated ?? null;
  const senderId = generateSenderId();
  const lockTimeoutMs = deps.lockTimeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS;

  const getLocks =
    deps.getLocks ??
    (() =>
      typeof navigator !== 'undefined'
        ? (navigator.locks as LockManagerLike | undefined)
        : undefined);

  const createChannel =
    deps.createBroadcastChannel ??
    ((name: string) =>
      typeof BroadcastChannel !== 'undefined'
        ? (new BroadcastChannel(name) as BroadcastChannelLike)
        : undefined);

  const getFrontendOrigin =
    deps.getFrontendOrigin ??
    (() => (typeof window !== 'undefined' ? window.location.origin : null));

  const getApiBaseUrl = deps.getApiBaseUrl ?? (() => appConfig.apiBaseUrl);

  let activeInTabPromise: Promise<string> | null = null;
  let generation = 0;
  let crossTabRefreshCount = 0;
  let invalidationCount = 0;
  let channel: BroadcastChannelLike | undefined;
  let channelInitialized = false;

  function triggerInvalidation() {
    tokenStore.clearAll();
    sessionInvalidatedHandler?.();
  }

  function ensureChannel(): BroadcastChannelLike | undefined {
    if (channelInitialized) {
      return channel;
    }
    channelInitialized = true;
    try {
      channel = createChannel(AUTH_SYNC_CHANNEL_NAME);
      if (channel) {
        channel.onmessage = (event: MessageEvent<unknown>) => {
          const msg = parseCrossTabMessage(event.data);
          if (!msg || msg.senderId === senderId) {
            return;
          }

          if (msg.type === 'REFRESH_COMPLETED') {
            crossTabRefreshCount += 1;
            // Clear stale in-memory CSRF token so next CSRF-protected call reads rotated cookie.
            tokenStore.setCsrfToken(null);
            tokenStore.syncCsrfFromCookie();
          } else if (msg.type === 'AUTH_INVALIDATED' || msg.type === 'LOGOUT') {
            invalidationCount += 1;
            triggerInvalidation();
          }

          deps.onCrossTabEvent?.(msg);
        };
      }
    } catch {
      channel = undefined;
    }
    return channel;
  }

  function broadcastEvent(type: CrossTabEventType): void {
    const ch = ensureChannel();
    if (!ch) {
      return;
    }
    generation += 1;
    const message: CrossTabAuthMessage = {
      type,
      senderId,
      generation,
      timestamp: Date.now(),
    };
    try {
      ch.postMessage(message);
    } catch {
      // Broadcast errors must never leak or break auth state teardown.
    }
  }

  function evaluateTopology(): CsrfTopologyEvaluation {
    return evaluateCsrfDeploymentTopology({
      frontendOrigin: getFrontendOrigin(),
      apiBaseUrl: getApiBaseUrl(),
    });
  }

  async function runCoordinatedRefresh(
    executeRefresh: () => Promise<RefreshExecutionResult>,
  ): Promise<string> {
    ensureChannel();

    if (activeInTabPromise) {
      return activeInTabPromise;
    }

    activeInTabPromise = (async () => {
      const topology = evaluateTopology();
      if (!topology.supported && !tokenStore.getCsrfToken()) {
        triggerInvalidation();
        throw new NormalizedApiError(401, 'CSRF_TOPOLOGY_UNSUPPORTED', topology.reason);
      }

      if (!tokenStore.resolveCsrfToken()) {
        triggerInvalidation();
        throw new NormalizedApiError(
          401,
          'CSRF_TOKEN_UNAVAILABLE',
          'Missing CSRF context for session refresh. Please sign in again.',
        );
      }

      const locks = getLocks();
      if (!locks || typeof locks.request !== 'function') {
        // Fail closed when Web Locks API is missing rather than risking uncoordinated token-family replay.
        triggerInvalidation();
        throw new NormalizedApiError(
          401,
          'CROSS_TAB_LOCK_UNAVAILABLE',
          'Browser session lock coordination is unavailable. Please sign in again.',
        );
      }

      const versionAtWaitStart = tokenStore.getTokenVersion();
      const tokenAtWaitStart = tokenStore.getAccessToken();
      const refreshCountAtWaitStart = crossTabRefreshCount;
      const invalidationCountAtWaitStart = invalidationCount;

      const controller = new AbortController();
      const timeoutHandle = setTimeout(() => controller.abort(), lockTimeoutMs);

      try {
        return await locks.request(
          AUTH_REFRESH_LOCK_NAME,
          { mode: 'exclusive', signal: controller.signal },
          async () => {
            clearTimeout(timeoutHandle);

            if (invalidationCount > invalidationCountAtWaitStart) {
              triggerInvalidation();
              throw new NormalizedApiError(
                401,
                'SESSION_INVALIDATED',
                'Session was invalidated in another tab.',
              );
            }

            const currentAccessToken = tokenStore.getAccessToken();
            if (
              tokenStore.getTokenVersion() > versionAtWaitStart &&
              currentAccessToken &&
              (tokenAtWaitStart === null || currentAccessToken !== tokenAtWaitStart)
            ) {
              return currentAccessToken;
            }

            // If another tab refreshed while we queued (or BroadcastChannel is unavailable),
            // synchronize CSRF token from the browser's updated non-HttpOnly cookie before refreshing.
            if (crossTabRefreshCount > refreshCountAtWaitStart || !channel) {
              tokenStore.syncCsrfFromCookie();
            }

            if (!tokenStore.resolveCsrfToken()) {
              triggerInvalidation();
              throw new NormalizedApiError(
                401,
                'CSRF_TOKEN_UNAVAILABLE',
                'Missing CSRF context for session refresh. Please sign in again.',
              );
            }

            try {
              const result = await executeRefresh();
              tokenStore.setSessionTokens({
                accessToken: result.accessToken,
                ...(result.csrfToken !== undefined ? { csrfToken: result.csrfToken } : {}),
              });
              broadcastEvent('REFRESH_COMPLETED');
              return result.accessToken;
            } catch (refreshErr) {
              triggerInvalidation();
              broadcastEvent('AUTH_INVALIDATED');
              throw refreshErr;
            }
          },
        );
      } catch (err) {
        clearTimeout(timeoutHandle);
        if (
          err &&
          typeof err === 'object' &&
          'name' in err &&
          (err as { name?: string }).name === 'AbortError'
        ) {
          triggerInvalidation();
          throw new NormalizedApiError(
            401,
            'CROSS_TAB_LOCK_TIMEOUT',
            'Timed out coordinating session refresh. Please sign in again.',
          );
        }
        throw err;
      }
    })().finally(() => {
      activeInTabPromise = null;
    });

    return activeInTabPromise;
  }

  // Subscribe eagerly so tabs that logged in without refreshing yet still receive LOGOUT / AUTH_INVALIDATED broadcasts.
  ensureChannel();

  return {
    runCoordinatedRefresh,
    evaluateTopology,
    notifyLogout() {
      broadcastEvent('LOGOUT');
    },
    setSessionInvalidatedHandler(handler) {
      sessionInvalidatedHandler = handler;
    },
    dispose() {
      if (channel) {
        try {
          channel.onmessage = null;
          channel.close();
        } catch {
          // Ignore channel close errors during teardown
        }
      }
      channel = undefined;
      channelInitialized = false;
    },
  };
}

export const crossTabAuthCoordinator = createCrossTabAuthCoordinator();
