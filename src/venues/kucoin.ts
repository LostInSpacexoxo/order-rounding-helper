import { match, records, requireMatch, row, rules, type Pair } from './shared.js';

export function kucoin(p: Pair, data: unknown) {
  if (p.market === 'spot') {
    const r = row(data);
    requireMatch(r.baseCurrency === p.base && r.quoteCurrency === p.quote && r.enableTrading === true);
    return rules(p, r.symbol, {
      tick: r.priceIncrement, step: r.baseIncrement, min: r.baseMinSize, max: r.baseMaxSize, notional: r.minFunds
    });
  }
  const r = match(records(data), r =>
    (r.baseCurrency === 'XBT' ? 'BTC' : r.baseCurrency) === p.base && r.quoteCurrency === p.quote &&
    r.settleCurrency === p.quote && r.expireDate === null && r.isInverse === false && r.status === 'Open');
  return rules(p, r.symbol, { tick: r.tickSize, step: r.lotSize, min: r.lotSize, max: r.maxOrderQty, contract: r.multiplier });
}
