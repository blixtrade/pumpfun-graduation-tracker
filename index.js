import { call, addr, API, KEY_URL, MemecoinApiError } from './lib/client.js';
import { usd, pct, num, short, ago, yes, table } from './lib/format.js';
export { API, KEY_URL, MemecoinApiError };
export const USAGE = [
  'Usage: pumpfun-graduation-tracker [graduating|graduated] [--limit 20] [--min-progress 0-100] [--min-mcap <usd>] [--watch] [--interval 15] [--json]',
  '  --min-progress <0-100>  Only show graduating coins at or above this bonding-curve progress percentage',
  '  --min-mcap <usd>        Only show coins at or above this market cap in USD',
  '  --watch                 Keep polling until interrupted and show newly seen coins',
  '  --interval <seconds>    Seconds between polls in --watch mode (default 15, min 5)',
].join('\n');

export const DEFAULT_INTERVAL = 15;
export const MIN_INTERVAL = 5;
/** Default high-progress threshold, matching the API's 80%+ graduating feed. */
export const HIGH_PROGRESS_THRESHOLD = 80;

/** Coins 80%+ through the pump.fun curve. */
export const graduating = ({ limit = 20, ...o } = {}) => call('/v1/memecoin/graduating', { ...o, query: { limit } });
/** Coins that just left the curve and trade in a real pool. */
export const graduated = ({ limit = 20, ...o } = {}) => call('/v1/memecoin/graduated', { ...o, query: { limit } });

const formatText = (value) => (typeof value === 'string' && value.trim() !== '' ? value : '-');
const formatNumber = (value, f) => (Number.isFinite(value) ? f(value) : '-');
const formatProgress = (value) => (Number.isFinite(value) && value >= 0 && value <= 100 ? `${value}%` : '-');
const formatAgo = (value) => (typeof value === 'string' && Number.isFinite(Date.parse(value)) ? ago(value) : '-');

export function view(d) {
  if (Array.isArray(d?.graduated)) {
    return table(d.graduated, [
      ['TICKER', (t) => formatText(t?.symbol)],
      ['MCAP', (t) => formatNumber(t?.market_cap_usd, usd)],
      ['LIQUIDITY', (t) => formatNumber(t?.liquidity_usd, usd)],
      ['DEX', (t) => formatText(t?.dex)],
      ['MIGRATED', (t) => formatAgo(t?.migrated_at)],
      ['MINT', (t) => formatText(t?.mint)],
    ]);
  }
  return table(Array.isArray(d?.graduating) ? d.graduating : [], [
    ['TICKER', (t) => formatText(t?.symbol)],
    ['MCAP', (t) => formatNumber(t?.market_cap_usd, usd)],
    ['CURVE', (t) => formatProgress(t?.progress_pct)],
    ['SOL LEFT', (t) => formatNumber(t?.sol_to_graduate, num)],
    ['AGE', (t) => formatAgo(t?.created_at)],
    ['MINT', (t) => formatText(t?.mint)],
  ]);
}

export function parseInterval(raw) {
  if (raw === undefined) return DEFAULT_INTERVAL;
  const parsed = typeof raw === 'number'
    ? raw
    : (typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : NaN);
  if (!Number.isInteger(parsed) || parsed < MIN_INTERVAL) {
    throw new Error(`Invalid --interval value: ${raw}. ${USAGE}`);
  }
  return parsed;
}

function parseOptions(args) {
  let limit = 20;
  if (args.limit !== undefined) {
    const raw = args.limit;
    const parsed = typeof raw === 'number' ? raw : (typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : NaN);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 50) {
      throw new Error(`Invalid --limit value: ${raw}. ${USAGE}`);
    }
    limit = parsed;
  }
  let minProgress;
  if (args['min-progress'] !== undefined) {
    const raw = args['min-progress'];
    const parsed = typeof raw === 'number'
      ? raw
      : (typeof raw === 'string' && /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw.trim()) ? Number(raw) : NaN);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      throw new Error(`Invalid --min-progress value: ${raw}. ${USAGE}`);
    }
    minProgress = parsed;
  }
  let minMcap;
  if (args['min-mcap'] !== undefined) {
    const raw = args['min-mcap'];
    const parsed = typeof raw === 'number'
      ? raw
      : (typeof raw === 'string' && /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw.trim()) ? Number(raw) : NaN);
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new Error(`Invalid --min-mcap value: ${raw}. ${USAGE}`);
    }
    minMcap = parsed;
  }
  const interval = parseInterval(args.interval);
  const rawMode = args._?.[0];
  const target = rawMode === undefined ? 'graduating' : rawMode;
  if (target !== 'graduating' && target !== 'graduated') {
    throw new Error(`Unknown mode "${rawMode}". ${USAGE}`);
  }
  const watch = Boolean(args.watch) && !args.once;
  return { limit, minProgress, minMcap, interval, target, watch };
}

