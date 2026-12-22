import test from 'node:test';
import assert from 'node:assert/strict';
import axios from 'axios';
import { fetchAllInstrumentRules, fetchInstrumentRules, InstrumentRulesCache } from '../dist/index.js';
import { fixtures } from '../dist/fixtures.js';

// Feed wire-format responses through the real keyless SDK methods and their
// envelope handling. Any unexpected request still runs under the socket blocker.
const cases = [
  ['gate', 'spot', 'BTC/USDT', 'BTC_USDT', '0.1', '0.00001', '1', '0.0001', '100', '5', '/spot/currency_pairs/BTC_USDT'],
  ['gate', 'perp', 'BTC/USDT', 'BTC_USDT', '0.1', '1', '0.0001', '1', '100000', null, '/futures/usdt/contracts/BTC_USDT'],
  ['kucoin', 'spot', 'BTC/USDT', 'BTC-USDT', '0.01', '0.00000001', '1', '0.00001', '100', '1', '/api/v2/symbols/BTC-USDT'],
  ['kucoin', 'perp', 'BTC/USDT', 'XBTUSDTM', '0.1', '1', '0.001', '1', '10000', null, '/api/v1/contracts/active'],
  ['coinbase', 'spot', 'BTC/USD', 'BTC-USD', '0.01', '0.00000001', '1', '0.00001', '100', '1', '/market/products/BTC-USD'],
  ['coinbase', 'perp', 'BTC/USDC', 'BTC_USDC-PERPETUAL', '0.1', '1', '0.0001', '2', null, null, '/api/v2'],
  ['kraken', 'spot', 'BTC/USD', 'XBTUSD', '0.1', '0.00000001', '1', '0.00005', null, '0.5', '/public/AssetPairs'],
  ['kraken', 'perp', 'BTC/USD', 'PF_XBTUSD', '0.5', '0.0001', '1', '0.0001', null, null, '/instruments'],
  ['htx', 'spot', 'BTC/USDT', 'btcusdt', '0.01', '0.000001', '1', null, '500', '5', '/v1/settings/common/market-symbols'],
  ['htx', 'perp', 'BTC/USDT', 'BTC-USDT', '0.1', '1', '0.001', '1', null, null, '/linear-swap-api/v1/swap_contract_info'],
  ['hyperliquid', 'spot', 'UBTC/USDC', '@142', null, '0.00001', '1', '0.00001', null, '10', '/info'],
  ['hyperliquid', 'perp', 'BTC/USDC', 'BTC', null, '0.00001', '1', '0.00001', null, '10', '/info']
];

function useAdapter(t, adapter) {
  const prior = axios.defaults.adapter;
  axios.defaults.adapter = adapter;
  t.after(() => { axios.defaults.adapter = prior; });
}

function wire(exchange, market, data) {
  switch (exchange) {
    case 'kucoin': return { code: '200000', data };
    case 'coinbase': return market === 'perp' ? { jsonrpc: '2.0', result: data } : data;
    case 'kraken': return market === 'spot' ? { error: [], result: data } : { result: 'success', instruments: data };
    case 'htx': return { status: 'ok', data };
    default: return data;
  }
}

for (const [exchange, market, symbol, instrument, priceTick, qtyStep, contractSize, minQty, maxQty, minNotional, path] of cases) {
  test(`${exchange} ${market} SDK public endpoint, units and bounds`, async t => {
    let calls = 0;
    useAdapter(t, async config => {
      calls++;
      assert.ok(config.url.split('?')[0].endsWith(path), config.url);
      assert.equal(config.headers.has('Authorization'), false);
      if (exchange === 'gate' && market === 'perp') assert.equal(config.headers.get('X-Gate-Size-Decimal'), '1');
      if (exchange === 'coinbase' && market === 'perp') assert.equal(JSON.parse(config.data).method, 'public/get_instruments');
      if (exchange === 'hyperliquid') assert.equal(JSON.parse(config.data).type, market === 'spot' ? 'spotMeta' : 'meta');
      // These SDKs return numeric ticks and multipliers in raw JSON.
      let data = JSON.stringify(wire(exchange, market, fixtures[exchange][market]));
      data = data.replace(/("(?:tickSize|price_tick|tick_size|multiplier|contract_size)":)"([\d.]+)"/g, '$1$2');
      return { data, status: 200, statusText: 'OK', headers: {}, config };
    });
    const query = { exchange, market, symbol: symbol.toLowerCase() };
    const r = await fetchInstrumentRules(query);
    assert.deepEqual(r, await fetchInstrumentRules({ ...query, fixture: true }));
    assert.equal(calls, 1);
    assert.deepEqual([r.symbol, r.instrument, r.priceTick, r.qtyStep, r.contractSize, r.minQty, r.maxQty, r.minNotional],
      [symbol, instrument, priceTick, qtyStep, contractSize, minQty, maxQty, minNotional]);
  });
}

