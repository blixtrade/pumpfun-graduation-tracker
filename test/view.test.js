import test from 'node:test';
import assert from 'node:assert/strict';
import { view } from '../index.js';

const coin = (extra) => ({ symbol: 'TKN', market_cap_usd: 1000, sol_to_graduate: 2, created_at: null, mint: 'So1', ...extra });
const assertClean = (text) => {
  assert.doesNotMatch(text, /undefined|null|NaN|Infinity/);
};

test('graduating view shows a dash, not null% or undefined%, when progress_pct is missing', () => {
  const text = view({ graduating: [coin({ progress_pct: null }), coin({}), coin({ progress_pct: 85 })] });
  assert.doesNotMatch(text, /null%/);
  assert.doesNotMatch(text, /undefined%/);
  assert.match(text, /85%/);
  assert.match(text, /-/);
});

test('graduating view preserves formatting for valid coin objects', () => {
  const text = view({ graduating: [coin({ symbol: 'COOK', progress_pct: 92.5, mint: 'Mint1' })] });
  assert.match(text, /TICKER\s+MCAP\s+CURVE\s+SOL LEFT\s+AGE\s+MINT/);
  assert.match(text, /COOK\s+\$1\.0K\s+92\.5%\s+2\s+-\s+Mint1/);
});

test('zero progress is valid and renders as 0%', () => {
  const text = view({ graduating: [coin({ symbol: 'ZERO', progress_pct: 0 })] });
  assert.match(text, /ZERO\s+\$1\.0K\s+0%\s+2/);
  assertClean(text);
});

test('missing symbol variants use a readable fallback', () => {
  const text = view({
    graduating: [
      coin({ symbol: undefined, progress_pct: 10 }),
      coin({ symbol: null, progress_pct: 20 }),
      coin({ symbol: '', progress_pct: 30 }),
      coin({ symbol: '   ', progress_pct: 40 }),
      { name: 'OnlyName', progress_pct: 50 },
    ],
  });
  assertClean(text);
  assert.match(text, /^-\s+\$1\.0K\s+10%/m);
  assert.match(text, /^-\s+\$1\.0K\s+20%/m);
  assert.match(text, /^-\s+\$1\.0K\s+30%/m);
  assert.match(text, /^-\s+\$1\.0K\s+40%/m);
  assert.match(text, /^-\s+-\s+50%/m);
});

test('missing and invalid progress values use a dash without NaN or Infinity', () => {
  const text = view({
    graduating: [
      coin({ symbol: 'MISS', progress_pct: undefined }),
      coin({ symbol: 'NUL', progress_pct: null }),
      coin({ symbol: 'NAN', progress_pct: NaN }),
      coin({ symbol: 'INF', progress_pct: Infinity }),
      coin({ symbol: 'NINF', progress_pct: -Infinity }),
      coin({ symbol: 'STR', progress_pct: '85' }),
      coin({ symbol: 'TXT', progress_pct: 'abc' }),
      coin({ symbol: 'OBJ', progress_pct: {} }),
      coin({ symbol: 'BOOL', progress_pct: true }),
      coin({ symbol: 'NEG', progress_pct: -5 }),
      coin({ symbol: 'BIG', progress_pct: 150 }),
    ],
  });
  assertClean(text);
  for (const symbol of ['MISS', 'NUL', 'NAN', 'INF', 'NINF', 'STR', 'TXT', 'OBJ', 'BOOL', 'NEG', 'BIG']) {
    assert.match(text, new RegExp(`^${symbol}\\s+\\$1\\.0K\\s+-\\s+2`, 'm'));
  }
});

test('missing curve, nested, and optional fields render safely', () => {
  const text = view({
    graduating: [
      { name: 'Bare', symbol: 'BARE', progress_pct: 25, curve: null },
      { symbol: 'NEST', progress_pct: 50, curve: undefined, curve_data: null, metadata: null },
      { symbol: 'NOFIELDS' },
      null,
    ],
  });
  assertClean(text);
  assert.match(text, /^BARE\s+-\s+25%\s+-\s+-\s+-$/m);
  assert.match(text, /^NEST\s+-\s+50%\s+-\s+-\s+-$/m);
  assert.match(text, /^NOFIELDS\s+-\s+-\s+-\s+-\s+-$/m);
});

test('malformed numeric and date fields do not leak NaN or Infinity', () => {
  const text = view({
    graduating: [
      coin({
        symbol: 'BAD',
        market_cap_usd: NaN,
        sol_to_graduate: Infinity,
        created_at: 'not-a-date',
        progress_pct: 0,
      }),
      coin({ symbol: 'STRNUM', market_cap_usd: '1000', sol_to_graduate: '2', created_at: 12345 }),
    ],
  });
  assertClean(text);
  assert.match(text, /^BAD\s+-\s+0%\s+-\s+-\s+So1$/m);
  assert.match(text, /^STRNUM\s+-\s+-\s+-\s+-\s+So1$/m);
});

test('graduated view formats incomplete coins safely', () => {
  const text = view({
    graduated: [
      { symbol: 'FULL', market_cap_usd: 2000, liquidity_usd: 500, dex: 'pumpswap', migrated_at: null, mint: 'MintA' },
      { name: 'Missing', market_cap_usd: NaN, liquidity_usd: Infinity, migrated_at: 'bad-date' },
      null,
    ],
  });
  assertClean(text);
  assert.match(text, /^FULL\s+\$2\.0K\s+\$500\.00\s+pumpswap\s+-\s+MintA$/m);
  assert.match(text, /^-\s+-\s+-\s+-\s+-\s+-$/m);
});

test('view handles missing data and does not mutate coin objects', () => {
  const partial = Object.freeze({
    symbol: null,
    market_cap_usd: NaN,
    progress_pct: NaN,
    sol_to_graduate: Infinity,
    created_at: 'not-a-date',
    curve: null,
  });
  const snapshot = { ...partial };
  assert.doesNotThrow(() => view({ graduating: [partial] }));
  assert.doesNotThrow(() => view());
  assert.doesNotThrow(() => view(null));
  assert.deepEqual(partial, snapshot);
  assert.doesNotMatch(view({ graduating: [partial] }), /undefined|null|NaN|Infinity/);
});
