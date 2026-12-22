import type { Decimal } from 'decimal.js';
import { D, decimal } from './decimal.js';
import type { CandidateOrder, InstrumentRules, OrderPreview, PriceMode, QtyMode, RoundingPolicy, Side } from './types.js';

function mode(value: QtyMode): Decimal.Rounding {
  switch (value) {
    case 'floor': return D.ROUND_FLOOR;
    case 'ceil': return D.ROUND_CEIL;
    case 'nearest': return D.ROUND_HALF_UP;
    default: throw new Error('Unsupported rounding mode');
  }
}

function positive(value: unknown, field: string) {
  const n = decimal(value, field);
  if (n.lte(0)) throw new Error(`${field} must be positive`);
  return n;
}

function checkSide(side: Side) {
  if (side !== 'buy' && side !== 'sell') throw new Error('side must be buy or sell');
}

export function roundPrice(rules: InstrumentRules, price: string, side: Side, priceMode: PriceMode = 'conservative'): string {
  checkSide(side);
  const p = decimal(price, 'price');
  let direction: QtyMode;
  if (priceMode === 'conservative') direction = side === 'buy' ? 'floor' : 'ceil';
  else if (priceMode === 'aggressive') direction = side === 'buy' ? 'ceil' : 'floor';
  else direction = priceMode;

  if (rules.priceTick !== null) {
    const tick = positive(rules.priceTick, 'priceTick');
    return p.toNearest(tick, mode(direction)).toFixed();
  }
  if (rules.priceSignificantFigures === null) throw new Error('Missing price grid');
  // Integer prices are always admissible on Hyperliquid, even above five figures.
  const places = Math.max(0, Math.min(rules.priceDecimals, rules.priceSignificantFigures - 1 - p.e));
  return p.toDecimalPlaces(places, mode(direction)).toFixed();
}

/** Snap a native quantity (base units on spot or contract count on perp). */
export function roundQuantity(rules: InstrumentRules, quantity: string, qtyMode: QtyMode = 'floor'): string {
  return decimal(quantity, 'quantity').toNearest(positive(rules.qtyStep, 'qtyStep'), mode(qtyMode)).toFixed();
}

export function roundOrder(rules: InstrumentRules, order: CandidateOrder, policy: RoundingPolicy = {}): OrderPreview {
  checkSide(order.side);
  const qtyRounding = mode(policy.qtyMode ?? 'floor');
  const units = [order.baseQty, order.quoteQty, order.contracts].filter(v => v !== undefined);
  if (units.length !== 1) throw new Error('Supply exactly one of baseQty, quoteQty or contracts');
  if (order.contracts !== undefined && rules.market !== 'perp') throw new Error('contracts requires a perp market');
  const input = decimal(units[0], 'quantity');
  const violations: OrderPreview['violations'] = [];
  const originalPrice = order.price === undefined ? null : decimal(order.price, 'price');
  const price = order.price === undefined ? null : new D(roundPrice(rules, order.price, order.side, policy.priceMode));
  if (price && (price.lte(0) || originalPrice!.lte(0))) {
    violations.push({ code: 'NON_POSITIVE_PRICE', message: 'Price must remain positive after rounding.' });
  }
  if (input.lte(0)) violations.push({ code: 'NON_POSITIVE_QUANTITY', message: 'Requested size must be positive.' });
  if (!price && (order.quoteQty !== undefined || rules.minNotional !== null)) {
    violations.push({ code: 'PRICE_REQUIRED', message: 'A price is required for quote conversion or minimum notional validation.' });
  }
  const contract = positive(rules.contractSize, 'contractSize');
  const step = positive(rules.qtyStep, 'qtyStep');
  const baseStep = contract.times(step);
  const requestedBase = order.contracts !== undefined ? input.times(contract) : input;
  let native: Decimal | null = null;
  let dust: Decimal | null = null;
  if (order.quoteQty === undefined || price?.gt(0)) {
    const budget = order.quoteQty !== undefined;
    const costPerStep = budget ? baseStep.times(price!) : baseStep;
    const lots = requestedBase.div(costPerStep).toDecimalPlaces(0, qtyRounding);
    native = lots.times(step);
    const base = native.times(contract);
    dust = budget ? input.minus(base.times(price!)).div(price!).toSignificantDigits(48) : requestedBase.minus(base);
    if (native.isZero()) violations.push({ code: 'ZERO_AFTER_ROUNDING', message: 'Quantity rounds to zero.' });
    if (rules.minQty !== null && native.lt(rules.minQty)) violations.push({ code: 'BELOW_MIN_QTY', message: `Quantity below ${rules.minQty}.` });
    if (rules.maxQty !== null && native.gt(rules.maxQty)) violations.push({ code: 'ABOVE_MAX_QTY', message: `Quantity above ${rules.maxQty}.` });
  }
  const base = native?.times(contract);
  const notional = price?.gt(0) ? base?.times(price) : undefined;
  if (notional && rules.minNotional !== null && notional.lt(rules.minNotional)) {
    violations.push({ code: 'BELOW_MIN_NOTIONAL', message: `Notional below ${rules.minNotional}.` });
  }
  const target = order.quoteQty !== undefined ? input : originalPrice?.times(requestedBase);
  return {
    price: price?.toFixed() ?? null, baseQty: base?.toFixed() ?? null,
    contracts: rules.market === 'perp' ? native?.toFixed() ?? null : null,
    estimatedNotional: notional?.toFixed() ?? null, priceDelta: price?.minus(originalPrice!).toFixed() ?? null,
    qtyDust: dust?.toFixed() ?? null, notionalDelta: target && notional ? notional.minus(target).toFixed() : null,
    valid: violations.length === 0, violations
  };
}
