/**
 * The old desk's book, as a starting perimeter: `pnpm mm pool seed` adds each through its adapter's on-chain check, the
 * same path as a pool pasted on the Pools page. Not a registry the desk reads at run time: the perimeter is the database.
 * The old desk's WETH/USDC and USDC/cbBTC pools are left out: no ETH or BTC against a dollar (owner 2026-11-16, scope.ts).
 */
import type { ChainKey } from './chains.js';
import type { Address } from './types.js';

export const SEED_POOLS: readonly { chain: ChainKey; protocol: string; address: Address; note: string }[] = [
  { chain: 'base', protocol: 'uniswap-v3', address: '0x7279c08a36333e12c3fc81747963264c100d66fb', note: 'EURC/USDC 0.05 %' },
  { chain: 'base', protocol: 'uniswap-v3', address: '0xd56da2b74ba826f19015e6b7dd9dae1903e85da1', note: 'USDC/USDT 0.01 %' },
  { chain: 'base', protocol: 'uniswap-v3', address: '0xedaf6ca46fb852d4ab0a2e9449d267cf03213f05', note: 'USDe/USDC 0.05 %' },
  { chain: 'base', protocol: 'uniswap-v3', address: '0x7aea2e8a3843516afa07293a10ac8e49906dabd1', note: 'WETH/cbBTC 0.05 %' },
  { chain: 'base', protocol: 'uniswap-v3', address: '0x8c7080564b5a792a33ef2fd473fba6364d5495e5', note: 'WETH/cbBTC 0.30 %' },
  // The old desk's Metric book on Robinhood Chain (owner 2026-11-12: SPCX, GOOGL, MU and QQQ against USDG, curator Carcosa).
  { chain: 'robinhood', protocol: 'metric', address: '0xa94e5130a57c48b0b2f266709634a45be7ae8171', note: 'SPCX/USDG' },
  { chain: 'robinhood', protocol: 'metric', address: '0x2eb3ec0c7e94f83af3458de5f907a9910932a6b5', note: 'GOOGL/USDG' },
  { chain: 'robinhood', protocol: 'metric', address: '0x4538681130d33cb1e3f7495f733caea3a678a299', note: 'MU/USDG' },
  { chain: 'robinhood', protocol: 'metric', address: '0x74f5f207a1038c08f9980579a50d2719bfc15774', note: 'QQQ/USDG' },
];
