// Each runtime shares a bounded cache and queue across metadata consumers.
export function createMetadataLoader<T>(ttl: number) {
  const cache = new Map<string, { value: T; expires: number }>();
  const pending = new Map<string, Promise<T>>();
  const failures = new Map<string, { error: unknown; expires: number }>();
  const queue: Array<() => void> = [];
  let active = 0;

  return (key: string, load: () => Promise<T>): Promise<T> => {
    const cached = cache.get(key);
    if (cached && cached.expires > Date.now()) return Promise.resolve(cached.value);
    cache.delete(key);
    const existing = pending.get(key);
    if (existing) return existing;
    const failure = failures.get(key);
    if (failure && failure.expires > Date.now()) return Promise.reject(failure.error);
    failures.delete(key);

    const result = (async () => {
      await new Promise<void>(resolve => {
        const start = () => {
          active++;
          resolve();
        };
        if (active < 2) start();
        else queue.push(start);
      });
      try {
        const value = await load();
        if (cache.size >= 500) cache.delete(cache.keys().next().value!);
        cache.set(key, { value, expires: Date.now() + ttl });
        failures.delete(key);
        return value;
      } catch (error) {
        if (failures.size >= 500) failures.delete(failures.keys().next().value!);
        failures.set(key, { error, expires: Date.now() + 30_000 });
        throw error;
      } finally {
        active--;
        queue.shift()?.();
        pending.delete(key);
      }
    })();
    pending.set(key, result);
    return result;
  };
}
