import test from 'node:test';
import assert from 'node:assert/strict';
import { run, watch, HIGH_PROGRESS_THRESHOLD, DEFAULT_MAX_SEEN } from '../index.js';

const origFetch = globalThis.fetch;
const origKey = process.env.MEMECOINAPI_KEY;
process.env.MEMECOINAPI_KEY = 'c2a_test';

test.after(() => {
  globalThis.fetch = origFetch;
  if (origKey === undefined) delete process.env.MEMECOINAPI_KEY;
  else process.env.MEMECOINAPI_KEY = origKey;
});
test.afterEach(() => { globalThis.fetch = origFetch; });

const json = (data) => new Response(JSON.stringify({ data }), { status: 200, headers: { 'content-type': 'application/json' } });
const coin = (mint, progress_pct = 90, extra = {}) => ({
  mint,
  symbol: mint.toUpperCase(),
  market_cap_usd: 1000,
  sol_to_graduate: 1,
  created_at: null,
  progress_pct,
  ...extra,
});
const migrated = (mint, extra = {}) => ({
  mint,
  symbol: mint.toUpperCase(),
  market_cap_usd: 100,
  liquidity_usd: 10,
  dex: 'pumpswap',
  migrated_at: null,
  ...extra,
});

const tick = () => new Promise((resolve) => setImmediate(resolve));
async function waitFor(check, label = 'condition') {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await tick();
  }
  throw new Error('Timed out waiting for ' + label);
}

function createScheduler() {
  const calls = [];
  const sleep = (ms, signal) => new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const entry = { ms, resolve: null };
    const onAbort = () => reject(signal.reason);
    signal?.addEventListener('abort', onAbort, { once: true });
    entry.resolve = () => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    };
    calls.push(entry);
  });
  return { calls, sleep };
}

test('watch mode is disabled by default and one-time execution is unchanged', async () => {
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls++;
    return json({ graduating: [coin('a', 92)] });
  };
  const out = await run({ _: [] });
  assert.equal(fetchCalls, 1);
  assert.ok(out.text.includes('a'));
  assert.equal(out.events, undefined, 'one-time run keeps its existing return shape');
});

test('watch runs the first cycle immediately, waits the default interval, and only emits new events', async () => {
  let current = [coin('a'), coin('b')];
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls++;
    return json({ graduating: current });
  };
  const controller = new AbortController();
  const scheduler = createScheduler();
  const cycles = [];
  const errors = [];
  const loop = run(
    { _: [], watch: true },
    {
      signal: controller.signal,
      sleep: scheduler.sleep,
      onCycle: (cycle) => cycles.push(cycle),
      onError: (e) => errors.push(e),
    },
  );
  try {
    await waitFor(() => fetchCalls === 1 && scheduler.calls.length === 1, 'first cycle and first wait');
    assert.equal(cycles.length, 1);
    assert.deepEqual(cycles[0].events.map((c) => c.mint), ['a', 'b']);
    assert.equal(scheduler.calls[0].ms, 15 * 1000, 'default interval is 15 seconds');

    scheduler.calls[0].resolve();
    await waitFor(() => fetchCalls === 2 && scheduler.calls.length === 2, 'second cycle');
    assert.equal(cycles.length, 2);
    assert.deepEqual(cycles[1].events, [], 'already reported coins are not repeated');
    assert.equal(scheduler.calls[1].ms, 15000);

    current = [coin('a'), coin('b'), coin('c')];
    scheduler.calls[1].resolve();
    await waitFor(() => fetchCalls === 3 && scheduler.calls.length === 3, 'third cycle');
    assert.deepEqual(cycles[2].events.map((c) => c.mint), ['c'], 'newly seen coins are emitted');

    controller.abort();
    assert.equal(await loop, null);
    assert.equal(errors.length, 0);
    assert.equal(fetchCalls, 3, 'no cycles run after stopping');
  } finally {
    controller.abort();
    await loop;
  }
});

test('watch uses a custom interval converted from seconds to milliseconds', async () => {
  globalThis.fetch = async () => json({ graduating: [coin('a')] });
  const controller = new AbortController();
  const scheduler = createScheduler();
  const loop = watch(
    { _: [], interval: '30' },
    { signal: controller.signal, sleep: scheduler.sleep },
  );
  try {
    await waitFor(() => scheduler.calls.length === 1, 'first wait');
    assert.equal(scheduler.calls[0].ms, 30 * 1000);
  } finally {
    controller.abort();
    await loop;
  }
});

