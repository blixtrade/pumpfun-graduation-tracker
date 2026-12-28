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
  return new Response(JSON.stringify({ data: { graduating: fixture }, cost_usd: 0, cached: false }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
};
process.env.MEMECOINAPI_KEY = 'c2a_test';

test.after(() => { globalThis.fetch = origFetch; });

const base = [
  { name: 'Almost', symbol: 'ALM', sol_to_graduate: 2.5, progress_pct: 97 },
  { name: 'Boundary', symbol: 'BND', sol_to_graduate: 10, progress_pct: 88 },
  { name: 'Far', symbol: 'FAR', sol_to_graduate: 18.2, progress_pct: 82 },
  { name: 'NullSol', symbol: 'NUL', sol_to_graduate: null, progress_pct: 90 },
  { name: 'MissingSol', symbol: 'MIS', progress_pct: 91 },
];

test('--max-sol-left retains coins at or below threshold and excludes higher or missing values', async () => {
  fixture = base;
  calls = [];
  const out = await run({ _: [], 'max-sol-left': '10' });
  assert.deepEqual(out.data.graduating.map((c) => c.symbol), ['ALM', 'BND']);
  assert.match(out.text, /ALM/);
  assert.match(out.text, /BND/);
  assert.doesNotMatch(out.text, /FAR/);
  assert.doesNotMatch(out.text, /NUL/);
  assert.doesNotMatch(out.text, /MIS/);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].startsWith(API + '/v1/memecoin/graduating?limit=20'), calls[0]);
});

test('--max-sol-left 0 retains only coins with 0 SOL remaining', async () => {
  fixture = [
    { name: 'Ready', symbol: 'RDY', sol_to_graduate: 0 },
    { name: 'Tiny', symbol: 'TNY', sol_to_graduate: 0.1 },
    { name: 'Unknown', symbol: 'UNK', sol_to_graduate: null },
  ];
  const out = await run({ _: [], 'max-sol-left': 0 });
  assert.deepEqual(out.data.graduating.map((c) => c.symbol), ['RDY']);
});

test('--max-sol-left combines with --min-progress', async () => {
  fixture = base;
  const out = await run({ _: [], 'min-progress': '90', 'max-sol-left': '10' });
  assert.deepEqual(out.data.graduating.map((c) => c.symbol), ['ALM']);
});

for (const value of ['-1', '-0.5', 'abc', '', 'true', true, '10sol', 'Infinity', NaN, null]) {
  test('run rejects invalid --max-sol-left ' + JSON.stringify(value) + ' before fetch', async () => {
    fixture = base;
    calls = [];
    await assert.rejects(
      run({ _: [], 'max-sol-left': value }),
      (e) => e.message.includes(USAGE) && e.message.includes('Invalid --max-sol-left'),
    );
    assert.equal(calls.length, 0, 'should reject before making a request');
  });
}

test('CLI --help documents --max-sol-left and exits non-zero for invalid values', () => {
  const cli = fileURLToPath(new URL('../cli.js', import.meta.url));
  const env = { ...process.env };
  delete env.MEMECOINAPI_KEY;

  const help = spawnSync(process.execPath, [cli, '--help'], { encoding: 'utf8', env });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /--max-sol-left/);

  for (const args of [['--demo', '--max-sol-left', '-1'], ['--demo', '--max-sol-left', 'abc'], ['--demo', '--max-sol-left']]) {
    const r = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', env });
    assert.notEqual(r.status, 0, `${args.join(' ')} should fail`);
    assert.match(r.stderr, /Invalid --max-sol-left/);
  }
});
