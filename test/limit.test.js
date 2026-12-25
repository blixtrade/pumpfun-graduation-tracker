import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { run, API, USAGE } from '../index.js';

const fx = JSON.parse(readFileSync(new URL('./fixtures.json', import.meta.url), 'utf8'));
let calls = [];
const origFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  const u = new URL(String(url));
  calls.push(String(url));
  const name = u.pathname.endsWith('/graduated') ? 'graduated' : 'graduating';
  return new Response(JSON.stringify({ data: fx[name], cost_usd: 0.001, cached: false }), { status: 200, headers: { 'content-type': 'application/json' } });
};
process.env.MEMECOINAPI_KEY = 'c2a_test';

test.after(() => { globalThis.fetch = origFetch; });

test('run defaults --limit to 20 when omitted', async () => {
  calls = [];
  await run({ _: [] });
  assert.equal(calls.length, 1);
  assert.ok(calls[0].startsWith(API + '/v1/memecoin/graduating?limit=20'), calls[0]);
});

for (const limit of ['1', '25', '50', 1, 50]) {
  test('run accepts --limit ' + JSON.stringify(limit), async () => {
    calls = [];
    await run({ _: ['graduated'], limit });
    assert.equal(calls.length, 1);
    assert.ok(calls[0].startsWith(API + '/v1/memecoin/graduated?limit=' + limit), calls[0]);
  });
}

for (const limit of ['0', '-1', '51', '1.5', 'abc', '', 0, -1, 51, 1.5, true]) {
  test('run rejects invalid --limit ' + JSON.stringify(limit), async () => {
    calls = [];
    await assert.rejects(run({ _: [], limit }), (e) => e.message.includes(USAGE) && e.message.includes('Invalid --limit'));
    assert.equal(calls.length, 0, 'should reject before making a request');
  });
}
