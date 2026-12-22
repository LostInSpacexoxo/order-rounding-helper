import { parse } from 'lossless-json';
import type { Pair } from './venues/shared.js';

// Override the SDKs' default JSON decoding before a numeric tick or multiplier
// can pass through a JavaScript double. Small integers also serve as IDs/statuses.
const network = {
  timeout: 12_000,
  transformResponse: [(body: string) => parse(body, null, token =>
    /^-?\d{1,15}$/.test(token) ? Number(token) : token)]
};

export async function loadLive(p: Pair): Promise<unknown> {
  const spot = p.market === 'spot';
  const dash = `${p.base}-${p.quote}`;
  switch (p.exchange) {
    case 'gate': {
      const { RestClient } = await import('gateio-api');
      const client = new RestClient({}, {
        ...network,
        transformRequest: [(_body, headers) => {
          headers.set('X-Gate-Size-Decimal', '1');
          return undefined;
        }]
      });
      const instrument = `${p.base}_${p.quote}`;
      if (spot) return client.getSpotCurrencyPair({ currency_pair: instrument });
      if (p.quote !== 'USDT') throw new Error('Gate perps require USDT quote');
      return client.getFuturesContract({ settle: 'usdt', contract: instrument });
    }
    case 'kucoin': {
      const { SpotClient, FuturesClient } = await import('kucoin-api');
      if (spot) return (await new SpotClient({}, network).getSymbol({ symbol: dash })).data;
      return (await new FuturesClient({}, network).getSymbols()).data;
    }
    case 'coinbase': {
      const { CBAdvancedTradeClient, CBAdvancedTradeGlobalClient } = await import('coinbase-api');
      if (spot) return new CBAdvancedTradeClient({}, network).getPublicProduct({ product_id: dash });
      return new CBAdvancedTradeGlobalClient({}, network).getInstruments({ currency: 'any', kind: 'future', expired: false });
    }
    case 'kraken': {
      const { SpotClient, DerivativesClient } = await import('@siebly/kraken-api');
      if (spot) return (await new SpotClient({}, network).getAssetPairs()).result;
      return (await new DerivativesClient({}, network).getInstruments()).instruments;
    }
    case 'htx': {
      const { SpotClient, FuturesClient } = await import('@siebly/htx-api');
      if (spot) return (await new SpotClient({}, network).getMarketSymbolsSettings({ symbols: (p.base + p.quote).toLowerCase() })).data;
      return (await new FuturesClient({}, network).getLinearSwapContractInfo({ contract_code: dash })).data;
    }
    case 'hyperliquid': {
      const { RestClient } = await import('@siebly/hyperliquid-api');
      const client = new RestClient({}, network);
      return spot ? client.getSpotMetadata() : client.getPerpMetadata();
    }
  }
}
