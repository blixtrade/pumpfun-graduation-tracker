import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../cli.js', import.meta.url));

const sampleCoins = [
  { mint: 'MintA', symbol: 'A92', progress_pct: 92, market_cap_usd: 60000 },
  { mint: 'MintB', symbol: 'B95', progress_pct: 95, market_cap_usd: 90000 },
];

async function withMockServer(fn) {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ data: { graduating: sampleCoins }, cost_usd: 0, cached: false }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('CLI --watch --json emits one compact NDJSON line per newly seen coin', async () => {
  await withMockServer(async (baseUrl) => {
    const env = { ...process.env, MEMECOINAPI_URL: baseUrl, MEMECOINAPI_KEY: 'c2a_test' };
    const stdout = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [cli, '--watch', '--json', '--interval', '60'], { env });
      let out = '';
      let err = '';
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error(`timed out waiting for NDJSON output; stdout=${out} stderr=${err}`));
      }, 5000);
      child.stdout.on('data', (chunk) => {
        out += chunk.toString('utf8');
        const lines = out.trim().split(/\r?\n/).filter(Boolean);
        if (lines.length >= 2) {
          clearTimeout(timer);
          child.kill();
        }
      });
      child.stderr.on('data', (chunk) => { err += chunk.toString('utf8'); });
      child.on('error', (e) => { clearTimeout(timer); reject(e); });
      child.on('close', () => { clearTimeout(timer); resolve(out); });
    });

    const lines = stdout.trim().split(/\r?\n/).filter(Boolean);
    assert.equal(lines.length, 2, `expected 2 NDJSON lines, got:\n${stdout}`);
    const parsed = lines.map((line) => JSON.parse(line));
    assert.deepEqual(parsed.map((c) => c.symbol), ['A92', 'B95']);
    assert.equal(lines[0], JSON.stringify(sampleCoins[0]));
    assert.equal(lines[1], JSON.stringify(sampleCoins[1]));
  });
});

test('CLI one-shot --json preserves pretty-printed multi-line JSON output', async () => {
  await withMockServer(async (baseUrl) => {
    const env = { ...process.env, MEMECOINAPI_URL: baseUrl, MEMECOINAPI_KEY: 'c2a_test' };
    const { status, stdout, stderr } = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [cli, '--json'], { env });
      let out = '';
      let err = '';
      child.stdout.on('data', (chunk) => { out += chunk.toString('utf8'); });
      child.stderr.on('data', (chunk) => { err += chunk.toString('utf8'); });
      child.on('error', reject);
      child.on('close', (code) => resolve({ status: code, stdout: out, stderr: err }));
    });
    assert.equal(status, 0, stderr);
    assert.equal(stdout.trim(), JSON.stringify({ graduating: sampleCoins }, null, 2));
  });
});