test('watch only emits coins at or above the existing 80% high-progress threshold', async () => {
  assert.equal(HIGH_PROGRESS_THRESHOLD, 80);
  let current = [coin('low', 75), coin('edge', 80), coin('high', 92)];
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls++;
    return json({ graduating: current });
  };
  const controller = new AbortController();
  const scheduler = createScheduler();
  const cycles = [];
  const loop = run(
    { _: [], watch: true, interval: '5' },
    { signal: controller.signal, sleep: scheduler.sleep, onCycle: (cycle) => cycles.push(cycle) },
  );
  try {
    await waitFor(() => fetchCalls === 1 && scheduler.calls.length === 1, 'first cycle');
    assert.deepEqual(cycles[0].events.map((c) => c.mint), ['edge', 'high']);

    current = [coin('low', 85), coin('edge', 81), coin('high', 95)];
    scheduler.calls[0].resolve();
    await waitFor(() => fetchCalls === 2 && scheduler.calls.length === 2, 'second cycle');
    assert.deepEqual(cycles[1].events.map((c) => c.mint), ['low'], 'coin crossing the threshold becomes a new event');
  } finally {
    controller.abort();
    await loop;
  }
});

test('graduated watch emits newly seen migrations and deduplicates them', async () => {
  let current = [migrated('g1')];
  let fetchCalls = 0;
  const urls = [];
  globalThis.fetch = async (url) => {
    fetchCalls++;
    urls.push(String(url));
    return json({ graduated: current });
  };
  const controller = new AbortController();
  const scheduler = createScheduler();
  const cycles = [];
  const loop = run(
    { _: ['graduated'], watch: true, interval: '5' },
    { signal: controller.signal, sleep: scheduler.sleep, onCycle: (cycle) => cycles.push(cycle) },
  );
  try {
    await waitFor(() => fetchCalls === 1 && scheduler.calls.length === 1, 'first cycle');
    assert.ok(urls[0].includes('/v1/memecoin/graduated?limit=20'));
    assert.deepEqual(cycles[0].events.map((c) => c.mint), ['g1']);

    scheduler.calls[0].resolve();
    await waitFor(() => fetchCalls === 2 && scheduler.calls.length === 2, 'second cycle');
    assert.deepEqual(cycles[1].events, []);

    current = [migrated('g1'), migrated('g2')];
    scheduler.calls[1].resolve();
    await waitFor(() => fetchCalls === 3 && scheduler.calls.length === 3, 'third cycle');
    assert.deepEqual(cycles[2].events.map((c) => c.mint), ['g2']);
  } finally {
    controller.abort();
    await loop;
  }
});

test('watch cycles are sequential and never overlap when a request is slow', async () => {
  const pending = [];
  globalThis.fetch = () => new Promise((resolve, reject) => {
    pending.push({ resolve, reject });
  });
  const controller = new AbortController();
  const scheduler = createScheduler();
  const loop = run(
    { _: [], watch: true, interval: '5' },
    { signal: controller.signal, sleep: scheduler.sleep },
  );
  try {
    await waitFor(() => pending.length === 1, 'first request');
    assert.equal(scheduler.calls.length, 0, 'no timer is scheduled while a request is in flight');
    for (let i = 0; i < 5; i++) await tick();
    assert.equal(pending.length, 1, 'no overlapping request is started');
    assert.equal(scheduler.calls.length, 0);

    pending[0].resolve(json({ graduating: [coin('a')] }));
    await waitFor(() => scheduler.calls.length === 1, 'timer after first request completes');

    scheduler.calls[0].resolve();
    await waitFor(() => pending.length === 2, 'second request');
    for (let i = 0; i < 5; i++) await tick();
    assert.equal(scheduler.calls.length, 1, 'next timer waits for the second request to finish');
    assert.equal(pending.length, 2);

    pending[1].resolve(json({ graduating: [] }));
    await waitFor(() => scheduler.calls.length === 2, 'timer after second request completes');
  } finally {
    controller.abort();
    await loop;
  }
});

