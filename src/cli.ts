#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { decimal } from './decimal.js';
import { exchanges, fetchAllInstrumentRules, roundOrder } from './index.js';
import type { CandidateOrder, Exchange, PriceMode, QtyMode } from './index.js';

const help = `order-rounding-helper rules BASE/QUOTE [--market spot|perp] [--exchanges gate,kucoin]
order-rounding-helper round BASE/QUOTE --side buy|sell [--price PRICE]
  (--qty BASE | --notional QUOTE | --contracts COUNT)
  [--price-mode conservative|aggressive|nearest|floor|ceil] [--qty-mode floor|nearest|ceil]

Both commands accept --exchange NAME or --exchanges LIST, --format table|json and --fixture.
Market defaults to spot. Omitting exchanges compares all six venues.
Exit codes: 0 success, 1 venue error or invalid order, 2 invalid arguments.`;

function choice<const T extends readonly string[]>(value: string | undefined, values: T, label: string): T[number] {
  if (value === undefined || !values.includes(value)) throw new Error(`${label} must be one of ${values.join(', ')}`);
  return value;
}

function table(rows: Record<string, unknown>[]) {
  const keys = [...new Set(rows.flatMap(r => Object.keys(r)))];
  const cells = [keys, ...rows.map(r => keys.map(k => {
    const v = r[k];
    if (k === 'violations' && Array.isArray(v)) return v.map(item => item.code).join(',') || '-';
    return v == null ? '-' : String(v);
  }))];
  const widths = keys.map((_, i) => Math.max(...cells.map(row => row[i]!.length)));
  return cells.map(row => row.map((v, i) => v.padEnd(widths[i]!)).join('  ').trimEnd()).join('\n');
}

async function main() {
  const { values: v, positionals } = parseArgs({
    allowPositionals: true, options: {
      help: { type: 'boolean', short: 'h' }, fixture: { type: 'boolean' },
      market: { type: 'string' }, format: { type: 'string' }, exchange: { type: 'string' },
      exchanges: { type: 'string' }, side: { type: 'string' }, price: { type: 'string' },
      qty: { type: 'string' }, notional: { type: 'string' }, contracts: { type: 'string' },
      'price-mode': { type: 'string' }, 'qty-mode': { type: 'string' }
    }
  });
  if (v.help) { console.log(help); return; }
  const [command, symbol] = positionals;
  if (positionals.length !== 2 || !symbol || !/^[\w.-]+\/[\w.-]+$/.test(symbol) || !['rules', 'round'].includes(command!)) {
    throw new Error('Expected rules or round followed by BASE/QUOTE');
  }
  const market = choice(v.market ?? 'spot', ['spot', 'perp'], '--market');
  const format = choice(v.format ?? 'table', ['table', 'json'], '--format');
  if (v.exchange !== undefined && v.exchanges !== undefined) throw new Error('Choose --exchange or --exchanges');
  const venues: readonly Exchange[] = v.exchange !== undefined ? [choice(v.exchange, exchanges, '--exchange')] :
    v.exchanges?.split(',').map(s => choice(s.trim(), exchanges, '--exchanges')) ?? exchanges;
  let order: CandidateOrder | undefined;
  let priceMode: PriceMode | undefined;
  let qtyMode: QtyMode | undefined;
  if (command === 'round') {
    const side = choice(v.side, ['buy', 'sell'], '--side');
    priceMode = choice(v['price-mode'] ?? 'conservative', ['conservative', 'aggressive', 'nearest', 'floor', 'ceil'], '--price-mode');
    qtyMode = choice(v['qty-mode'] ?? 'floor', ['nearest', 'floor', 'ceil'], '--qty-mode');
    const sizes = [v.qty, v.notional, v.contracts].filter(s => s !== undefined);
    if (sizes.length !== 1) throw new Error('Supply exactly one of --qty, --notional or --contracts');
    decimal(sizes[0], 'quantity');
    if (v.price !== undefined) decimal(v.price, 'price');
    if (v.contracts !== undefined && market !== 'perp') throw new Error('--contracts requires --market perp');
    const size = v.qty !== undefined ? { baseQty: v.qty } : v.notional !== undefined ? { quoteQty: v.notional } : { contracts: v.contracts! };
    order = { ...size, side, price: v.price };
  } else if ([v.side, v.price, v.qty, v.notional, v.contracts, v['price-mode'], v['qty-mode']].some(s => s !== undefined)) {
    throw new Error('Order options require the round command');
  }
  const results = await fetchAllInstrumentRules({ symbol, market, exchanges: venues, fixture: v.fixture });
  const rows = results.map(result => {
    if ('error' in result) { process.exitCode = 1; return { ...result }; }
    if (!order) return { ...result.rules };
    const { exchange, instrument } = result.rules;
    const preview = roundOrder(result.rules, order, { priceMode, qtyMode });
    if (!preview.valid) process.exitCode = 1;
    return { exchange, instrument, ...preview };
  });
  console.log(format === 'json' ? JSON.stringify(rows, null, 2) : table(rows));
}

main().catch(e => {
  console.error(`${e instanceof Error ? e.message : e}\nUse --help for usage.`);
  process.exitCode = 2;
});
