/**
 * The assets the desk knows. To add one: one entry here (and a logo in packages/ui/src/logos). An asset says where it
 * lives, how it is priced, whether and where it is hedged, and through which pool the desk swaps into it.
 *
 * Addresses carried from the old desk (fx-mm packages/core addresses.ts, vol.ts, perimeter.ts), where each was verified
 * on-chain; the Uniswap v3 adapter re-reads symbol and decimals whenever a pool is added.
 */
import type { ChainKey } from './chains.js';
import type { Address } from './types.js';

/** usd: a dollar stablecoin, valued at par. fx: a non-dollar stablecoin. volatile: everything else. */
export type AssetClass = 'usd' | 'fx' | 'volatile';

export type PriceSource =
  /** One dollar. */
  | { kind: 'par' }
  /**
   * A Chainlink AggregatorV3 feed quoted in USD. `token`: the feed quotes one of the asset's tokens on `chain` (Coinbase's
   * tokenized stocks), which stands for uiMultiplier() of the asset (ERC-8056): the asset's price is the feed's ÷ that.
   */
  | { kind: 'chainlink'; chain: ChainKey; feed: Address; decimals: number; token?: true }
  /**
   * Hyperliquid's mid of a perp (the market the hedge trades), on its dex ("xyz:SPCX": the xyz dex). `times`: the asset is
   * priced as that many units of the market (a proxy: an ETF priced on its index perp at a pinned ratio); default 1.
   */
  | { kind: 'hyperliquid'; coin: string; times?: number };

/**
 * What a proxy token runs, pinned (owner 2026-11-10, the old desk's Metric guard "the tokens' implementations pinned"): an
 * entry into a pool holding the token is refused while it runs anything else. `eip1967`: the implementation in the
 * proxy's EIP-1967 slot; `beacon`: the beacon in the proxy's EIP-1967 beacon slot and that beacon's implementation().
 */
export type TokenCode =
  | { proxy: 'eip1967'; implementation: Address }
  | { proxy: 'beacon'; beacon: Address; implementation: Address };

/** An asset's token on one chain, and what its issuer controls of it (facts of the token, read on-chain where they are used). */
export interface AssetToken {
  address: Address;
  decimals: number;
  code?: TokenCode;
  /**
   * ERC-8056: one token stands for uiMultiplier() ÷ 1e18 of the asset (a stock token's reinvested dividends, a split), read
   * on-chain where the hedge's units are decided (@mm/chain issuer.ts). Absent: one token is one unit of the asset.
   */
  scaled?: 'erc8056';
  /**
   * B20 (Base's native token standard): the issuer's transfer policies may block an address, and its pause stops every
   * transfer. A plan using a pool that holds the token checks the wallet, the pool and the protocol's contracts against
   * them (@mm/chain issuer.ts; the chain's `b20PolicyRegistry`).
   */
  policy?: 'b20';
}

export interface Asset {
  key: string;
  symbol: string;
  class: AssetClass;
  /** A non-dollar stablecoin's currency (class `fx`), by its ISO code. */
  currency?: 'EUR';
  /** ETH or BTC: the perimeter's rule keeps such an asset out of a pool against a dollar (scope.ts, owner 2026-11-16). */
  major?: boolean;
  /** A real-world asset: 'stock', a tokenized share whose market opens and closes. For the pages' tags only: no rule reads it. */
  rwa?: 'stock';
  tokens: Partial<Record<ChainKey, AssetToken>>;
  price: PriceSource;
  /**
   * A second price of the asset, from a source independent of `price` and of the hedge's venue (owner 2026-11-25): the bot
   * compares the two in the US regular session and alerts when they are apart (markets/bot pricecheck.ts). Absent: unchecked.
   */
  check?: PriceSource;
  /** The market whose candles give an unhedged asset's price history (the scores' volatility). Hedged assets use `hedge`. */
  mark?: { venue: string; market: string };
  /**
   * Where its delta is hedged. Absent: never hedged. `unitsPerToken`: the units of the market one whole token is hedged by
   * (default 1); a proxy hedge (an ETF on its index perp, dollar for dollar) is the pinned ratio of their prices.
   */
  hedge?: { venue: string; market: string; unitsPerToken?: number };
  /** The pool an entry swaps through to reach this asset from the chain's cash, per chain. */
  swap?: Partial<Record<ChainKey, { protocol: string; pool: Address }>>;
  /**
   * The stock's splits, oldest first: after `afterMs` its market's price is 1/`ratio` of what it was, and each of its
   * tokens stands for `ratio` times as many shares (uiMultiplier()), the token's value unchanged. The price history is
   * read on the share the tokens first stood for (shareFactor).
   */
  splits?: readonly { afterMs: number; ratio: number }[];
}


