import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { run, API, USAGE } from '../index.js';

let fixture = [];
let calls = [];
const origFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  calls.push(String(url));
  return new Response(JSON.stringify({ data: { graduating: fixture }, cost_usd: 0, cached: false }), { status: 200, headers: { 'content-type': 'application/json' } });
};
process.env.MEMECOINAPI_KEY = 'c2a_test';

test.after(() => { globalThis.fetch = origFetch; });

const base = [
  { name: 'Coin A', symbol: 'A84', progress_pct: 84 },
  { name: 'Coin B', symbol: 'B95', progress_pct: 95 },
  { name: 'Coin C', symbol: 'C90', progress_pct: 90 },
  { name: 'Coin D', symbol: 'D75', progress_pct: 75 },
];

test('--min-progress 90 retains 95% and 90% coins and excludes 84% and 75% coins', async () => {
  fixture = base;
  calls = [];
  const out = await run({ _: [], 'min-progress': '90' });
  assert.deepEqual(out.data.graduating.map((c) => c.name), ['Coin B', 'Coin C']);
  assert.ok(!out.data.graduating.some((c) => c.name === 'Coin A'));
  assert.ok(!out.data.graduating.some((c) => c.name === 'Coin D'));
  assert.match(out.text, /B95/);
  assert.match(out.text, /C90/);
  assert.doesNotMatch(out.text, /A84/);
  assert.doesNotMatch(out.text, /D75/);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].startsWith(API + '/v1/memecoin/graduating?limit=20'), calls[0]);
});

test('--min-progress retains a coin exactly at the threshold', async () => {
  fixture = [{ name: 'Exact', progress_pct: 90 }];
  const out = await run({ _: [], 'min-progress': '90' });
  assert.deepEqual(out.data.graduating.map((c) => c.name), ['Exact']);
});

test('missing and null progress values are treated as 0', async () => {
  fixture = [
    { name: 'Null', progress_pct: null },
    { name: 'Missing' },
    { name: 'AtZero', progress_pct: 0 },
    { name: 'AboveZero', progress_pct: 1 },
  ];
  const filtered = await run({ _: [], 'min-progress': '1' });
  assert.deepEqual(filtered.data.graduating.map((c) => c.name), ['AboveZero']);

  const all = await run({ _: [], 'min-progress': '0' });
  assert.deepEqual(all.data.graduating.map((c) => c.name), ['Null', 'Missing', 'AtZero', 'AboveZero']);
});

test('--min-progress handles an empty graduating array', async () => {
  fixture = [];
  const out = await run({ _: [], 'min-progress': '90' });
  assert.deepEqual(out.data.graduating, []);
  assert.ok(out.text.length > 0);
});

test('--min-progress 0 keeps every coin', async () => {
  fixture = base;
  for (const value of ['0', 0]) {
    const out = await run({ _: [], 'min-progress': value });
    assert.deepEqual(out.data.graduating.map((c) => c.name), ['Coin A', 'Coin B', 'Coin C', 'Coin D']);
  }
});

test('--min-progress 100 keeps only 100% coins', async () => {
  fixture = [
    { name: 'Done', progress_pct: 100 },
    { name: 'Almost', progress_pct: 99.9 },
    { name: 'Unknown', progress_pct: null },
  ];
  const out = await run({ _: [], 'min-progress': '100' });
  assert.deepEqual(out.data.graduating.map((c) => c.name), ['Done']);
});

test('--min-progress accepts numeric values and decimals', async () => {
  fixture = base;
  const out = await run({ _: [], 'min-progress': 89.95 });
  assert.deepEqual(out.data.graduating.map((c) => c.name), ['Coin B', 'Coin C']);
});

for (const value of ['-1', '101', 'abc', '', 'true', true, '90%', 'Infinity', null]) {
  test('run rejects invalid --min-progress ' + JSON.stringify(value), async () => {
    fixture = base;
    calls = [];
    await assert.rejects(
      run({ _: [], 'min-progress': value }),
      (e) => e.message.includes(USAGE) && e.message.includes('Invalid --min-progress'),
    );
    assert.equal(calls.length, 0, 'should reject before making a request');
  });
}

test('run keeps existing behavior when --min-progress is omitted', async () => {
  fixture = base;
  calls = [];
  const out = await run({ _: [] });
  assert.deepEqual(out.data.graduating.map((c) => c.name), ['Coin A', 'Coin B', 'Coin C', 'Coin D']);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].startsWith(API + '/v1/memecoin/graduating?limit=20'), calls[0]);
});

test('filtering does not modify the original data', async () => {
  fixture = base.map((c) => ({ ...c }));
  const original = fixture.map((c) => ({ ...c }));
  await run({ _: [], 'min-progress': '90' });
  assert.deepEqual(fixture, original);
});

test('CLI --help documents --min-progress and --demo applies the filter offline', () => {
  const cli = fileURLToPath(new URL('../cli.js', import.meta.url));
  const env = { ...process.env };
  delete env.MEMECOINAPI_KEY;

  const help = spawnSync(process.execPath, [cli, '--help'], { encoding: 'utf8', env });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /--min-progress/);

  const table = spawnSync(process.execPath, [cli, '--demo', '--min-progress', '90'], { encoding: 'utf8', env });
  assert.equal(table.status, 0, table.stderr);
  assert.match(table.stdout, /Cooke/);
  assert.match(table.stdout, /plob/);
  assert.doesNotMatch(table.stdout, /SpaceX/);

  const demo = spawnSync(process.execPath, [cli, '--demo', '--min-progress', '90', '--json'], { encoding: 'utf8', env });
  assert.equal(demo.status, 0, demo.stderr);
  const parsed = JSON.parse(demo.stdout);
  assert.deepEqual(parsed.graduating.map((c) => c.symbol), ['Cooke', 'plob']);
});

test('CLI exits non-zero for invalid or missing --min-progress values', () => {
  const cli = fileURLToPath(new URL('../cli.js', import.meta.url));
  const env = { ...process.env };
  delete env.MEMECOINAPI_KEY;

  const cases = [
    ['--demo', '--min-progress', 'abc'],
    ['--demo', '--min-progress', '-1'],
    ['--demo', '--min-progress', '101'],
    ['--demo', '--min-progress'],
  ];
  for (const args of cases) {
    const r = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', env });
    assert.notEqual(r.status, 0, `${args.join(' ')} should fail`);
    assert.match(r.stderr, /Invalid --min-progress/);
  }
});
