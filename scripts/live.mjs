// Explicit opt-in. Performs only the public SDK instrument reads.
import { exchanges, fetchInstrumentRules, roundOrder } from '../dist/index.js';

const symbols = {
  gate: ['BTC/USDT', 'BTC/USDT'], kucoin: ['BTC/USDT', 'BTC/USDT'],
  coinbase: ['BTC/USD', 'BTC/USDC'], kraken: ['BTC/USD', 'BTC/USD'],
  htx: ['BTC/USDT', 'BTC/USDT'], hyperliquid: ['UBTC/USDC', 'BTC/USDC']
};

for (const exchange of exchanges) {
  for (const market of ['spot', 'perp']) {
    const symbol = symbols[exchange][market === 'spot' ? 0 : 1];
    try {
      const rules = await fetchInstrumentRules({ exchange, market, symbol });
      const preview = roundOrder(rules, { side: 'buy', price: '60000.17', baseQty: '0.003456' });
      console.log(JSON.stringify({ rules, preview }));
      if (!preview.valid) process.exitCode = 1;
    } catch (e) {
      console.error(e.message);
      process.exitCode = 1;
    }
  }
}
