#!/usr/bin/env node
import { parse } from './lib/args.js';
import { run, csv, USAGE } from './index.js';
import { runDemo } from './lib/demo.js';
import { styleOutput } from './lib/format.js';

const args = parse(process.argv.slice(2));
if (args.version || args.v || args._.includes('-v')) { const { readFileSync } = await import('node:fs'); console.log(JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version); process.exit(0); }
if (args.help || args.h) {
  console.log(USAGE + '\n\nFlags: --demo (offline sample, no key)  --json  --csv  --no-color  --key <key>\nNeeds MEMECOINAPI_KEY for live queries (https://memecoinapi.com/keys).');
  process.exit(0);
}
if (args.json && args.csv) {
  console.error('Error: Cannot combine --json and --csv.');
  process.exit(1);
}
if (args.key) process.env.MEMECOINAPI_KEY = args.key;

const useColor = process.stdout.isTTY && !args['no-color'] && !process.env.NO_COLOR;
const print = (out) => {
  if (!out) return;
  if (args.json) {
    console.log(JSON.stringify(out.data, null, 2));
  } else if (args.csv) {
    console.log(csv(out.data));
  } else {
    console.log(useColor ? styleOutput(out.text) : out.text);
    if (args.demo) console.error('\n[demo mode — sample mainnet data; set MEMECOINAPI_KEY for live queries]');
  }
};

const watching = Boolean(args.watch) && !args.demo && !args.once;
const controller = new AbortController();
const stop = () => controller.abort();
if (watching) {
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}
try {
  if (args.demo) {
    print(await runDemo(run, args));
  } else if (watching) {
    await run(args, {
      signal: controller.signal,
      onCycle: (cycle) => { if (cycle.events.length) print(cycle); },
      onError: (e) => console.error('Error: ' + (e?.message || e)),
    });
    console.error('\nStopped watching.');
  } else {
    print(await run(args));
  }
} catch (e) {
  console.error('Error: ' + e.message);
  if (e?.code === 'missing_api_key') console.error('Tip: run with --demo to preview real sample output with no API key.');
  process.exitCode = 1;
} finally {
  if (watching) {
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
  }
}
