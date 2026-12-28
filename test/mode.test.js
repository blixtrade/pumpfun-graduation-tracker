import test from 'node:test';
import assert from 'node:assert/strict';
import { run, USAGE } from '../index.js';

const origFetch = globalThis.fetch;
const origKey = process.env.MEMECOINAPI_KEY;
let calls = [];

globalThis.fetch = async (url) => {
  calls.push(String(url));
  const u = new URL(String(url));
  const name = u.pathname.endsWith('/graduated') ? 'graduated' : 'graduating';
  const rows = name === 'graduated'
    ? [{ mint: 'mint-g', symbol: 'G', dex: 'pumpswap', migrated_at: null }]
    : [{ mint: 'mint-a', symbol: 'A', progress_pct: 90 }];
  return new Response(JSON.stringify({ data: { [name]: rows } }), { status: 200, headers: { 'content-type': 'application/json' } });
};
process.env.MEMECOINAPI_KEY = 'c2a_test';

test.after(() => {
  globalThis.fetch = origFetch;
  if (origKey === undefined) delete process.env.MEMECOINAPI_KEY;
  else process.env.MEMECOINAPI_KEY = origKey;
});

for (const [label, positional, endpoint] of [
  ['omitted positional argument defaults to graduating', [], '/v1/memecoin/graduating'],
  ['explicit graduating mode', ['graduating'], '/v1/memecoin/graduating'],
  ['explicit graduated mode', ['graduated'], '/v1/memecoin/graduated'],
]) {
  test(label, async () => {
    calls = [];
    const out = await run({ _: positional });
    assert.ok(out && out.text.length > 0);
    assert.equal(calls.length, 1);
    assert.ok(new URL(calls[0]).pathname.endsWith(endpoint), `expected ${endpoint}, got ${calls[0]}`);
  });
}

for (const mode of ['graduate', 'migrated', 'unknown-mode']) {
  test(`rejects unsupported positional mode ${JSON.stringify(mode)}`, async () => {
    calls = [];
    await assert.rejects(
      run({ _: [mode] }),
      (e) => e.message.includes(`Unknown mode "${mode}"`) && e.message.includes(USAGE),
    );
    assert.equal(calls.length, 0, 'should reject before making a request');
  });
}
