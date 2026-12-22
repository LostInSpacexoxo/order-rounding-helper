import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchInstrumentRules, roundOrder, roundPrice, roundQuantity } from '../dist/index.js';

const gate = await fetchInstrumentRules({ exchange: 'gate', market: 'spot', symbol: 'BTC/USDT', fixture: true });
const perp = await fetchInstrumentRules({ exchange: 'gate', market: 'perp', symbol: 'BTC/USDT', fixture: true });
const grid = { ...gate, priceTick: '0.25', qtyStep: '0.05' };

test('all price policies respect non-power-of-ten ticks on both sides', () => {
  for (const [mode, buy, sell] of [
    [undefined, '1.25', '1.5'], ['conservative', '1.25', '1.5'], ['aggressive', '1.5', '1.25'],
    ['nearest', '1.5', '1.5'], ['floor', '1.25', '1.25'], ['ceil', '1.5', '1.5']
  ]) {
    assert.equal(roundPrice(grid, '1.375', 'buy', mode), buy);
    assert.equal(roundPrice(grid, '1.375', 'sell', mode), sell);
  }
  assert.equal(roundQuantity(grid, '1.575'), '1.55');
  assert.equal(roundQuantity(grid, '1.575', 'nearest'), '1.6');
  assert.equal(roundQuantity(grid, '1.551', 'ceil'), '1.6');
});

test('native contract lots convert to base and quote, with signed deltas', () => {
  const request = { side: 'sell', baseQty: '0.00029', price: '60000.117' };
  const expected = { price: '60000.2', baseQty: '0.0002', contracts: '2', estimatedNotional: '12.00004',
    priceDelta: '0.083', qtyDust: '0.00009', notionalDelta: '-5.39999393', valid: true, violations: [] };
  assert.deepEqual(roundOrder(perp, request), expected);
  assert.deepEqual(roundOrder(perp, { side: 'sell', contracts: '2.9', price: request.price }), expected);
  const ceiling = roundOrder(perp, request, { qtyMode: 'ceil' });
  assert.equal(ceiling.contracts, '3');
  assert.equal(ceiling.qtyDust, '-0.00001');
});

test('quote budgets use the rounded price, including repeating and near-integer quotients', () => {
  const r = { ...perp, qtyStep: '1', contractSize: '1', minQty: null, maxQty: null };
  const preview = roundOrder(r, { side: 'sell', quoteQty: '9', price: '3.01' });
  assert.deepEqual([preview.price, preview.baseQty, preview.estimatedNotional, preview.notionalDelta],
    ['3.1', '2', '6.2', '-2.8']);
  const below = roundOrder(r, { side: 'buy', quoteQty: '299999999999999999999.999999999999999999999999', price: '3' });
  assert.equal(below.contracts, '99999999999999999999');
  const equal = roundOrder(r, { side: 'buy', quoteQty: '300000000000000000000', price: '3' });
  assert.equal(equal.contracts, '100000000000000000000');
});

test('Hyperliquid applies both decimal caps, accepts integers and crosses powers of ten', async () => {
  const spot = await fetchInstrumentRules({ exchange: 'hyperliquid', market: 'spot', symbol: 'UBTC/USDC', fixture: true });
  const future = await fetchInstrumentRules({ exchange: 'hyperliquid', market: 'perp', symbol: 'BTC/USDC', fixture: true });
  assert.equal(spot.priceDecimals, 3);
  assert.equal(future.priceDecimals, 1);
  assert.equal(roundPrice(spot, '0.12345', 'buy'), '0.123');
  assert.equal(roundPrice(future, '0.12345', 'sell'), '0.2');
  assert.equal(roundPrice(spot, '123.456', 'buy'), '123.45');
  assert.equal(roundPrice(spot, '9.9999', 'sell'), '10');
  assert.equal(roundPrice(future, '1234567', 'buy'), '1234567');
  assert.equal(roundPrice(future, '1234567.1', 'sell'), '1234568');
});

test('validates rounded values, inclusive bounds and price-less previews', () => {
  const codes = o => roundOrder(gate, { side: 'buy', ...o }).violations.map(v => v.code);
  assert.deepEqual(codes({ price: '50000', baseQty: '0.0001' }), []);
  assert.deepEqual(codes({ price: '49999.99', baseQty: '0.0001' }), ['BELOW_MIN_NOTIONAL']);
  assert.deepEqual(codes({ price: '50000', baseQty: '0.000009' }),
    ['ZERO_AFTER_ROUNDING', 'BELOW_MIN_QTY', 'BELOW_MIN_NOTIONAL']);
  assert.deepEqual(codes({ price: '1', baseQty: '100.00001' }), ['ABOVE_MAX_QTY']);
  assert.deepEqual(codes({ price: '0.09', baseQty: '1' }), ['NON_POSITIVE_PRICE']);
  assert.ok(codes({ price: '-1', baseQty: '1' }).includes('NON_POSITIVE_PRICE'));
  assert.ok(codes({ price: '1', baseQty: '-1' }).includes('NON_POSITIVE_QUANTITY'));
  assert.deepEqual(codes({ baseQty: '1' }), ['PRICE_REQUIRED']);
  const missing = roundOrder(perp, { side: 'buy', quoteQty: '10' });
  assert.equal(missing.baseQty, null);
  assert.equal(missing.valid, false);
  const market = roundOrder(perp, { side: 'buy', contracts: '1' });
  assert.deepEqual([market.price, market.estimatedNotional, market.valid], [null, null, true]);
});

test('rejects malformed, ambiguous or out-of-range inputs', () => {
  for (const order of [{}, { baseQty: '1', quoteQty: '2' }, { contracts: '1' }, { baseQty: 0.1 },
    { baseQty: 'NaN' }, { baseQty: '1e100000' }, { baseQty: '1e-10000000000000000000' },
    { baseQty: '1', price: '' }, { baseQty: '1', side: 'hold' }]) {
    assert.throws(() => roundOrder(gate, { side: 'buy', ...order }));
  }
});