/**
 * The stock tokens' code: the beacon in every one's EIP-1967 beacon slot (also embedded in their 283-byte proxy) and its
 * implementation(), read 2026-11-15 (the old desk's pins of 2026-11-10, unchanged).
 */
const STOCK_CODE: TokenCode = { proxy: 'beacon', beacon: '0xe10b6f6B275de231345c20D14Ab812db62151b00', implementation: '0xb35490d6f9163DE4F80d88dc75c3516eb64C5aE2' };
/**
 * The proxy ratios (owner 2026-11-10: QQQ and SPY hedged dollar for dollar on the index perps): the ETF's price per share
 * over its index perp's mark, pinned by the old desk on 2026-11-11 (median of five samples, US market closed). Read again
 * 2026-11-15 (market closed): QQQ 0.024327 (+0.2 bp), SPY 0.099779 (+6.6 bp). The ETF is priced as the index × the ratio,
 * so a pool off that price by more than the pre-sign limit (PLAN_RULES) refuses an entry: the old desk's band on the
 * ratio, held by the planner's own price check.
 */
const QQQ_PER_XYZ100 = 0.0243267207, SPY_PER_SP500 = 0.0997133989;

/**
 * A tokenized stock: one asset, its token on each chain where the desk holds it, priced and hedged on its perp on
 * Hyperliquid's xyz dex or, for an ETF with none, on its index perp at a pinned ratio (`proxy`). Each token stands for
 * uiMultiplier() shares (ERC-8056). Robinhood Chain: Robinhood's token (a beacon proxy, STOCK_CODE) swapped through its
 * Metric pool against USDG. Base: Coinbase's B20 token (8 decimals, its issuer's transfer policy), swapped through its
 * Aero pool against USDC where the owner has named one (`basePool`). Checked (`check`) against Chainlink's feed of the
 * Base token where Chainlink has one (`baseFeed`).
 */
function stock(symbol: string, o: { robinhood?: { address: Address; pool: Address }; base?: Address; basePool?: Address; baseFeed?: Address; proxy?: { market: string; ratio: number }; splits?: Asset['splits'] }): Asset {
  const market = o.proxy?.market ?? `xyz:${symbol}`, times = o.proxy ? { times: o.proxy.ratio } : {}, units = o.proxy ? { unitsPerToken: o.proxy.ratio } : {};
  return {
    key: symbol, symbol, class: 'volatile', rwa: 'stock', price: { kind: 'hyperliquid', coin: market, ...times },
    ...(o.baseFeed ? { check: baseFeed(o.baseFeed, 8, true) } : {}),
    tokens: {
      ...(o.robinhood ? { robinhood: { address: o.robinhood.address, decimals: 18, code: STOCK_CODE, scaled: 'erc8056' } } : {}),
      ...(o.base ? { base: { address: o.base, decimals: 8, scaled: 'erc8056', policy: 'b20' } } : {}),
    },
    hedge: { venue: 'hyperliquid', market, ...units },
    swap: {
      ...(o.robinhood ? { robinhood: { protocol: 'metric', pool: o.robinhood.pool } } : {}),
      ...(o.basePool ? { base: { protocol: 'aero', pool: o.basePool } } : {}),
    },
    ...(o.splits ? { splits: o.splits } : {}),
  };
}

