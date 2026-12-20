const EVENT_GET_TTL_MS = 2_000; // 2-second micro-cache for GET burst absorption

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const eventCache = new Map<string, CacheEntry<unknown>>();
const inflightFetches = new Map<string, Promise<unknown>>();
const eventLocks = new Map<string, Promise<void>>();

/**
 * Coalesces concurrent GET requests and caches public event metadata for 2s
 * to absorb sudden bursts (e.g. hundreds of QR scans at once).
 */
export async function getPublicEventWithCoalescing<T>(
  rawKey: string,
  fetcher: () => Promise<T>
): Promise<T> {
  const key = rawKey.trim().toUpperCase();
  const now = Date.now();
  const hit = eventCache.get(key);
  if (hit && hit.expiresAt > now) {
    return hit.data as T;
  }

  const inflight = inflightFetches.get(key);
  if (inflight) {
    return inflight as Promise<T>;
  }

  const promise = fetcher()
    .then((data) => {
      if (data !== null && data !== undefined) {
        eventCache.set(key, { data, expiresAt: Date.now() + EVENT_GET_TTL_MS });
      }
      return data;
    })
    .finally(() => {
      inflightFetches.delete(key);
    });

  inflightFetches.set(key, promise);
  return promise;
}

/** Invalidates cached public event entries by eventId / id after mutations. */
export function invalidatePublicEventCache(...keys: Array<string | null | undefined>): void {
  for (const k of keys) {
    if (!k) continue;
    eventCache.delete(k.trim().toUpperCase());
    eventCache.delete(k.trim());
  }
}

/**
 * Serializes capacity-critical registration operations per eventId within this
 * Node process so concurrent submissions cannot overshoot maxParticipants.
 */
export async function withEventCapacityLock<T>(
  eventId: string,
  fn: () => Promise<T>
): Promise<T> {
  const prev = eventLocks.get(eventId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });

  const chained = prev.then(() => current);
  eventLocks.set(eventId, chained);

  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (eventLocks.get(eventId) === chained) {
      eventLocks.delete(eventId);
    }
  }
}