test('API failures do not stop the loop and repeated identical errors are not flooded', async () => {
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls++;
    if (fetchCalls <= 2) throw new Error('network down');
    return json({ graduating: [coin('a')] });
  };
  const controller = new AbortController();
  const scheduler = createScheduler();
  const cycles = [];
  const errors = [];
  const loop = run(
    { _: [], watch: true, interval: '5' },
    {
      signal: controller.signal,
      sleep: scheduler.sleep,
      onCycle: (cycle) => cycles.push(cycle),
      onError: (e) => errors.push(e),
    },
  );
  try {
    await waitFor(() => fetchCalls === 1 && scheduler.calls.length === 1, 'failed first cycle');
    assert.equal(errors.length, 1);
    assert.match(errors[0].message, /network down/);
    assert.equal(cycles.length, 0);

    scheduler.calls[0].resolve();
    await waitFor(() => fetchCalls === 2 && scheduler.calls.length === 2, 'failed second cycle');
    assert.equal(errors.length, 1, 'identical consecutive error is only reported once');
    assert.equal(cycles.length, 0);

    scheduler.calls[1].resolve();
    await waitFor(() => fetchCalls === 3 && scheduler.calls.length === 3, 'recovered cycle');
    assert.equal(cycles.length, 1);
    assert.deepEqual(cycles[0].events.map((c) => c.mint), ['a']);

    scheduler.calls[2].resolve();
    await waitFor(() => fetchCalls === 4 && scheduler.calls.length === 4, 'cycle after recovery');
    assert.equal(cycles.length, 2);
    assert.deepEqual(cycles[1].events, []);
    assert.equal(errors.length, 1);
  } finally {
    controller.abort();
    await loop;
  }
});

test('aborting during an in-flight request ends the loop cleanly', async () => {
  let fetchCalls = 0;
  let requestSignal;
  globalThis.fetch = async (_url, init = {}) => {
    fetchCalls++;
    requestSignal = init.signal;
    return new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(init.signal.reason || new Error('aborted')), { once: true });
    });
  };
  const controller = new AbortController();
  const scheduler = createScheduler();
  const errors = [];
  const loop = run(
    { _: [], watch: true, interval: '5' },
    { signal: controller.signal, sleep: scheduler.sleep, onError: (e) => errors.push(e) },
  );
  try {
    await waitFor(() => fetchCalls === 1 && requestSignal, 'in-flight request');
    controller.abort();
    assert.equal(await loop, null);
    assert.equal(requestSignal.aborted, true);
    assert.equal(errors.length, 0, 'intentional abort is not reported as an error');
    assert.equal(scheduler.calls.length, 0);
  } finally {
    controller.abort();
    await loop;
  }
});

test('aborting while waiting stops the loop without scheduling another cycle', async () => {
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls++;
    return json({ graduating: [coin('a')] });
  };
  const controller = new AbortController();
  const scheduler = createScheduler();
  const loop = run(
    { _: [], watch: true, interval: '5' },
    { signal: controller.signal, sleep: scheduler.sleep },
  );
  try {
    await waitFor(() => fetchCalls === 1 && scheduler.calls.length === 1, 'waiting after first cycle');
    controller.abort();
    assert.equal(await loop, null);
    assert.equal(fetchCalls, 1);
  } finally {
    controller.abort();
    await loop;
  }
});

test('watch bounds the seen Set with maxSeen and evicts the oldest keys FIFO', async () => {
  assert.equal(DEFAULT_MAX_SEEN, 5000);
  const responses = [
    [coin('a'), coin('b')], // cycle 1: emits a, b; seen = [a, b]
    [coin('b'), coin('c')], // cycle 2: emits c; seen = [b, c] (a evicted)
    [coin('a'), coin('c')], // cycle 3: c still seen, a re-emits; seen = [c, a] (b evicted)
    [coin('b'), coin('a')], // cycle 4: a still seen, b re-emits; seen = [a, b] (c evicted)
  ];
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    const batch = responses[Math.min(fetchCalls, responses.length - 1)];
    fetchCalls++;
    return json({ graduating: batch });
  };
  const controller = new AbortController();
  const scheduler = createScheduler();
  const cycles = [];
  const loop = watch(
    { _: [], interval: '5' },
    {
      signal: controller.signal,
      sleep: scheduler.sleep,
      maxSeen: 2,
      onCycle: (cycle) => cycles.push(cycle),
    },
  );
  try {
    await waitFor(() => fetchCalls === 1 && scheduler.calls.length === 1, 'cycle 1');
    assert.deepEqual(cycles[0].events.map((c) => c.mint), ['a', 'b']);

    scheduler.calls[0].resolve();
    await waitFor(() => fetchCalls === 2 && scheduler.calls.length === 2, 'cycle 2');
    assert.deepEqual(cycles[1].events.map((c) => c.mint), ['c']);

    scheduler.calls[1].resolve();
    await waitFor(() => fetchCalls === 3 && scheduler.calls.length === 3, 'cycle 3');
    assert.deepEqual(cycles[2].events.map((c) => c.mint), ['a'], 'oldest key a was evicted while c remained cached');

    scheduler.calls[2].resolve();
    await waitFor(() => fetchCalls === 4 && scheduler.calls.length === 4, 'cycle 4');
    assert.deepEqual(cycles[3].events.map((c) => c.mint), ['b'], 'b was evicted next while a remained cached');

    controller.abort();
    assert.equal(await loop, null);
  } finally {
    controller.abort();
    await loop;
  }
});
