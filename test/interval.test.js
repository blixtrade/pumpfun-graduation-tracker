import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { run, parseInterval, USAGE, DEFAULT_INTERVAL, MIN_INTERVAL } from '../index.js';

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

test('default interval is 15 seconds and minimum is 5 seconds', () => {
  assert.equal(DEFAULT_INTERVAL, 15);
  assert.equal(MIN_INTERVAL, 5);
  assert.equal(parseInterval(undefined), 15);
});

for (const value of ['5', '15', '30', 5, 15, 30, 120]) {
  test('accepts valid --interval ' + JSON.stringify(value), async () => {
    calls = [];
    assert.equal(parseInterval(value), Number(value));
    const out = await run({ _: [], interval: value });
    assert.ok(out && out.text.length > 0);
    assert.equal(calls.length, 1, 'validation and one-time execution should still make one request');
  });
}

for (const value of ['4', '3', '0', '-1', '5.5', '5.0', 'abc', '', ' 30', '5e1', 'Infinity', 4, 3, 0, -1, 5.5, true, null, NaN, Infinity]) {
  test('rejects invalid --interval ' + JSON.stringify(value), async () => {
    calls = [];
    assert.throws(() => parseInterval(value), (e) => e.message.includes('Invalid --interval') && e.message.includes(USAGE));
    await assert.rejects(
      run({ _: [], interval: value }),
      (e) => e.message.includes('Invalid --interval') && e.message.includes(USAGE),
    );
    assert.equal(calls.length, 0, 'should reject before making a request');
  });
}

test('run rejects a missing interval value (boolean true from parser)', async () => {
  calls = [];
  await assert.rejects(
    run({ _: [], watch: true, interval: true }),
    (e) => e.message.includes('Invalid --interval') && e.message.includes(USAGE),
  );
  assert.equal(calls.length, 0);
});

test('CLI --help documents --watch and --interval', () => {
  const cli = fileURLToPath(new URL('../cli.js', import.meta.url));
  const env = { ...process.env };
  delete env.MEMECOINAPI_KEY;
  const help = spawnSync(process.execPath, [cli, '--help'], { encoding: 'utf8', env });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /--watch/);
  assert.match(help.stdout, /--interval/);
});

test('CLI accepts a valid --interval', () => {
  const cli = fileURLToPath(new URL('../cli.js', import.meta.url));
  const env = { ...process.env };
  delete env.MEMECOINAPI_KEY;
  const r = spawnSync(process.execPath, [cli, '--demo', '--interval', '5'], { encoding: 'utf8', env });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Cooke/);
});

test('CLI exits non-zero for invalid or missing --interval values', () => {
  const cli = fileURLToPath(new URL('../cli.js', import.meta.url));
  const env = { ...process.env };
  delete env.MEMECOINAPI_KEY;
  const cases = [
    ['--demo', '--watch', '--interval', '3'],
    ['--demo', '--interval', 'abc'],
    ['--demo', '--interval', '5.5'],
    ['--demo', '--interval', '0'],
    ['--demo', '--interval', '-1'],
    ['--demo', '--interval'],
  ];
  for (const args of cases) {
    const r = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', env });
    assert.notEqual(r.status, 0, `${args.join(' ')} should fail`);
    assert.match(r.stderr, /Invalid --interval/);
  }
});