async function fetchOnce({ limit, minProgress, minMcap, target }, signal) {
  const request = signal ? { signal } : {};
  const data = target === 'graduated'
    ? await graduated({ limit, ...request })
    : await graduating({ limit, ...request });
  let filtered = data;
  if (minProgress !== undefined && Array.isArray(filtered?.graduating)) {
    filtered = { ...filtered, graduating: filtered.graduating.filter((t) => (t.progress_pct ?? 0) >= minProgress) };
  }
  if (minMcap !== undefined) {
    if (target === 'graduated' && Array.isArray(filtered?.graduated)) {
      filtered = { ...filtered, graduated: filtered.graduated.filter((t) => (t.market_cap_usd ?? 0) >= minMcap) };
    } else if (target !== 'graduated' && Array.isArray(filtered?.graduating)) {
      filtered = { ...filtered, graduating: filtered.graduating.filter((t) => (t.market_cap_usd ?? 0) >= minMcap) };
    }
  }
  return { data: filtered, text: view(filtered) };
}

export const DEFAULT_MAX_SEEN = 5000;

function collectNewEvents(target, data, seen, maxSeen = DEFAULT_MAX_SEEN) {
  const isGraduated = target === 'graduated';
  const limit = Number.isInteger(maxSeen) && maxSeen > 0 ? maxSeen : DEFAULT_MAX_SEEN;
  const rows = isGraduated
    ? (Array.isArray(data?.graduated) ? data.graduated : [])
    : (Array.isArray(data?.graduating) ? data.graduating : []);
  const events = [];
  for (const coin of rows) {
    if (!coin) continue;
    if (!isGraduated && !((coin.progress_pct ?? 0) >= HIGH_PROGRESS_THRESHOLD)) continue;
    const id = coin.mint ?? coin.address ?? coin.symbol;
    const key = id == null ? null : String(id);
    if (key != null) {
      if (seen.has(key)) continue;
      seen.add(key);
      while (seen.size > limit) {
        seen.delete(seen.values().next().value);
      }
    }
    events.push(coin);
  }
  const eventData = isGraduated
    ? { ...(data || {}), graduated: events }
    : { ...(data || {}), graduating: events };
  return { data: eventData, events, text: view(eventData) };
}

function abortableSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, Math.max(0, ms));
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function watchLoop(opts, { signal, onCycle = () => {}, onError = () => {}, sleep = abortableSleep, maxSeen = DEFAULT_MAX_SEEN } = {}) {
  const seen = new Set();
  let lastError;
  while (!signal?.aborted) {
    let out = null;
    try {
      out = await fetchOnce(opts, signal);
    } catch (e) {
      if (signal?.aborted) break;
      if (e?.code === 'missing_api_key') throw e;
      const message = e?.message || String(e);
      if (message !== lastError) {
        lastError = message;
        onError(e);
      }
    }
    if (out) {
      lastError = undefined;
      onCycle(collectNewEvents(opts.target, out.data, seen, maxSeen));
    }
    if (signal?.aborted) break;
    try {
      await sleep(opts.interval * 1000, signal);
    } catch (e) {
      if (signal?.aborted) break;
      throw e;
    }
  }
  return null;
}

export async function watch(args, options = {}) {
  const opts = { ...parseOptions(args), watch: true };
  return watchLoop(opts, options);
}

export async function run(args, options = {}) {
  const opts = parseOptions(args);
  if (opts.watch) return watchLoop(opts, options);
  return fetchOnce(opts, options.signal);
}
