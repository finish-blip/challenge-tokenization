// Server-side gateway fallback shared by metadata and images.
const GATEWAYS = ["https://gateway.pinata.cloud/ipfs/", "https://ipfs.io/ipfs/", "https://dweb.link/ipfs/"];

const cooldowns = new Map<string, number>();

export async function readFromIpfsGateways<T>(path: string, read: (response: Response) => Promise<T>): Promise<T> {
  const failures: string[] = [];
  for (const gateway of GATEWAYS) {
    if ((cooldowns.get(gateway) ?? 0) > Date.now()) {
      failures.push(`${new URL(gateway).hostname}: rate-limit cooldown`);
      continue;
    }
    try {
      const response = await fetch(`${gateway}${path}`, { signal: AbortSignal.timeout(10_000) });
      if (!response.ok) {
        if (response.status === 429) {
          const retryAfter = response.headers.get("retry-after");
          const seconds = retryAfter ? Number(retryAfter) : NaN;
          const delay = Number.isFinite(seconds)
            ? seconds * 1000
            : retryAfter
              ? Date.parse(retryAfter) - Date.now()
              : 60_000;
          cooldowns.set(gateway, Date.now() + Math.max(60_000, Number.isFinite(delay) ? delay : 60_000));
        }
        await response.body?.cancel();
        throw new Error(`HTTP ${response.status}`);
      }
      return await read(response);
    } catch (error) {
      failures.push(`${new URL(gateway).hostname}: ${error instanceof Error ? error.message : "request failed"}`);
    }
  }
  throw new Error(`Unable to read IPFS content. ${failures.join("; ")}`);
}
