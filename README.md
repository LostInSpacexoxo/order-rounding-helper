# order-rounding-helper

```sh
npm install order-rounding-helper
# or run directly without installing
npx order-rounding-helper rules BTC/USDT --market spot --exchanges gate,kucoin --format table --fixture
```

Or install directly from GitHub:

```sh
npm install github:LostInSpacexoxo/order-rounding-helper
```

Preview a spot or linear perpetual order against the exchange’s public instrument rules. The Node.js 20+ library and CLI return decimal strings, rounding dust and validation results. They accept no API keys, place no orders and collect no telemetry.

Build and test from source with the following commands.

```sh
git clone https://github.com/LostInSpacexoxo/order-rounding-helper.git
cd order-rounding-helper
npm ci
npm run build
npm run typecheck
npm test
```

In a source checkout, use `node dist/cli.js` in place of `npx order-rounding-helper`.

## Inspect instrument rules

This offline example compares the same BTC/USDT order book units on two venues. Remove `--fixture` to fetch current metadata.

```sh
npx order-rounding-helper rules BTC/USDT --market spot --exchanges gate,kucoin --format table --fixture
```

```text
exchange  market  symbol    base  quote  instrument  priceTick  priceSignificantFigures  qtyStep     contractSize  minQty   maxQty  minNotional  priceDecimals  qtyDecimals
gate      spot    BTC/USDT  BTC   USDT   BTC_USDT    0.1        -                        0.00001     1             0.0001   100     5            1              5
kucoin    spot    BTC/USDT  BTC   USDT   BTC-USDT    0.01       -                        0.00000001  1             0.00001  100     1            2              8
```

## Preview an order

With conservative pricing and floor sizing, this buy stays within both the limit price and the requested base quantity.

```sh
npx order-rounding-helper round BTC/USDT --exchange gate --market spot --side buy --price 60000.17 --qty 0.003456 --format json --fixture
```

```json
[
  {
    "exchange": "gate",
    "instrument": "BTC_USDT",
    "price": "60000.1",
    "baseQty": "0.00345",
    "contracts": null,
    "estimatedNotional": "207.000345",
    "priceDelta": "-0.07",
    "qtyDust": "0.000006",
    "notionalDelta": "-0.36024252",
    "valid": true,
    "violations": []
  }
]
```

Use exactly one size flag. `--qty` takes base units, `--notional` takes a quote budget, and `--contracts` takes contract counts on perps. Both commands accept `--exchange` or comma-separated `--exchanges`. With neither flag, they compare all six. Results follow the requested venue order, including per-venue errors.

```sh
npx order-rounding-helper round BTC/USDT --market perp --exchanges gate,kucoin --side sell --price 60000.17 --contracts 3 --price-mode aggressive --qty-mode nearest --format table --fixture
npx order-rounding-helper round UBTC/USDC --market spot --exchange hyperliquid --side buy --price 60000.17 --notional 250 --format json --fixture
```

Exit status is `0` for success, `1` for a venue error or invalid preview, and `2` for malformed arguments. JSON output is an array even for one exchange.

## Library

```js
import {
  fetchInstrumentRules, fetchAllInstrumentRules, InstrumentRulesCache,
  roundOrder, roundPrice, roundQuantity
} from 'order-rounding-helper';

const cache = new InstrumentRulesCache(30_000);
const request = { symbol: 'BTC/USDT', market: 'perp', cache };
const rules = await fetchInstrumentRules({ ...request, exchange: 'gate' });
const preview = roundOrder(rules, { side: 'buy', price: '60000.17', quoteQty: '250' });
if (preview.valid) console.log(preview.baseQty, preview.contracts, preview.estimatedNotional);

const price = roundPrice(rules, '60000.17', 'sell', 'conservative');
const contracts = roundQuantity(rules, '2.7', 'floor');
const venues = await fetchAllInstrumentRules({ ...request, exchanges: ['gate', 'kucoin'] });
for (const result of venues) console.log(result.exchange, result.rules ?? result.error);
```