/** A crypto asset on Base: priced, as cbBTC, at the mid of the market it is hedged on; checked against `check` where given. */
function crypto(key: string, address: Address, decimals: number, market: string, issuer: Pick<AssetToken, 'scaled' | 'policy'> = {}, check?: PriceSource): Asset {
  return { key, symbol: key, class: 'volatile', price: { kind: 'hyperliquid', coin: market }, ...(check ? { check } : {}), tokens: { base: { address, decimals, ...issuer } }, hedge: { venue: 'hyperliquid', market } };
}

/**
 * A Chainlink feed on Base quoted in USD (`token`: of one Base token). The feeds the desk's prices are checked against
 * (owner 2026-11-25), from Chainlink's directory of Base feeds and each one's description() read on Base the same day:
 * BTC / USD, LINK, HYPE, ZRO, AERO, ZEC (18 decimals) and MORPHO (0.5 % deviation, 24 h heartbeat; BTC 0.1 %), and
 * Coinbase's feeds of its tokenized stocks ("Coinbase NVDA": the price of one Base token, US equities 24/5, 0.5 %
 * deviation, 24 h heartbeat). None yet for MU, PLTR, NFLX and the other Base stocks.
 */
function baseFeed(feed: Address, decimals = 8, token?: true): PriceSource {
  return { kind: 'chainlink', chain: 'base', feed, decimals, ...(token ? { token } : {}) };
}
/** Coinbase's wrapped tokens on Base are B20 tokens (each answers uiMultiplier(), 1.0 on 2026-11-16). */
const COINBASE_B20: Pick<AssetToken, 'scaled' | 'policy'> = { scaled: 'erc8056', policy: 'b20' };
/** HYPE / USD on Base: both HYPEs' check. */
const HYPE_USD = baseFeed('0xEdB56c5DE751eD3182DDa337f7d9ab33cf091DcA');

