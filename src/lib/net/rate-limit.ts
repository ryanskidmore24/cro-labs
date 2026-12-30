/** A simple in-memory limit per key. Each server instance counts on its own. */
export function rateLimiter(max: number, windowMs: number): (key: string) => boolean {
  const counts = new Map<string, { count: number; resetAt: number }>();
  let nextSweep = 0;

  return (key) => {
    const now = Date.now();
    if (now > nextSweep) {
      for (const [k, v] of counts) if (now > v.resetAt) counts.delete(k);
      nextSweep = now + 60_000;
    }
    const entry = counts.get(key);
    if (!entry || now > entry.resetAt) {
      counts.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    return ++entry.count <= max;
  };
}
