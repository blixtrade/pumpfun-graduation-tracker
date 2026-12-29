import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { run, API, USAGE } from '../index.js';

let graduatingFixture = [];
let graduatedFixture = [];
let calls = [];
const origFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  const s = String(url);
  calls.push(s);
  const payload = s.includes('/graduated')
    ? { graduated: graduatedFixture }
    : { graduating: graduatingFixture };
  return new Response(JSON.stringify({ data: payload, cost_usd: 0, cached: false }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
};
process.env.MEMECOINAPI_KEY = 'c2a_test';

test.after(() => { globalThis.fetch = origFetch; });

const baseGraduating = [
  { name: 'Micro', symbol: 'MIC', market_cap_usd: 15000, progress_pct: 92 },
  { name: 'Exact', symbol: 'EXA', market_cap_usd: 50000, progress_pct: 88 },
  { name: 'Big', symbol: 'BIG', market_cap_usd: 120000, progress_pct: 95 },
  { name: 'Unknown', symbol: 'UNK', market_cap_usd: null, progress_pct: 90 },
];

const baseGraduated = [
  { name: 'SmallPool', symbol: 'SML', market_cap_usd: 45000, liquidity_usd: 12000, dex: 'PumpSwap' },
  { name: 'MidPool', symbol: 'MID', market_cap_usd: 50000, liquidity_usd: 20000, dex: 'PumpSwap' },
  { name: 'LargePool', symbol: 'LRG', market_cap_usd: 250000, liquidity_usd: 80000, dex: 'PumpSwap' },
  { name: 'MissingMcap', symbol: 'MIS', liquidity_usd: 5000, dex: 'PumpSwap' },
];

test('--min-mcap filters graduating coins and includes exact threshold', async () => {
  graduatingFixture = baseGraduating;
  calls = [];
  const out = await run({ _: [], 'min-mcap': '50000' });
  assert.deepEqual(out.data.graduating.map((c) => c.symbol), ['EXA', 'BIG']);
  assert.match(out.text, /EXA/);
  assert.match(out.text, /BIG/);
  assert.doesNotMatch(out.text, /MIC/);
  assert.doesNotMatch(out.text, /UNK/);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].startsWith(API + '/v1/memecoin/graduating?limit=20'), calls[0]);
});

test('--min-mcap filters graduated coins and treats missing market_cap_usd as 0', async () => {
  graduatedFixture = baseGraduated;
  calls = [];
  const out = await run({ _: ['graduated'], 'min-mcap': '50000' });
  assert.deepEqual(out.data.graduated.map((c) => c.symbol), ['MID', 'LRG']);
  assert.match(out.text, /MID/);
  assert.match(out.text, /LRG/);
  assert.doesNotMatch(out.text, /SML/);
  assert.doesNotMatch(out.text, /MIS/);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].startsWith(API + '/v1/memecoin/graduated?limit=20'), calls[0]);
});

test('--min-mcap 0 keeps coins with null or missing market_cap_usd', async () => {
  graduatingFixture = baseGraduating;
  for (const value of ['0', 0]) {
    const out = await run({ _: [], 'min-mcap': value });
    assert.deepEqual(out.data.graduating.map((c) => c.symbol), ['MIC', 'EXA', 'BIG', 'UNK']);
  }
});

test('--min-mcap combines with --min-progress in graduating mode', async () => {
  graduatingFixture = baseGraduating;
  const out = await run({ _: [], 'min-progress': '90', 'min-mcap': 50000 });
  assert.deepEqual(out.data.graduating.map((c) => c.symbol), ['BIG']);
});

for (const value of ['-1', 'abc', '', 'true', true, '50k', 'Infinity', NaN, null]) {
  test('run rejects invalid --min-mcap ' + JSON.stringify(value) + ' before fetch', async () => {
    graduatingFixture = baseGraduating;
    calls = [];
    await assert.rejects(
      run({ _: [], 'min-mcap': value }),
      (e) => e.message.includes(USAGE) && e.message.includes('Invalid --min-mcap'),
    );
    assert.equal(calls.length, 0, 'should reject before making a request');
  });
}

test('CLI --help documents --min-mcap and rejects invalid values', () => {
  const cli = fileURLToPath(new URL('../cli.js', import.meta.url));
  const env = { ...process.env };
  delete env.MEMECOINAPI_KEY;

  const help = spawnSync(process.execPath, [cli, '--help'], { encoding: 'utf8', env });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /--min-mcap/);

  for (const args of [['--demo', '--min-mcap', '-10'], ['--demo', '--min-mcap', 'abc'], ['--demo', '--min-mcap']]) {
    const r = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', env });
    assert.notEqual(r.status, 0, `${args.join(' ')} should fail`);
    assert.match(r.stderr, /Invalid --min-mcap/);
  }
});
