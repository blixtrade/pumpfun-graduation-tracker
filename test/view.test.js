import test from 'node:test';
import assert from 'node:assert/strict';
import { view } from '../index.js';

test('graduating view shows a dash, not null% or undefined%, when progress_pct is missing', () => {
  const coin = (extra) => ({ symbol: 'TKN', market_cap_usd: 1000, sol_to_graduate: 2, created_at: null, mint: 'So1', ...extra });
  const text = view({ graduating: [coin({ progress_pct: null }), coin({}), coin({ progress_pct: 85 })] });
  assert.doesNotMatch(text, /null%/);
  assert.doesNotMatch(text, /undefined%/);
  assert.match(text, /85%/);
  assert.match(text, /-/);
});
