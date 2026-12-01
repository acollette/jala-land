/**
 * The bridge routes the desk can use: one entry a route, both ways, moving each chain's cash (chains.ts `cash`). To add
 * a route: one line in BRIDGE_ROUTES (and, for a bridge new to a chain, its contract below). A bridge's code
 * (packages/bridges/src/<id>/) reads only its own contracts; nothing else reads them by the bridge's name.
 *
 * Across's SpokePools, carried from Caravel and the old desk and re-read on-chain 2026-11-13 on the registry's public
 * endpoints: each answers chainId() with its own chain (8453, 42161, 4663), pausedDeposits() false,
 * depositQuoteTimeBuffer() 3,600 s, fillDeadlineBuffer() 21,600 s; Across's own quote API names the same three addresses
 * (spokePoolAddress, destinationSpokePoolAddress). Ethereum's, from Across's deployments, read 2026-11-24 the same way: chainId()
 * 1, pausedDeposits() false.
 */
import type { ChainKey } from './chains.js';
import type { Address } from './types.js';

export interface BridgeRouteFact { bridge: string; between: readonly [ChainKey, ChainKey] }

export const BRIDGE_ROUTES: readonly BridgeRouteFact[] = [
  { bridge: 'across', between: ['base', 'robinhood'] },
  { bridge: 'across', between: ['base', 'arbitrum'] },
  { bridge: 'across', between: ['base', 'ethereum'] },
];

export const ACROSS: { api: string; spokePool: Partial<Record<ChainKey, Address>> } = {
  api: 'https://app.across.to/api',
  spokePool: {
    base: '0x09aea4b2242abC8bb4BB78D537A67a245A7bEC64',
    arbitrum: '0xe35e9842fceaCA96570B734083f4a58e8F7C5f2A',
    robinhood: '0xD29C85F15DF544bA632C9E25829fd29d767d7978',
    ethereum: '0x5c7BCd6E7De5423a257D81B442095A1a6ced35C5',
  },
};

/**
 * Hyperliquid's bridge on Arbitrum: a USDC transfer to it credits the sender's account. Carried from Caravel; re-read
 * on-chain 2026-11-13: 38 kB of code, usdcToken() = Arbitrum's native USDC (assets.ts).
 */
export const HYPERLIQUID_FUNDING: { chain: ChainKey; asset: string; bridge: Address; cctp: HyperliquidCctp } = {
  chain: 'arbitrum', asset: 'USDC', bridge: '0x2Df1c51E09aECF9cacB7bc98cB1742757f163dF7',
  cctp: {
    tokenMessenger: '0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d', domain: 19,
    forwarder: '0xb21D281DEdb17AE5B501F6AA8256fe38C4e45757', hook: 'cctp-forward', coreSender: '0x6b9e773128f453f5c2c60935ee2de2cbc5390a24',
  },
};

/**
 * Hyperliquid's other way in, the one its own app uses: Circle's CCTP burns the USDC on Arbitrum towards HyperEVM
 * (`domain`), minted to Hyperliquid's forwarder there, which credits the HyperCore account named in the burn's hook data
 * (`hook` then the account); the venue's ledger then shows a `send` from `coreSender`. What a deposit costs is the
 * burn's own maxFee. Read on-chain 2026-11-16 from the desk wallet's two deposits made in Hyperliquid's app
 * (Arbitrum 0xda015b03… and 0x9ee36d63…: DepositForBurn from Circle's TokenMessengerV2, maxFee 0.20 USDC, credited the
 * amount less 0.20 to the cent on the venue's ledger, both from the same `coreSender`).
 */
export interface HyperliquidCctp { tokenMessenger: Address; domain: number; forwarder: Address; hook: string; coreSender: Address }
