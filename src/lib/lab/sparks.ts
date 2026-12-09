// "Sparks live": Super's serving numbers from the cluster's Prometheus (quantlay-ops; 30 days of vLLM's own metrics and
// node-exporter). The browser never names a query: it asks for the fixed list below, the server runs each expression
// against Prometheus's read API and returns the numbers, and one fetch serves every visitor for 15 seconds. Pure, with the
// fetch injected.
//
// Every expression selects the spark3 Super alone (`arm="super"`, the pod the Lab's Super arm calls); `vllm-super-b` is
// scaled to 0. Windows are 24 hours for the headline figures and one hour for each sparkline's points.

export type SparkTile = {
  id: string;
  label: string;
  unit: "" | "s" | "%" | "tok/s" | "GB";
  note: string;
  /** The headline figure: an instant query. */
  now: string;
  /** The sparkline: the same quantity per step over the last 24 hours (a range query). */
  series?: string;
  /** Multiply the value by this for display (bytes to GB, a ratio to percent). */
  scale?: number;
};

const SUPER = 'arm="super"';
const hist = (metric: string, q: number, window: string) =>
  `histogram_quantile(${q}, sum by (le) (rate(${metric}_bucket{${SUPER}}[${window}])))`;
const ratio = (num: string, den: string, window: string) =>
  `sum(increase(${num}{${SUPER}}[${window}])) / sum(increase(${den}{${SUPER}}[${window}]))`;

export const SPARK_TILES: readonly SparkTile[] = [
  { id: "running", label: "Requests running", unit: "", note: "right now", now: `sum(vllm:num_requests_running{${SUPER}})`, series: `sum(vllm:num_requests_running{${SUPER}})` },
  { id: "waiting", label: "Requests waiting", unit: "", note: "right now", now: `sum(vllm:num_requests_waiting{${SUPER}})` },
  { id: "requests", label: "Requests served", unit: "", note: "last 24 hours", now: `sum(increase(vllm:request_success_total{${SUPER}}[24h]))`, series: `sum(increase(vllm:request_success_total{${SUPER}}[1h]))` },
  { id: "ttft_p50", label: "First token, median", unit: "s", note: "last 24 hours", now: hist("vllm:time_to_first_token_seconds", 0.5, "24h"), series: hist("vllm:time_to_first_token_seconds", 0.5, "1h") },
  { id: "ttft_p95", label: "First token, p95", unit: "s", note: "last 24 hours", now: hist("vllm:time_to_first_token_seconds", 0.95, "24h"), series: hist("vllm:time_to_first_token_seconds", 0.95, "1h") },
  { id: "e2e_p50", label: "Whole request, median", unit: "s", note: "last 24 hours", now: hist("vllm:e2e_request_latency_seconds", 0.5, "24h") },
  { id: "e2e_p95", label: "Whole request, p95", unit: "s", note: "last 24 hours", now: hist("vllm:e2e_request_latency_seconds", 0.95, "24h") },
  { id: "tokens", label: "Tokens generated", unit: "tok/s", note: "5-minute rate", now: `sum(rate(vllm:generation_tokens_total{${SUPER}}[5m]))`, series: `sum(rate(vllm:generation_tokens_total{${SUPER}}[5m]))` },
  { id: "kv_cache", label: "KV cache in use", unit: "%", note: "right now", now: `max(vllm:kv_cache_usage_perc{${SUPER}})`, series: `max(vllm:kv_cache_usage_perc{${SUPER}})`, scale: 100 },
  { id: "prefix_hit", label: "Prefix-cache hits", unit: "%", note: "last 24 hours", now: ratio("vllm:prefix_cache_hits_total", "vllm:prefix_cache_queries_total", "24h"), series: ratio("vllm:prefix_cache_hits_total", "vllm:prefix_cache_queries_total", "1h"), scale: 100 },
  { id: "mtp", label: "Draft tokens accepted", unit: "%", note: "speculative decoding, 24 hours", now: ratio("vllm:spec_decode_num_accepted_tokens_total", "vllm:spec_decode_num_draft_tokens_total", "24h"), scale: 100 },
  { id: "memory", label: "spark3 memory free", unit: "GB", note: "unified memory, right now", now: 'node_memory_MemAvailable_bytes{node="spark3"}', series: 'node_memory_MemAvailable_bytes{node="spark3"}', scale: 1 / 1e9 },
];

export type SparkValue = { id: string; label: string; unit: SparkTile["unit"]; note: string; value: number | null; series: number[] | null };
export type SparksReport = { at: string; window: "24h"; tiles: SparkValue[] };

type Fetch = typeof fetch;
type Matrix = { status: string; data?: { result?: { values?: [number, string][]; value?: [number, string] }[] } };

const first = (body: Matrix): string | null => {
  const r = body.data?.result?.[0];
  return r?.value?.[1] ?? null;
};
const finite = (s: string | null, scale: number): number | null => {
  const v = s === null ? NaN : Number(s) * scale;
  return Number.isFinite(v) ? v : null;
};

async function get(fetcher: Fetch, base: string, path: string, params: Record<string, string>): Promise<Matrix> {
  const res = await fetcher(`${base}${path}?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(8_000), headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`prometheus ${res.status}`);
  return (await res.json()) as Matrix;
}

/** Run the fixed list against Prometheus at `base` (its API root, e.g. http://prometheus.quantlay-ops...:9090/prom). */
export async function fetchSparks(fetcher: Fetch, base: string, nowMs: number): Promise<SparksReport> {
  const end = Math.floor(nowMs / 1000);
  const start = end - 24 * 3600;
  const root = base.replace(/\/+$/, "");
  const tiles = await Promise.all(SPARK_TILES.map(async (tile): Promise<SparkValue> => {
    const scale = tile.scale ?? 1;
    const [now, range] = await Promise.all([
      get(fetcher, root, "/api/v1/query", { query: tile.now, time: String(end) }).catch(() => null),
      tile.series ? get(fetcher, root, "/api/v1/query_range", { query: tile.series, start: String(start), end: String(end), step: "1800" }).catch(() => null) : null,
    ]);
    const points = range?.data?.result?.[0]?.values?.map(([, v]) => finite(v, scale)).filter((v): v is number => v !== null) ?? null;
    return { id: tile.id, label: tile.label, unit: tile.unit, note: tile.note, value: now ? finite(first(now), scale) : null, series: points && points.length > 1 ? points : null };
  }));
  return { at: new Date(nowMs).toISOString(), window: "24h", tiles };
}
