import type {
  BroadcastChannelLike,
  LockManagerLike,
} from '@/modules/auth/services/crossTabAuthCoordinator';

export class MockWebLockManager implements LockManagerLike {
  private held = false;
  private waitQueue: Array<() => void> = [];

  async request<T>(
    _name: string,
    options: { mode?: 'exclusive' | 'shared'; signal?: AbortSignal },
    callback: () => Promise<T>,
  ): Promise<T> {
    if (options.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    if (this.held) {
      await new Promise<void>((resolve, reject) => {
        const onAbort = () => {
          const idx = this.waitQueue.indexOf(wake);
          if (idx >= 0) this.waitQueue.splice(idx, 1);
          reject(new DOMException('Lock request aborted', 'AbortError'));
        };
        const wake = () => {
          options.signal?.removeEventListener('abort', onAbort);
          resolve();
        };
        options.signal?.addEventListener('abort', onAbort, { once: true });
        this.waitQueue.push(wake);
      });
    }

    this.held = true;
    try {
      return await callback();
    } finally {
      this.held = false;
      const next = this.waitQueue.shift();
      next?.();
    }
  }
}

export class MockBroadcastChannelBus {
  public readonly postedMessages: unknown[] = [];
  private readonly channels = new Set<MockBroadcastChannel>();

  createChannel = (): BroadcastChannelLike => {
    const ch = new MockBroadcastChannel(this);
    this.channels.add(ch);
    return ch;
  };

  publish(sender: MockBroadcastChannel, data: unknown): void {
    this.postedMessages.push(data);
    for (const target of this.channels) {
      if (target !== sender && !target.closed && target.onmessage) {
        target.onmessage({ data } as MessageEvent<unknown>);
      }
    }
  }

  remove(channel: MockBroadcastChannel): void {
    this.channels.delete(channel);
  }
}

class MockBroadcastChannel implements BroadcastChannelLike {
  public onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  public closed = false;
  private readonly bus: MockBroadcastChannelBus;

  constructor(bus: MockBroadcastChannelBus) {
    this.bus = bus;
  }

  postMessage(message: unknown): void {
    if (!this.closed) {
      this.bus.publish(this, message);
    }
  }

  close(): void {
    this.closed = true;
    this.onmessage = null;
    this.bus.remove(this);
  }
}

export function installMockBrowserGlobals(): {
  lockManager: MockWebLockManager;
  bus: MockBroadcastChannelBus;
  restore: () => void;
} {
  const lockManager = new MockWebLockManager();
  const bus = new MockBroadcastChannelBus();

  const originalLocksDescriptor = Object.getOwnPropertyDescriptor(navigator, 'locks');
  const originalBroadcastChannel = globalThis.BroadcastChannel;

  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: lockManager,
  });

  (globalThis as unknown as { BroadcastChannel: unknown }).BroadcastChannel = function () {
    return bus.createChannel();
  };

  return {
    lockManager,
    bus,
    restore: () => {
      if (originalLocksDescriptor) {
        Object.defineProperty(navigator, 'locks', originalLocksDescriptor);
      } else {
        delete (navigator as unknown as { locks?: unknown }).locks;
      }
      (globalThis as unknown as { BroadcastChannel?: unknown }).BroadcastChannel =
        originalBroadcastChannel;
    },
  };
}
