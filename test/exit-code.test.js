import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../cli.js', import.meta.url));

async function runCli(args, { status = 200, body }) {
  const server = http.createServer((req, res) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    return await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [cli, ...args], {
        env: {
          ...process.env,
          MEMECOINAPI_KEY: 'c2a_test',
          MEMECOINAPI_URL: `http://127.0.0.1:${port}`,
        },
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (d) => { stdout += d; });
      child.stderr.on('data', (d) => { stderr += d; });
      child.on('error', reject);
      child.on('close', (code) => resolve({ code, stdout, stderr }));
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const coin = {
  mint: 'So11111111111111111111111111111111111111112',
  symbol: 'TEST',
  market_cap_usd: 1000,
  progress_pct: 90,
  sol_to_graduate: 1,
  created_at: null,
};

const bundled = { data: { graduating: [coin], bundlers: ['wallet1'] } };
const clean = { data: { graduating: [coin], bundlers: [] } };

test('cli --exit-code exits 2 for a bundled launch', async () => {
  const r = await runCli(['--exit-code'], { body: bundled });
  assert.equal(r.code, 2, r.stderr);
  assert.ok(r.stdout.includes('TEST'));
});

test('cli --exit-code exits 0 for a clean launch', async () => {
  const r = await runCli(['--exit-code'], { body: clean });
  assert.equal(r.code, 0, r.stderr);
  assert.ok(r.stdout.includes('TEST'));
});

test('cli --exit-code handles a missing or undefined bundlers field safely', async () => {
  const r = await runCli(['--exit-code'], { body: { data: { graduating: [coin] } } });
  assert.equal(r.code, 0, r.stderr);
});

test('cli exits 1 on API errors with --exit-code', async () => {
  const r = await runCli(['--exit-code'], {
    status: 402,
    body: { error: { message: 'Out of credit', code: 'insufficient_credit' } },
  });
  assert.equal(r.code, 1, r.stderr);
  assert.match(r.stderr, /Out of credit/);
});

test('cli keeps the existing exit code for a bundled launch without --exit-code', async () => {
  const r = await runCli([], { body: bundled });
  assert.equal(r.code, 0, r.stderr);
  assert.ok(r.stdout.includes('TEST'));
});
