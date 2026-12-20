import { prisma } from '@/lib/prisma';
import { DEFAULT_CONFIG, type RollNumberConfig } from '@/lib/rollNumber';

const CONFIG_TTL_MS = 60_000; // 60 seconds

let cachedConfig: RollNumberConfig | null = null;
let cachedAt = 0;
let inflightPromise: Promise<RollNumberConfig> | null = null;

/**
 * Returns the rollNumberConfig from Settings with an in-memory 60s TTL cache
 * and request coalescing so traffic spikes don't hammer the Settings collection.
 */
export async function getCachedRollNumberConfig(): Promise<RollNumberConfig> {
  const now = Date.now();
  if (cachedConfig && now - cachedAt < CONFIG_TTL_MS) {
    return cachedConfig;
  }

  if (inflightPromise) {
    return inflightPromise;
  }

  inflightPromise = (async () => {
    try {
      const setting = await prisma.settings.findUnique({
        where: { key: 'rollNumberConfig' },
      });
      const resolved = setting
        ? { ...DEFAULT_CONFIG, ...JSON.parse(setting.value) }
        : DEFAULT_CONFIG;
      cachedConfig = resolved;
      cachedAt = Date.now();
      return resolved;
    } catch {
      return cachedConfig || DEFAULT_CONFIG;
    } finally {
      inflightPromise = null;
    }
  })();

  return inflightPromise;
}

/** Clears the cached rollNumberConfig immediately after an admin update. */
export function invalidateRollNumberConfigCache(): void {
  cachedConfig = null;
  cachedAt = 0;
}