- **Lookup.** Pass a case-insensitive `BASE/QUOTE`, market and exchange. Single lookups throw on unsupported pairs, unusable metadata or request failures. Batch lookups keep each venue’s result. Pass `fixture: true` for the bundled examples. Live and fixture cache entries are separate. Omit `cache` for a fresh read on every call.
- **Units.** `qtyStep`, `minQty`, `maxQty` and `roundQuantity` use base units on spot and contract counts on perps. `baseQty = contracts × contractSize`. Coinbase Global uses the resulting base amount in its linear order API. Spot previews return `contracts: null`. A null bound means that the adapter has no applicable value for that field.
- **Rounding.** Conservative floors buy prices and ceils sell prices. Aggressive reverses those directions. Explicit `floor`, `ceil` and `nearest` work for either side. Quantity defaults to `floor`. Both `ceil` and `nearest` can exceed a budget. Nearest rounds half steps away from zero. Quote conversion uses the rounded price.
- **Deltas.** `priceDelta` and `notionalDelta` are rounded minus requested. For a base or contract request, requested notional uses the original price. `qtyDust` is requested minus rounded base quantity. A negative value means the preview increased the size. For quote budgets the base dust is displayed to 48 significant digits. Prices, sizes and notionals retain exact decimal values. Supply decimal strings with at most 48 integer and 48 fractional digits.
- **Market previews.** Omit price for a quantity-only preview. Unknown amounts and deltas are null. A quote budget or a known minimum notional needs a price. The preview returns `PRICE_REQUIRED` until one is supplied. Notional is an estimate before fees and slippage.
- **Validation scope.** `valid` covers the normalized grid and quantity/notional bounds. The exchange can also enforce order-type-specific limits, price bands, balances, margin or trading restrictions. Malformed input, conflicting size fields and spot contract counts throw. Economic violations are returned in `violations` with a code and message.

## Markets and SDKs

This project uses the Siebly TypeScript SDKs because their typed request and response models make the public methods easy to use. The SDKs also provide request signing for authenticated clients and WebSocket reconnection for streaming applications. This package uses only the keyless HTTP metadata methods.

| Exchange | Spot / linear perp fixture | SDK |
| --- | --- | --- |
| Gate | BTC/USDT / BTC/USDT | [npm](https://www.npmjs.com/package/gateio-api) · [GitHub](https://github.com/sieblyio/gateio-api) |
| KuCoin | BTC/USDT / BTC/USDT | [npm](https://www.npmjs.com/package/kucoin-api) · [GitHub](https://github.com/sieblyio/kucoin-api) |
| Coinbase | BTC/USD / BTC/USDC | [npm](https://www.npmjs.com/package/coinbase-api) · [GitHub](https://github.com/sieblyio/coinbase-api) |
| Kraken | BTC/USD / BTC/USD | [npm](https://www.npmjs.com/package/@siebly/kraken-api) · [GitHub](https://github.com/sieblyio/kraken-api) |
| HTX | BTC/USDT / BTC/USDT | [npm](https://www.npmjs.com/package/@siebly/htx-api) · [GitHub](https://github.com/sieblyio/htx-api) |
| Hyperliquid | UBTC/USDC / BTC/USDC | [npm](https://www.npmjs.com/package/@siebly/hyperliquid-api) · [GitHub](https://github.com/sieblyio/hyperliquid-api) |

Gate reads decimal contract limits. Coinbase uses Advanced Trade spot and the Global Derivatives public JSON-RPC endpoint for linear perpetuals. Products with tiered price ticks report a lookup error. HTX uses market symbol settings and linear swap contract info. Its deprecated spot minimum-amount field is omitted. [Gate futures metadata](https://www.gate.com/docs/developers/apiv4/en/futures/) · [Coinbase Global client](https://github.com/sieblyio/coinbase-api#cbadvancedtradeglobalclient)

Hyperliquid spot pairs resolve through the token indices. Use the native spot token name, such as UBTC. Perps use the default USDC market. Prices allow five significant figures and at most `8 − szDecimals` places on spot or `6 − szDecimals` on perps. Integer prices are always allowed. The adapter applies the published minimum order value of 10 quote units. [Price and lot rules](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/tick-and-lot-size) · [Minimum order values](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/error-responses)

## Verification

`npm test` blocks network connections and exercises the SDKs with simulated HTTP responses as well as deterministic CLI fixtures. Fixture values are illustrative. `npm run test:live` separately reads public BTC-family spot and perp instruments from each exchange, previews a sample order and reports failures per market. `npm pack` builds the distributable tarball.

MIT licensed.
