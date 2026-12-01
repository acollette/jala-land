/**
 * Where the judge reads each asset's price: the registry's own source, except for a dollar, which the registry values
 * at par and the judge at its market price (plan, "The judge"). A dollar with no market source here has no price, so
 * a wallet holding it has no value until one is added. Pure.
 */
import type { Asset, Price, PriceSource } from './frozen.js';

/** Chainlink's feeds on Base, each read on 2026-11-30 (description() "USDC / USD", "USDT / USD", "USDe / USD"; 8 decimals). */
const feed = (address: `0x${string}`): PriceSource => ({ kind: 'chainlink', chain: 'base', feed: address, decimals: 8 });
export const DOLLAR_MARKETS: Readonly<Record<string, PriceSource>> = {
  USDC: feed('0x7e860098F58bBFC8648a4311b374B1D669a2bc6B'),
  USDT: feed('0xf19d560eB8d2ADf07BD6D13ed03e1D11215721F9'),
  USDe: feed('0x790181e93e9F4Eedb5b864860C12e4d2CffFe73B'),
};

/** The assets the judge can ask a price for, each with the source it is read from. */
export const priceable = (assets: readonly Asset[]): Asset[] =>
  assets.flatMap((a) => (a.class !== 'usd' ? [a] : DOLLAR_MARKETS[a.key] ? [{ ...a, price: DOLLAR_MARKETS[a.key]! }] : []));

/** The prices read, and the dollars left without a market source as unknown, with the reason. */
export function withUnpriced(assets: readonly Asset[], prices: Readonly<Record<string, Price>>): Record<string, Price> {
  const out: Record<string, Price> = { ...prices };
  for (const a of assets) if (!out[a.key]) out[a.key] = { usd: null, error: `the judge knows no market price for ${a.key} and does not value a dollar at par` };
  return out;
}
