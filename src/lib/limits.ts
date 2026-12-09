// Requests per visitor in a sliding window, in this process. Behind Cloudflare the visitor is cf-connecting-ip.
export function limiter(count: number, windowMs: number) {
  const seen = new Map<string, number[]>();
  return (visitor: string, now = Date.now()): boolean => {
    const recent = (seen.get(visitor) ?? []).filter((t) => now - t < windowMs);
    if (seen.size > 5_000) seen.clear();
    if (recent.length >= count) return seen.set(visitor, recent), false;
    seen.set(visitor, [...recent, now]);
    return true;
  };
}

export const visitorOf = (request: Request, clientAddress: string) => request.headers.get("cf-connecting-ip") ?? clientAddress;
