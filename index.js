import { call, addr, API, KEY_URL, MemecoinApiError } from './lib/client.js';
import { usd, pct, num, short, ago, yes, table } from './lib/format.js';
export { API, KEY_URL, MemecoinApiError };
export const USAGE = 'Usage: pumpfun-graduation-tracker [graduating|graduated] [--limit 20] [--json] [--exit-code]';

/** Coins 80%+ through the pump.fun curve. */
export const graduating = ({ limit = 20, ...o } = {}) => call('/v1/memecoin/graduating', { ...o, query: { limit } });
/** Coins that just left the curve and trade in a real pool. */
export const graduated = ({ limit = 20, ...o } = {}) => call('/v1/memecoin/graduated', { ...o, query: { limit } });

export function view(d) {
  if (d.graduated) return table(d.graduated, [['TICKER', (t) => t.symbol], ['MCAP', (t) => usd(t.market_cap_usd)], ['LIQUIDITY', (t) => usd(t.liquidity_usd)], ['DEX', (t) => t.dex], ['MIGRATED', (t) => ago(t.migrated_at)], ['MINT', (t) => t.mint]]);
  return table(d.graduating || [], [['TICKER', (t) => t.symbol], ['MCAP', (t) => usd(t.market_cap_usd)], ['CURVE', (t) => t.progress_pct == null ? '-' : t.progress_pct + '%'], ['SOL LEFT', (t) => num(t.sol_to_graduate)], ['AGE', (t) => ago(t.created_at)], ['MINT', (t) => t.mint]]);
}

export async function run(args) {
  let limit = 20;
  if (args.limit !== undefined) {
    const raw = args.limit;
    const parsed = typeof raw === 'number' ? raw : (typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : NaN);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 50) {
      throw new Error(`Invalid --limit value: ${raw}. ${USAGE}`);
    }
    limit = parsed;
  }
  const data = args._[0] === 'graduated' ? await graduated({ limit }) : await graduating({ limit });
  return { data, text: view(data) };
}