test('invalid metadata, inactive contracts and mismatched quotes fail per venue', async () => {
  const options = { market: 'perp', symbol: 'BTC/USDT', fixture: true };
  const results = await fetchAllInstrumentRules({ ...options, exchanges: ['htx', 'coinbase'] });
  assert.equal(results[0].rules.instrument, 'BTC-USDT');
  assert.match(results[1].error, /coinbase perp BTC\/USDT/);
  const gate = fixtures.gate.perp;
  try {
    fixtures.gate.perp = { ...gate, quanto_multiplier: undefined };
    await assert.rejects(fetchInstrumentRules({ ...options, exchange: 'gate' }), /contractSize/);
    fixtures.gate.perp = { ...gate, type: 'inverse' };
    await assert.rejects(fetchInstrumentRules({ ...options, exchange: 'gate' }), /Unsupported/);
    fixtures.gate.perp = { ...gate, enable_decimal: true, order_size_min: '0.1' };
    assert.equal((await fetchInstrumentRules({ ...options, exchange: 'gate' })).qtyStep, '0.1');
  } finally { fixtures.gate.perp = gate; }
});

test('cache normalizes symbols, isolates sources and expires entries', async t => {
  let now = 100;
  t.mock.method(Date, 'now', () => now);
  const cache = new InstrumentRulesCache(5);
  const query = { exchange: 'gate', market: 'spot', symbol: 'btc/usdt', fixture: true, cache };
  const first = await fetchInstrumentRules(query);
  assert.equal(await fetchInstrumentRules({ ...query, symbol: 'BTC/USDT' }), first);
  assert.ok(Object.isFrozen(first));
  assert.equal(cache.get('live:gate:spot:BTC/USDT'), undefined);
  now += 5;
  assert.notEqual(await fetchInstrumentRules(query), first);
  await assert.rejects(fetchInstrumentRules({ ...query, symbol: 'BTC' }), /BASE\/QUOTE/);
  assert.throws(() => new InstrumentRulesCache(0), /ttlMs/);
});

test('numeric wire fields retain every digit', async t => {
  const body = '{"code":"200000","data":[{"symbol":"XBTUSDTM","baseCurrency":"XBT","quoteCurrency":"USDT","settleCurrency":"USDT","expireDate":null,"isInverse":false,"status":"Open","tickSize":0.123456789012345678901,"lotSize":1,"multiplier":1e-8,"maxOrderQty":9007199254740993}]}';
  useAdapter(t, async config => ({ data: body, status: 200, headers: {}, config }));
  const r = await fetchInstrumentRules({ exchange: 'kucoin', market: 'perp', symbol: 'BTC/USDT' });
  assert.deepEqual([r.priceTick, r.contractSize, r.maxQty], ['0.123456789012345678901', '0.00000001', '9007199254740993']);
});

test('missing mandatory bounds fail and mixed-case native tickers keep their spelling', async () => {
  const kucoin = fixtures.kucoin.spot;
  const hyper = fixtures.hyperliquid.perp;
  try {
    fixtures.kucoin.spot = { ...kucoin, minFunds: undefined };
    await assert.rejects(fetchInstrumentRules({ exchange: 'kucoin', symbol: 'BTC/USDT', market: 'spot', fixture: true }), /minFunds/);
    fixtures.hyperliquid.perp = { universe: [{ name: 'kPEPE', szDecimals: 0 }] };
    const r = await fetchInstrumentRules({ exchange: 'hyperliquid', symbol: 'kpepe/usdc', market: 'perp', fixture: true });
    assert.equal(r.instrument, 'kPEPE');
    assert.equal(r.symbol, 'KPEPE/USDC');
  } finally {
    fixtures.kucoin.spot = kucoin;
    fixtures.hyperliquid.perp = hyper;
  }
});
