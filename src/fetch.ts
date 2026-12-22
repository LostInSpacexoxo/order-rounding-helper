import { exchanges, type Exchange, type InstrumentRules, type Market } from './types.js';
import { gate } from './venues/gate.js';
import { kucoin } from './venues/kucoin.js';
import { coinbase } from './venues/coinbase.js';
import { kraken } from './venues/kraken.js';
import { htx } from './venues/htx.js';
import { hyperliquid } from './venues/hyperliquid.js';

const parsers = { gate, kucoin, coinbase, kraken, htx, hyperliquid };

export interface Lookup {
  exchange: Exchange;
  market: Market;
  symbol: string;
  fixture?: boolean;
  cache?: InstrumentRulesCache;
}

export class InstrumentRulesCache {
  readonly #entries = new Map<string, { expires: number; rules: InstrumentRules }>();
  constructor(readonly ttlMs = 60_000) {
    if (!Number.isSafeInteger(ttlMs) || ttlMs <= 0) throw new Error('ttlMs must be a positive integer');
  }
  get(key: string) {
    const entry = this.#entries.get(key);
    if (entry && entry.expires > Date.now()) return entry.rules;
    this.#entries.delete(key);
  }
  set(key: string, rules: InstrumentRules) {
    const now = Date.now();
    for (const [k, entry] of this.#entries) if (entry.expires <= now) this.#entries.delete(k);
    this.#entries.set(key, { expires: now + this.ttlMs, rules });
  }
  clear() { this.#entries.clear(); }
}

export async function fetchInstrumentRules(options: Lookup): Promise<InstrumentRules> {
  const { exchange, market, cache, fixture = false } = options;
  if (Object.keys(options).some(k => !['exchange', 'market', 'symbol', 'fixture', 'cache'].includes(k))) {
    throw new Error('Unknown lookup option');
  }
  if (!exchanges.includes(exchange)) throw new Error('Unknown exchange');
  if (market !== 'spot' && market !== 'perp') throw new Error('Unknown market');
  const symbol = options.symbol.trim().toUpperCase();
  if (!/^[A-Z0-9._-]+\/[A-Z0-9._-]+$/.test(symbol)) throw new Error('Expected symbol BASE/QUOTE');
  const [base, quote] = symbol.split('/') as [string, string];
  const key = [fixture ? 'fixture' : 'live', exchange, market, symbol].join(':');
  const cached = cache?.get(key);
  if (cached) return cached;
  const pair = { exchange, market, symbol, base, quote };
  try {
    const data = fixture ? (await import('./fixtures.js')).fixtures[exchange][market] :
      await (await import('./live.js')).loadLive(pair);
    const rules = Object.freeze(parsers[exchange](pair, data));
    cache?.set(key, rules);
    return rules;
  } catch (e) {
    const msg = e && typeof e === 'object' && 'message' in e && typeof e.message === 'string'
      ? e.message : 'Public instrument lookup failed';
    throw new Error(`${exchange} ${market} ${symbol}: ${msg}`);
  }
}

export type VenueResult = { exchange: Exchange; rules: InstrumentRules } | { exchange: Exchange; error: string };

export async function fetchAllInstrumentRules(
  { exchanges: venues = exchanges, ...options }: Omit<Lookup, 'exchange'> & { exchanges?: readonly Exchange[] }
): Promise<VenueResult[]> {
  return Promise.all(venues.map(async exchange => {
    try { return { exchange, rules: await fetchInstrumentRules({ ...options, exchange }) }; }
    catch (e) { return { exchange, error: e instanceof Error ? e.message : String(e) }; }
  }));
}