export const ASSETS = {
  USDC: {
    key: 'USDC', symbol: 'USDC', class: 'usd', price: { kind: 'par' },
    tokens: {
      base: { address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', decimals: 6 },
      arbitrum: { address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', decimals: 6 },
      ethereum: { address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', decimals: 6 },
    },
  },
  USDT: {
    key: 'USDT', symbol: 'USDT', class: 'usd', price: { kind: 'par' },
    // On Ethereum (2026-11-25): what Morpho's PT-reUSD market lends, the cheaper of its two (8.3 % against USDC's 9.3 %).
    tokens: { base: { address: '0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2', decimals: 6 }, ethereum: { address: '0xdAC17F958D2ee523a2206206994597C13D831ec7', decimals: 6 } },
    swap: { base: { protocol: 'uniswap-v3', pool: '0xd56da2b74ba826f19015e6b7dd9dae1903e85da1' } },
  },
  // Robinhood Chain's cash (Paxos's Global Dollar), at par (owner 2026-11-10). symbol() "USDG", decimals() 6, re-read
  // on-chain 2026-11-13 and 2026-11-15. An EIP-1967 proxy with no admin slot: its implementation (pinned, 18,644 bytes of
  // code) read in the implementation slot 2026-11-15, the same as the old desk's of 2026-11-10. On Ethereum (2026-11-24,
  // the asset of Pendle's USDG market's SY): symbol() "USDG", decimals() 6, an EIP-1967 proxy with no admin slot whose
  // implementation has the same 18,644 bytes.
  USDG: {
    key: 'USDG', symbol: 'USDG', class: 'usd', price: { kind: 'par' },
    tokens: {
      robinhood: { address: '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168', decimals: 6, code: { proxy: 'eip1967', implementation: '0x68184C449E1a8f34fA18d289737129FD27B66f8F' } },
      ethereum: { address: '0xe343167631d89B6Ffc58B88d6b7fB0228795491D', decimals: 6, code: { proxy: 'eip1967', implementation: '0xFACd5ff359aDf87822374275699Dd518aAf9a65F' } },
    },
  },
  // Re's reUSD (owner 2026-11-25, the first looped PT): the senior token of Re, a reinsurance protocol, whose worth in
  // dollars rises with its yield (1.1158 on 2026-11-25, read in Pendle's SY). symbol() "reUSD", decimals() 18, name() "Re
  // Protocol Deposit Token". Only ever held inside a loop's transaction and as the few dollars it gives back: valued at
  // par like every dollar (owner 2026-11-22, "keep par for now"), so under its worth, never over.
  reUSD: {
    key: 'reUSD', symbol: 'reUSD', class: 'usd', price: { kind: 'par' },
    tokens: { ethereum: { address: '0x5086bf358635B81D8C47C66d1C8b9E567Db70c72', decimals: 18 } },
  },
  USDe: {
    key: 'USDe', symbol: 'USDe', class: 'usd', price: { kind: 'par' },
    tokens: { base: { address: '0x5d3a1ff2b6bab83b63cd9ad0787074081a52ef34', decimals: 18 } },
    swap: { base: { protocol: 'uniswap-v3', pool: '0xedaf6ca46fb852d4ab0a2e9449d267cf03213f05' } },
  },
  EURC: {
    key: 'EURC', symbol: 'EURC', class: 'fx', currency: 'EUR', mark: { venue: 'hyperliquid', market: 'xyz:EUR' },
    price: { kind: 'chainlink', chain: 'base', feed: '0xc91D87E81faB8f93699ECf7Ee9B44D11e1D53F0F', decimals: 8 }, check: { kind: 'hyperliquid', coin: 'xyz:EUR' },
    tokens: { base: { address: '0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42', decimals: 6 } },
    swap: { base: { protocol: 'uniswap-v3', pool: '0x7279c08a36333e12c3fc81747963264c100d66fb' } },
  },
  WETH: {
    key: 'WETH', symbol: 'WETH', class: 'volatile', major: true,
    price: { kind: 'chainlink', chain: 'base', feed: '0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70', decimals: 8 }, check: { kind: 'hyperliquid', coin: 'ETH' },
    tokens: { base: { address: '0x4200000000000000000000000000000000000006', decimals: 18 } },
    hedge: { venue: 'hyperliquid', market: 'ETH' },
    swap: { base: { protocol: 'uniswap-v3', pool: '0xd0b53d9277642d899df5c87a3966a349a798f224' } },
  },
  cbBTC: {
    key: 'cbBTC', symbol: 'cbBTC', class: 'volatile', major: true, price: { kind: 'hyperliquid', coin: 'BTC' }, check: baseFeed('0x64c911996D3c6aC71f9b455B1E8E7266BcbD848F'),
    tokens: { base: { address: '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf', decimals: 8 } },
    hedge: { venue: 'hyperliquid', market: 'BTC' },
    swap: { base: { protocol: 'uniswap-v3', pool: '0xfbb6eed8e7aa03b138556eedaf5d271a5e1e43ef' } },
  },
  // ---- Crypto on Base (owner 2026-11-16, "Aero and the perimeter": each pairs on Aero with WETH or USDC) ----
  // Each address re-read on Base 2026-11-16 (block ≈ 58,300,000; symbol() and decimals() as below) and its hedge market
  // read on Hyperliquid the same day (metaAndAssetCtxs): MORPHO 5× at most, ZRO 5×, LINK 10×, HYPE 10×, ZEC 10× on the
  // main dex; DRV 5×, isolated only, on the `para` HIP-3 dex (about $160k a day: thin; owner: "Keep, small sizes").
  // HYPE is Wormhole's bridged HYPE (its minter() an NTT manager; CoinGecko "wormhole-bridged-hype"); cbHYPE and cbZEC
  // are Coinbase's B20 wrappers. Both HYPEs hedge on the one HYPE perp, which nets them in one short.
  MORPHO: crypto('MORPHO', '0xBAa5CC21fd487B8Fcc2F632f3F4E8D37262a0842', 18, 'MORPHO', {}, baseFeed('0xe95e258bb6615d47515Fc849f8542dA651f12bF6')),
  ZRO: crypto('ZRO', '0x6985884C4392D348587B19cb9eAAf157F13271cd', 18, 'ZRO', {}, baseFeed('0xdc31a4CCfCA039BeC6222e20BE7770E12581bfEB')),
  LINK: crypto('LINK', '0x88Fb150BDc53A65fe94Dea0c9BA0a6dAf8C6e196', 18, 'LINK', {}, baseFeed('0x17CAb8FE31E32f08326e5E27412894e49B0f9D65')),
  DRV: crypto('DRV', '0x9d0E8f5b25384C7310CB8C6aE32C8fbeb645d083', 18, 'para:DRV'),
  HYPE: crypto('HYPE', '0x15D0e0c55a3E7eE67152aD7E89acf164253Ff68d', 18, 'HYPE', {}, HYPE_USD),
  cbHYPE: crypto('cbHYPE', '0xB200000000000000000000451d033a5000cb479e', 18, 'HYPE', COINBASE_B20, HYPE_USD),
  cbZEC: crypto('cbZEC', '0xB2000000000000000000008501b13360000cb2EC', 8, 'ZEC', COINBASE_B20, baseFeed('0x69e5BC4988a9AF30Ec827C5609c0D41028446ec0', 18)),
  // AERO, the new Aero's token (never legacy Aerodrome's): what a position staked in an Aero gauge earns. NEVER HEDGED
  // (owner 2026-11-16, the old desk's "sell often, no hedge"): it has no `hedge`, so no pool holding it is in the
  // perimeter and the bot never counts it; the rewards are sold for cash when claimed. symbol() "AERO", decimals() 18,
  // re-read on Base 2026-11-18 (a claim mints it to the staker: the gauge's xAERO receipt is burnt in the same call).
  // Priced and marked (the scores value the rewards hour by hour) at Hyperliquid's AERO perp, main dex, 3× at most: its
  // mid 0.434745 against 0.43475 in the token's Aero AERO/USDC pools on 2026-11-18. Sold through Aero's AERO/USDC CL100
  // (about $440k; a 1,000 AERO sale 4.7 bp all in, 10,000 15 bp): deeper for a claim's size than the CL200 pool (about
  // $2.5M, but a 1.05 % fee: 40 bp on any size), quoted on the live chain 2026-11-18.
  AERO: {
    key: 'AERO', symbol: 'AERO', class: 'volatile', price: { kind: 'hyperliquid', coin: 'AERO' }, check: baseFeed('0x4EC5970fC728C5f65ba413992CD5fF6FD70fcfF0'), mark: { venue: 'hyperliquid', market: 'AERO' },
    tokens: { base: { address: '0x3f5bF3EdAc59d650D8fDf9657a71F2f904A3a4Ee', decimals: 18 } },
    swap: { base: { protocol: 'aero', pool: '0x422dF9aa896e883c9CDcBad309C0785b7364A1cF' } },
  },
  // ---- Tokenized stocks ----
  // Robinhood Chain: Robinhood Stock Tokens (ERC-8056), each quoted against USDG in a Metric pool. Carried from the old
  // desk (fx-mm packages/core metric-pools.ts, 2026-11-10/12) and re-read on-chain 2026-11-15 (symbol() and decimals() 18;
  // their pools' getImmutables() name them token0): every one is an OpenZeppelin beacon proxy of one beacon (STOCK_CODE).
  // Priced and hedged on Hyperliquid's xyz dex, the old desk's hedge markets (owner 2026-11-10): the stock's own perp, or
  // for an ETF with none (QQQ, SPY) its index perp dollar for dollar at a pinned ratio. Their xyz markets read 2026-11-15
  // (metaAndAssetCtxs, dex xyz): SPCX 20×, GOOGL 20×, MU 10×, META 20×, NVDA 20×, TSLA 20×, AAPL 20×, XYZ100 30×, SP500
  // 50× at most. uiMultiplier() read 2026-11-16: NVDA 1.000775, AAPL 1.001091, SPY 1.001718, SPCX 1.
  // Base: Coinbase's tokenized stocks (B20, issuer Coinbase Onchain SPV; owner 2026-11-16 "Accept, with a check"): those
  // with a new-Aero pool above $50k TVL and a Hyperliquid market (the research of 2026-11-16, Base block 58,288,485,
  // against Coinbase's own list of its tokens). Each address re-read on Base 2026-11-16: symbol() the stock's with a
  // "c" (NVDAc), decimals() 8, uiMultiplier() 1 to 1.000538 (NVDAc), the transfer policy 5 on all three slots, transfers
  // not paused. Each market read live the same day on Hyperliquid (all 10× at most unless said; isolated only where
  // marked †): AMZN 20×, SNDK, GOOGL 20×, NVDA, SPCX 20×, META 20×, MSTR†, MU, TSLA 20×, AAPL 20×, MSFT 20×, PLTR†, AMD†,
  // NFLX†, ORCL†, HIMS†, CRCL, AVGO†, TTWO†, INTC, BE†, MRNA†, MRVL†, LLY†, LITE†, AAOI†, WDC†, HOOD†, SKHY. TTWO trades on
  // xyz (about $1.9M a day) and on para (about $0.5M a day): xyz, as every other stock. SKHYc (SK hynix, ISIN
  // US78392B2060) is matched to xyz:SKHY by price only (its Aero pool 124.36 against the perp's 124.43 on 2026-11-16;
  // xyz:SKHX, 833, is another line of the same company).
  // Base routes (owner 2026-11-18: "All of these i would like: SNDK, AMZN, GOOGL, NVDA, SPCX, META"): each stock's Aero
  // USDC CL10 pool, its deepest USDC venue by far, read at Base block 59,089,912 (Aero: SNDK $1.58M, AMZN $1.81M, GOOGL
  // $1.53M, NVDA $1.79M, SPCX $0.98M, META $0.71M; the factories' other USDC pools, Aero's other tick spacings and
  // Uniswap v3's tiers, $44k at most); the wallet, the pool, Aero's router and position manager authorized by each issuer.
  SPCX: stock('SPCX', { robinhood: { address: '0x4a0E65A3EcceC6dBe60AE065F2e7bb85Fae35eEa', pool: '0xA94E5130a57c48B0b2F266709634A45bE7ae8171' }, base: '0xb2000000000000000000007b9fcbd005511aCBd5', baseFeed: '0x6A634B235903C4ad6376892180d6fF8612e3Fa68', basePool: '0x880db7dda4407d99508574e680d067d1164b3cfe' }),
  GOOGL: stock('GOOGL', { robinhood: { address: '0x2e0847E8910a9732eB3fb1bb4b70a580ADAD4FE3', pool: '0x2eB3eC0c7e94F83aF3458dE5f907a9910932A6B5' }, base: '0xb2000000000000000000002D0BA3164cc74f58B7', baseFeed: '0x5bF49E0ffA937CE2FfF033c739aD7C634c4D34F2', basePool: '0x16c70f04c3080a127486cdf5a4c33c066bbf47c3' }),
  MU: stock('MU', { robinhood: { address: '0xfF080c8ce2E5feadaCa0Da81314Ae59D232d4afD', pool: '0x4538681130D33CB1E3F7495F733CaEa3a678A299' }, base: '0xb200000000000000000000Fd2f87532B90095211' }),
  QQQ: stock('QQQ', { robinhood: { address: '0xD5f3879160bc7c32ebb4dC785F8a4F505888de68', pool: '0x74f5f207a1038C08F9980579a50D2719bfC15774' }, proxy: { market: 'xyz:XYZ100', ratio: QQQ_PER_XYZ100 } }),
  META: stock('META', { robinhood: { address: '0xc0D6457C16Cc70d6790Dd43521C899C87ce02f35', pool: '0x90CABdA18279BBB3D935989aF807b08B0e8CeC61' }, base: '0xb2000000000000000000008bC8786B856E61707C', baseFeed: '0x6526aE6797A76123638b863AeE4dD27Ba4E4b27D', basePool: '0xd072410fa13d242e1d53721bcf7af02e3455dc96' }),
  NVDA: stock('NVDA', { robinhood: { address: '0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC', pool: '0xBc6426CdBCE142dfbff33303dc0923509f61eedc' }, base: '0xb20000000000000000000078ee7ce2fE4908108C', baseFeed: '0x04689a41629776563E6822F76f2e57D148d28513', basePool: '0xf668e21993f0acd7ab00bb1cfbaed0df28a3c8ec' }),
  TSLA: stock('TSLA', { robinhood: { address: '0x322F0929c4625eD5bAd873c95208D54E1c003b2d', pool: '0x99932C7660dD58cf19f0e82e97F288d88d033480' }, base: '0xb2000000000000000000001e800a7f5189430cD0', baseFeed: '0xFaf869185383a24F8cb00e27BdA6b63B9905DCb4' }),
  AAPL: stock('AAPL', { robinhood: { address: '0xaF3D76f1834A1d425780943C99Ea8A608f8a93f9', pool: '0x6a4fc50b14F6D390340bd0BD2fcdB1752852a099' }, base: '0xb200000000000000000000C2e324d24d7eEcd1fb', baseFeed: '0x787f13dEa48Db0897CbCDD985de77809D837F988' }),
  SPY: stock('SPY', { robinhood: { address: '0x117cc2133c37B721F49dE2A7a74833232B3B4C0C', pool: '0x13783E80F95DC9Fc10622451a3eE755593F0E666' }, proxy: { market: 'xyz:SP500', ratio: SPY_PER_SP500 } }),
  AMZN: stock('AMZN', { base: '0xb200000000000000000000d9192b6B456483C2E8', baseFeed: '0x06A8E4b3aBB3B7543d8396FB2B763d22820cB295', basePool: '0x532e0f46d1e528507fc9454d5847c231f23bddf6' }),
  // SanDisk's 8-for-1 split: xyz:SNDK's last close before it 753.69 at 01:05 UTC on 2026-11-20 (halted from the evening
  // before), 96.6 at 01:10; SNDKc's uiMultiplier() 8 the same morning, the Aero pool's price unmoved.
  SNDK: stock('SNDK', { base: '0xb200000000000000000000397293Cb8cda9a10c5', baseFeed: '0x388b0dC46C0Fb05A74BeE0994fa5b02c6Fcca2eA', basePool: '0x2836e062a3fe75943a7f4a552e2365b98e414e75', splits: [{ afterMs: Date.UTC(2026, 10, 20, 1, 5), ratio: 8 }] }),
  MSTR: stock('MSTR', { base: '0xb2000000000000000000004884b426556b92883d', baseFeed: '0xB3cE282CD188b35DA0E38D8Bc7d58e33173D202a' }),
  MSFT: stock('MSFT', { base: '0xB200000000000000000000Ab99cFa739E253872B', baseFeed: '0xeB10A6c9aa7E537aEd766C08c35Dae35B321b18c' }),
  // PLTR's Base route (owner 2026-11-23, after "no swap route for PLTRc on Base"): its Aero USDC CL10 pool, the only PLTRc
  // pool with liquidity any adapter's factory knows (the finds, 2026-11-23: TVL $340k, $21.4M traded in 7 days; Uniswap
  // v3's 1 % pool empty).
  PLTR: stock('PLTR', { base: '0xb2000000000000000000007d16372840dF4dAbbe', basePool: '0xa0473ced0cd1bfb857e3e04b5fa4b6af18c5e44d' }),
  AMD: stock('AMD', { base: '0xB2000000000000000000000d8Ce462E99ee7A47B' }),
  // NFLX's Base route (owner 2026-11-20, "can we add a route of this asset"): its Aero USDC CL10 pool, the only NFLXc pool
  // any adapter's factory knows (the finds, 2026-11-19: TVL $248k, $13.2M traded in 7 days).
  NFLX: stock('NFLX', { base: '0xb20000000000000000000058B8c947e44011dFE6', basePool: '0x67ba8dbedc6d7f93f0f5967aa2420715f1edc756' }),
  ORCL: stock('ORCL', { base: '0xb200000000000000000000347AFbA223D7B6b63C' }),
  HIMS: stock('HIMS', { base: '0xB20000000000000000000043a599976181Bcf336' }),
  CRCL: stock('CRCL', { base: '0xB20000000000000000000019f6E7C675b73C2e4D', baseFeed: '0x0231cF2635D1E17bB5c2462cc7504Ba1fBd61f33' }),
  AVGO: stock('AVGO', { base: '0xB200000000000000000000Fc737aeA6196aB5a4c' }),
  TTWO: stock('TTWO', { base: '0xB200000000000000000000f720C26062Bc3067Da' }),
  INTC: stock('INTC', { base: '0xB2000000000000000000004AFF16039bA04bdFBc', baseFeed: '0xAB657C39bac0D5886250D70849e2E3E008F2EECB' }),
  BE: stock('BE', { base: '0xb20000000000000000000016f9dfe862feBA122b' }),
  MRNA: stock('MRNA', { base: '0xB200000000000000000000e215e9B76ecBA02468' }),
  MRVL: stock('MRVL', { base: '0xB200000000000000000000eC3c4c7395Cc609813' }),
  LLY: stock('LLY', { base: '0xB200000000000000000000f1a0F91e34892E4718' }),
  LITE: stock('LITE', { base: '0xB200000000000000000000eDA6C2c6F11E0F838f' }),
  AAOI: stock('AAOI', { base: '0xb200000000000000000000cf36D05963A3E2205c' }),
  WDC: stock('WDC', { base: '0xb2000000000000000000008fde21a1F5c69FeC0b' }),
  // HOOD's Base route (owner 2026-11-26, "i would need a swap route for USDC/HOODc CL10"): its Aero USDC CL10 pool, HOODc's
  // deepest by far of the pools any adapter's factory knows (the finds, 2026-11-26: TVL $235k, $10.1M traded in 7 days;
  // Uniswap v3's 1 % pool $4.9k).
  HOOD: stock('HOOD', { base: '0xb2000000000000000000006F944897540579D3f2', basePool: '0x25b45ff27bd03dafa0c0bf458762ffd0911fa9de' }),
  SKHY: stock('SKHY', { base: '0xb200000000000000000000187f7071D6E321a7d2' }),
} as const satisfies Record<string, Asset>;

export type AssetKey = keyof typeof ASSETS;
export const ASSET_LIST: readonly Asset[] = Object.values(ASSETS);
export const assetOf = (key: string): Asset | undefined => (ASSETS as Record<string, Asset>)[key];

/**
 * What a price of `asset`'s market at `tsMs` is in the share its tokens first stood for: × the ratio of every split
 * before it (registry `splits`). 1 for an asset with none. A price history × this has no split's jump in it.
 */
export const shareFactor = (asset: Pick<Asset, 'splits'> | undefined, tsMs: number): number => (asset?.splits ?? []).reduce((f, s) => (tsMs > s.afterMs ? f * s.ratio : f), 1);
/** The same for a hedge market's price: its own asset's splits (a proxy's index market has none: an ETF's split is not its index's). */
export const marketShareFactor = (market: string, tsMs: number): number => shareFactor(ASSET_LIST.find((a) => a.hedge?.market === market && a.hedge.unitsPerToken === undefined), tsMs);

/** The registered asset of a token address on a chain, or undefined (an unknown token: shown, unpriced, unhedged). */
export function assetByToken(chain: ChainKey, address: string): Asset | undefined {
  const a = address.toLowerCase();
  return ASSET_LIST.find((x) => x.tokens[chain]?.address.toLowerCase() === a);
}
/** The registry's entry of a token on a chain (its decimals and its issuer's facts), or undefined for a token it does not know. */
export const tokenOf = (chain: ChainKey, address: string): AssetToken | undefined => assetByToken(chain, address)?.tokens[chain];
