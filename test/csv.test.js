import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { csv } from '../index.js';

const cli = fileURLToPath(new URL('../cli.js', import.meta.url));

test('csv() formats graduating coins with header and RFC 4180 escaping', () => {
  const out = csv({
    graduating: [
      {
        symbol: 'COOK',
        market_cap_usd: 62000,
        progress_pct: 94.5,
        sol_to_graduate: 4.2,
        created_at: '2026-12-28T00:00:00Z',
        mint: 'Mint111',
      },
      {
        symbol: 'A, "B"\nC',
        market_cap_usd: null,
        progress_pct: 88,
        sol_to_graduate: undefined,
        created_at: '2026-12-28T01:00:00Z',
        mint: 'Mint222',
      },
    ],
  });
  const lines = [
    'symbol,market_cap_usd,progress_pct,sol_to_graduate,created_at,mint',
    'COOK,62000,94.5,4.2,2026-12-28T00:00:00Z,Mint111',
    '"A, ""B""\nC",,88,,2026-12-28T01:00:00Z,Mint222',
  ];
  assert.equal(out, lines.join('\n'));
});

test('csv() formats graduated coins with graduated header and rows', () => {
  const out = csv({
    graduated: [
      {
        symbol: 'MIG',
        market_cap_usd: 150000,
        liquidity_usd: 42000,
        dex: 'PumpSwap, v2',
        migrated_at: '2026-12-28T02:00:00Z',
        mint: 'Mint333',
      },
    ],
  });
  assert.equal(
    out,
    [
      'symbol,market_cap_usd,liquidity_usd,dex,migrated_at,mint',
      'MIG,150000,42000,"PumpSwap, v2",2026-12-28T02:00:00Z,Mint333',
    ].join('\n'),
  );
});

test('csv() handles empty arrays cleanly', () => {
  assert.equal(csv({ graduating: [] }), 'symbol,market_cap_usd,progress_pct,sol_to_graduate,created_at,mint');
  assert.equal(csv({ graduated: [] }), 'symbol,market_cap_usd,liquidity_usd,dex,migrated_at,mint');
});

test('CLI --demo --csv outputs CSV and --json --csv is rejected', () => {
  const env = { ...process.env };
  delete env.MEMECOINAPI_KEY;

  const demoCsv = spawnSync(process.execPath, [cli, '--demo', '--csv'], { encoding: 'utf8', env });
  assert.equal(demoCsv.status, 0, demoCsv.stderr);
  const lines = demoCsv.stdout.trim().split(/\r?\n/);
  assert.equal(lines[0], 'symbol,market_cap_usd,progress_pct,sol_to_graduate,created_at,mint');
  assert.ok(lines.length > 1, 'expected at least one CSV data row');

  const conflict = spawnSync(process.execPath, [cli, '--json', '--csv'], { encoding: 'utf8', env });
  assert.notEqual(conflict.status, 0);
  assert.match(conflict.stderr, /Cannot combine --json and --csv/);
});
