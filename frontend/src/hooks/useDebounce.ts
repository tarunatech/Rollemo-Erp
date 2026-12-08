import { useEffect, useState } from 'react';

/**
 * Debounces rapidly changing values (e.g., search inputs) to minimize
 * redundant API calls on low-bandwidth (~4 Mbps) connections.
 */
export function useDebounce<T>(value: T, delayMs = 350): T {
  const [debounced, setDebounced] = useState<T>(value);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebounced(value);
    }, delayMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [value, delayMs]);

  return debounced;
}
