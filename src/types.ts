export const exchanges = ['gate', 'kucoin', 'coinbase', 'kraken', 'htx', 'hyperliquid'] as const;
export type Exchange = typeof exchanges[number];
export type Market = 'spot' | 'perp';
export type Side = 'buy' | 'sell';
export type QtyMode = 'floor' | 'nearest' | 'ceil';
export type PriceMode = QtyMode | 'conservative' | 'aggressive';

export interface InstrumentRules {
  exchange: Exchange;
  market: Market;
  symbol: string;
  instrument: string;
  base: string;
  quote: string;
  priceTick: string | null;
  priceSignificantFigures: number | null;
  /** Base units on spot, contract counts on perp. minQty and maxQty use the same unit. */
  qtyStep: string;
  contractSize: string;
  minQty: string | null;
  maxQty: string | null;
  minNotional: string | null;
  priceDecimals: number;
  qtyDecimals: number;
}

export type CandidateOrder = { side: Side; price?: string } & (
  | { baseQty: string; quoteQty?: never; contracts?: never }
  | { baseQty?: never; quoteQty: string; contracts?: never }
  | { baseQty?: never; quoteQty?: never; contracts: string }
);

export interface RoundingPolicy {
  priceMode?: PriceMode;
  qtyMode?: QtyMode;
}

export type ViolationCode = 'BELOW_MIN_QTY' | 'ABOVE_MAX_QTY' | 'BELOW_MIN_NOTIONAL'
  | 'ZERO_AFTER_ROUNDING' | 'NON_POSITIVE_PRICE' | 'NON_POSITIVE_QUANTITY' | 'PRICE_REQUIRED';

export interface OrderPreview {
  price: string | null;
  baseQty: string | null;
  contracts: string | null;
  estimatedNotional: string | null;
  priceDelta: string | null;
  qtyDust: string | null;
  notionalDelta: string | null;
  valid: boolean;
  violations: { code: ViolationCode; message: string }[];
}
