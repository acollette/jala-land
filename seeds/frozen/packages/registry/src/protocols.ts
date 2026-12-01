/**
 * Each protocol's contracts per chain. An adapter (markets/protocols/src/<id>/) reads only its own entry; nothing else
 * reads this table by protocol name. Carried from the old desk and Caravel, where each was verified on-chain.
 */
import type { ChainKey } from './chains.js';
import type { Address } from './types.js';

/**
 * `feeTiers`: the fee tiers the factory has enabled (feeAmountTickSpacing(fee) ≠ 0, read on Base 2026-11-16 among the
 * usual candidates: 100, 200, 300, 400, 500, 3,000 and 10,000), what a pool discovery looks up a pair at.
 */
export const UNISWAP_V3: Partial<Record<ChainKey, { factory: Address; positionManager: Address; swapRouter02: Address; quoterV2: Address; feeTiers: readonly number[] }>> = {
  base: {
    factory: '0x33128a8fC17869897dcE68Ed026d694621f6FDfD',
    positionManager: '0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1',
    swapRouter02: '0x2626664c2603336E57B271c5C0b26F421741e481',
    quoterV2: '0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a',
    feeTiers: [100, 200, 300, 400, 500, 3_000, 10_000],
  },
  // Uniswap's own list (github.com/Uniswap/contracts deployments/4663.md), each read on Robinhood Chain 2026-11-24 at
  // about block 122,195,800: the position manager, SwapRouter02 and QuoterV2 each answer factory() with the factory.
  // The enabled tiers among the same candidates and 2,500.
  robinhood: {
    factory: '0x1f7d7550B1b028f7571E69A784071F0205FD2EfA',
    positionManager: '0x73991a25C818Bf1f1128dEAaB1492D45638DE0D3',
    swapRouter02: '0xCaf681a66D020601342297493863E78C959E5cb2',
    quoterV2: '0x33e885eD0Ec9bF04EcfB19341582aADCb4c8A9E7',
    feeTiers: [100, 500, 3_000, 10_000],
  },
};

/**
 * Aero on Base: the NEW Aero (launched 2026-10-22), never legacy Aerodrome or its Slipstream contracts. Its
 * concentrated-liquidity pools are keyed by tick spacing and charge a dynamic fee (`pool.fee()` is the fee now). From
 * Aero's own deployment files (github.com/dromos-labs/metadex-slipstream-public deployment-addresses/cl-base.json, and
 * metadex-public for the core), as the old desk filled them on 2026-10-22 (fx-mm packages/core aero-addresses.ts), each
 * re-read on Base 2026-11-16 at about block 58,313,800 (code present; its size in bytes after it):
 * - `clFactory`          CLFactory (9,547): getPool(a, b, int24 tickSpacing), tickSpacings() [1, 10, 50, 100, 150, 200,
 *                        250], 640 pools; every pool's factory(); PoolCreated from block 57,048,468
 * - `positionManager`    NonfungiblePositionManager (24,516): factory() = clFactory; every live pool's nft()
 * - `swapRouter`         SwapRouter (10,060): factory() = clFactory; exactInputSingle with an int24 tickSpacing and a deadline
 * - `metaquoter`         Metaquoter (15,299): quoteExactInputSingleV3(pool, tokenIn, amountIn, limit), the deployment's quoter
 * - `dynamicSwapFeeHook` (15,623): every pool's factory.getPoolSwapHook(pool)
 * - `factoryRegistry` (8,285), `voter` the root Voter (22,914), `leafVoter` (16,985; the CL file's `voter`): the gauges'
 *   side, read by the staking mode (step D)
 * - `aero`               AERO (3,513): symbol() "AERO", the gauges' reward
 */
export const AERO: Partial<Record<ChainKey, {
  clFactory: Address; positionManager: Address; swapRouter: Address; metaquoter: Address; dynamicSwapFeeHook: Address;
  factoryRegistry: Address; voter: Address; leafVoter: Address; aero: Address;
}>> = {
  base: {
    clFactory: '0x9CB220581b91b0C83223012FE69688b92aD07a76',
    positionManager: '0x4857DB576eE0e45F10525eC59527BfD10beeC60b',
    swapRouter: '0x9Ee35Bf1bd69a03c6F0393582030fCe8Bb93D418',
    metaquoter: '0x1dDfeC5058180C207F55BB77D95AcDd0d8227868',
    dynamicSwapFeeHook: '0xC0ed888AfE87ed1AcF01D9f19bB850159e3ce434',
    factoryRegistry: '0x7b2A2c12dC5Ea2a31455952a05031C3E4BB28F3E',
    voter: '0x49d7d4f17Ec56Ef8fA04E464AF5D1A4942CC31e6',
    leafVoter: '0x382409fad8503FbCdbB27A4211551fa03e884078',
    aero: '0x3f5bF3EdAc59d650D8fDf9657a71F2f904A3a4Ee',
  },
};

/**
 * Metric (oracle-priced bin pools) on Robinhood Chain. Each address was re-read on-chain on 2026-11-15 at about block
 * 114,950,000 on https://rpc.mainnet.chain.robinhood.com (code present; the sizes in bytes after each): the factory and
 * the state view are those every stock pool's getImmutables() and the old desk name; isPool(pool) is true for each pool of
 * SEED_POOLS. Carried from the old desk (fx-mm packages/core metric-pools.ts, read there 2026-11-10/12).
 * - `factory`        MetricOmmPoolFactory (21,451): isPool, poolToIdx/idxToPool, poolAdmin (the curator), poolFeeConfig,
 *                    pendingPriceProvider, priceProviderTimelock
 * - `stateView`      MetricOmmPoolStateView (12,906): slot0, binState, binTotalShares, positionBinShares, priceProvider
 * - `liquidityAdder` MetricOmmPoolLiquidityAdder (9,872), the one Metric's API names since 2026-11-08 (the older adder
 *                    0x49a0…4382 is superseded): addLiquidityExactShares, the caller's own position, capped and bounded
 * - `router`         MetricOmmSimpleRouter (15,487): exactInputSingle, the swaps an entry or a sale needs
 * - `quoter`         Metric's quoter (8,276): quoteLiveExactInSingle(pool, sender, zeroForOne, amountIn, priceLimitX64),
 *                    answered with (amountIn, amountOut) at the block (probed 2026-11-15 on SPCX/USDG, both ways)
 * - `velocityGuard`  PriceVelocityGuardExtension (extension3 of every stock pool): the curator sets its limit, and
 *                    switches it off, at any time
 * - `stopLoss`       OracleValueStopLossExtension (extension2 of every stock pool): rejects a swap that takes a bin's
 *                    value a share more than its drawdown under the bin's peak
 *
 * The owner's guards (2026-11-10, the old desk): `curators` the pool admins accepted (Carcosa, the admin of every stock
 * pool), any other is refused (a change of curator is a hard stop); `feeCaps` the fee shares read 2026-11-10 (protocol
 * 15 %, admin 5 % of the spread, no notional fee; read the same 2026-11-15 on the four seed pools), above which an entry
 * is refused; `stopLossMaxDrawdownE6` the loosest StopLoss an entry accepts (owner 2026-11-25, in place of the velocity
 * guard's pinned 0.3 %, which the curator switched off on every stock pool on 2026-11-19 and 11-23): 5 %, as read on the
 * six stock pools on 2026-11-25, each locked for good. `salt`: the desk's own position key in every Metric pool (a
 * position is (owner, salt, bin); nothing on-chain lists an owner's salts, so the desk reads this one).
 */
export const METRIC: Partial<Record<ChainKey, {
  factory: Address; stateView: Address; liquidityAdder: Address; router: Address; quoter: Address; velocityGuard: Address; stopLoss: Address;
  curators: readonly { name: string; address: Address }[];
  feeCaps: { protocolSpreadE6: number; adminSpreadE6: number; protocolNotionalE8: number; adminNotionalE8: number };
  stopLossMaxDrawdownE6: number;
  salt: bigint;
  /** The block of the factory's first pool: its creation logs are read from it (its pools have no lookup by pair). */
  firstPoolBlock: bigint;
}>> = {
  robinhood: {
    factory: '0x2a53833cc95548cf52c7b159110e22D3a9018f32',
    stateView: '0x9BB15FE2B214E37d19A6c59eE7B132e787FdfB2a',
    liquidityAdder: '0xfFc65b3bef0544B2dbFa40dEea02C61F60397958',
    router: '0x02201E6f13c41506c7Bb635d7543F98826229aB7',
    quoter: '0x3B9ea79f482094323d06064E637a7F4528560fcb',
    velocityGuard: '0xEbc53e61078976118E384f110c262A263decB84B',
    stopLoss: '0xE4038fA09f0bB9963068afaF97BE0c045155090D',
    curators: [{ name: 'Carcosa', address: '0x80f0A7d148729CcEdb6cD07FBaAEfC5A16f33D4f' }],
    feeCaps: { protocolSpreadE6: 150_000, adminSpreadE6: 50_000, protocolNotionalE8: 0, adminNotionalE8: 0 },
    stopLossMaxDrawdownE6: 50_000,
    salt: 1n,
    // Read 2026-11-23: no PoolCreated before it (about 900 since, at block 121,681,857).
    firstPoolBlock: 63_865_986n,
  },
};

/**
 * Uniswap v4: one PoolManager holds every pool (a pool is a key's hash, not a contract) and their tokens. Read on Base
 * 2026-11-23 at about block 61,376,000 (Robinhood Chain: below): the PositionManager ("Uniswap v4 Positions NFT"), the StateView, the quoter and
 * the Universal Router each answer poolManager() with the PoolManager below, and the PositionManager's permit2() is
 * Permit2's one address.
 * - `tiers`: the fee and tick spacing pairs a pool discovery looks a pair up at (the usual ones; a pool at another is
 *   found by the PoolManager's creation logs from the day the desk first reads them).
 * - `hooks`: the hooks allowed (owner 2026-11-23: hookless pools only at first, a hook added one at a time once read).
 * - `positionsFrom`: the block the desk's v4 positions are listed from (its PositionManager's transfers to an account
 *   since then: the NFTs are not enumerable). No desk account held a v4 position before it.
 * - `poolPage`: a pool's page by its id (the explorer has none: a pool is not a contract).
 * - `hopPrice`: the router's single swap takes a least price per hop (`minHopPriceX36`, v4-periphery from 2026-03-17,
 *   #516): Robinhood Chain's Universal Router v2.1.2 does, Base's earlier one does not.
 */
export const UNISWAP_V4: Partial<Record<ChainKey, {
  poolManager: Address; positionManager: Address; stateView: Address; quoter: Address; universalRouter: Address; permit2: Address;
  tiers: readonly { fee: number; tickSpacing: number }[]; hooks: readonly Address[]; positionsFrom: bigint; poolPage: string; hopPrice: boolean;
}>> = {
  base: {
    poolManager: '0x498581fF718922c3f8e6A244956aF099B2652b2b',
    positionManager: '0x7C5f5A4bBd8fD63184577525326123B519429bDc',
    stateView: '0xA3c0c9b65baD0b08107Aa264b0f3dB444b867A71',
    quoter: '0x0d5e0F971ED27FBfF6c2837bf31316121532048D',
    universalRouter: '0x6fF5693b99212Da76ad316178A184AB56D299b43',
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    tiers: [{ fee: 100, tickSpacing: 1 }, { fee: 500, tickSpacing: 10 }, { fee: 3_000, tickSpacing: 60 }, { fee: 10_000, tickSpacing: 200 }],
    hooks: [],
    positionsFrom: 61_376_000n,
    poolPage: 'https://app.uniswap.org/explore/pools/base/',
    hopPrice: false,
  },
  // Uniswap's own list (github.com/Uniswap/contracts deployments/4663.md; the router from universal-router
  // deploy-addresses/robinhood.json, v2.1.2), each read on Robinhood Chain 2026-11-23 at about block 121,701,000: the
  // PositionManager ("Uniswap v4 Positions NFT", Permit2's one address), the StateView, the quoter and the router each
  // answer poolManager() with the PoolManager.
  robinhood: {
    poolManager: '0x8366a39CC670B4001A1121B8F6A443A643e40951',
    positionManager: '0x58daec3116aae6D93017bAAea7749052E8a04fA7',
    stateView: '0xF3334192D15450CdD385c8B70e03f9A6bD9E673b',
    quoter: '0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94',
    universalRouter: '0x204FAca1764B154221e35c0d20aBb3c525710498',
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    tiers: [{ fee: 100, tickSpacing: 1 }, { fee: 500, tickSpacing: 10 }, { fee: 3_000, tickSpacing: 60 }, { fee: 10_000, tickSpacing: 200 }],
    hooks: [],
    positionsFrom: 121_701_000n,
    poolPage: 'https://app.uniswap.org/explore/pools/robinhood/',
    hopPrice: true,
  },
};

/**
 * Aave v3 on Base, for the lending desk (lending/protocols/src/aave-v3/). Read on Base 2026-11-22 at block 60,794,576:
 * the addresses provider (its market "Aave V3 BASE Market") names the pool and the data provider below; the pool is at
 * revision 12 and lists 15 reserves, USDC, EURC, GHO and syrupUSDC among them.
 */
export const AAVE_V3: Partial<Record<ChainKey, { addressesProvider: Address; pool: Address; dataProvider: Address }>> = {
  base: {
    addressesProvider: '0xe20fCBdBfFC4Dd138cE8b2E6FBb6CB49777ad64D',
    pool: '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5',
    dataProvider: '0x0F43731EB8d45A581f4a36DD74F5f358bc90C73A',
  },
};

/**
 * Morpho on Base, for the lending desk (lending/protocols/src/morpho/). Read on Base 2026-11-22 at block 60,794,576
 * (code present; the sizes in bytes after each):
 * - `morpho`           the Morpho contract every market lives in (15,623)
 * - `vaultFactories`   the MetaMorpho factories, 1.0 (23,911) then 1.1 (24,482): MORPHO() = `morpho`, and isMetaMorpho
 *                      is true for the vaults they made (Steakhouse USDC and Gauntlet USDC Prime from 1.0, Spark USDC
 *                      Vault from 1.1). Morpho's newer vaults (V2) have another factory: not listed yet
 * - `adaptiveCurveIrm` the rate model (2,323): MORPHO() = `morpho`, enabled in it (isIrmEnabled)
 * On Ethereum, read 2026-11-25: the same Morpho contract (15,623), the same two factories (23,911, 24,482), its own rate
 * model (2,717), and `bundler`, Morpho's Bundler3 (1,547) and its GeneralAdapter1 (17,575; BUNDLER3() and MORPHO() the
 * two above): what a loop is built and unwound with in one transaction (owner 2026-11-22, "the protocol's own bundler").
 * The adapter acts for the account that sends the bundle only, once that account has authorised it on Morpho.
 */
export const MORPHO: Partial<Record<ChainKey, { morpho: Address; vaultFactories: readonly Address[]; adaptiveCurveIrm: Address; bundler?: { bundler3: Address; adapter: Address } }>> = {
  ethereum: {
    morpho: '0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb',
    vaultFactories: ['0xA9c3D3a366466Fa809d1Ae982Fb2c46E5fC41101', '0x1897A8997241C1cD4bD0698647e4EB7213535c24'],
    adaptiveCurveIrm: '0x870aC11D48B15DB9a138Cf899d20F13F79Ba00BC',
    bundler: { bundler3: '0x6566194141eefa99Af43Bb5Aa71460Ca2Dc90245', adapter: '0x4A6c312ec70E8747a587EE860a0353cd42Be0aE0' },
  },
  base: {
    morpho: '0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb',
    vaultFactories: ['0xA9c3D3a366466Fa809d1Ae982Fb2c46E5fC41101', '0xFf62A7c278C62eD665133147129245053Bbf5918'],
    adaptiveCurveIrm: '0x46415998764C29aB2a25CbeA6254146D50D22687',
  },
};

/**
 * Arcadia (lending v2), for the lending desk (lending/protocols/src/arcadia/): its lending pools of dollars. A lender
 * supplies to a pool through the pool's tranche (an ERC-4626 share whose deposit the pool itself pulls, so the approval
 * goes to the pool); the tranche is what the owner pastes. Addresses from docs.arcadia.finance (contract addresses,
 * creditors), each read on its chain 2026-11-24 (code present; sizes in bytes after each):
 * - base       the USDC pool (23,672): asset() USDC. Its senior tranche 0xEFE32813dBA3A783059d50e5358b9e3661218daD
 *              (8,811) names it as LENDING_POOL() and is paid 85 % of the interest the pool's borrowers pay
 * - robinhood  the USDG pool (23,855): asset() USDG. Its senior tranche 0xA5e1E1F92A244f192943899EB5810E2bAB372ea4
 *              (8,787), LENDING_POOL() the pool, 85 % of the interest
 * Both pools' owner() is Arcadia's 3-of-6 Safe 0xb4d72B1c91e640e4ED7d7397F3244De4D8ACc50B, which is also owner() of
 * Arcadia's Factory, Registry and Liquidator on both chains (the same addresses on every chain). Arcadia's WETH and
 * cbBTC pools are not listed: the desk lends dollars and euros only.
 */
export const ARCADIA: Partial<Record<ChainKey, { pools: readonly Address[] }>> = {
  base: { pools: ['0x3ec4a293Fb906DD2Cd440c20dECB250DeF141dF1'] },
  robinhood: { pools: ['0xf37c0C5996503Fdd2b5CCCE36E659cD30393AE59'] },
};

/**
 * Pendle (v2), for the lending desk (lending/protocols/src/pendle/): a principal token (PT) bought below par and worth
 * one unit of its SY's asset at maturity. A market is one of Pendle's markets, the address the owner pastes,
 * recognised when one of these factories says it made it (isValidMarket). From Pendle's deployments file
 * (github.com/pendle-finance/pendle-core-v2-public deployments/1-core.json), each read on Ethereum 2026-11-24 (code
 * present): the router (Router V4) and its owner(), Pendle's 3-of-5 Safe 0x8119EC16F0573B7dAc7C0CB94EB504FB32456ee1,
 * which also owns the oracle and the first market factories; the newer two are owned by Pendle's governance proxy
 * 0x2aD631F72fB16d91c4953A7f4260A97C2fE2f31e, owner() too of every SY read. The static router answers what a trade
 * would give (no state changed). The oracle gives a PT's price in its asset, averaged over a window, from the market's
 * own observations. Every live dollar market read that day was made by the V6 factory.
 */
export const PENDLE: Partial<Record<ChainKey, { router: Address; routerStatic: Address; oracle: Address; marketFactories: readonly Address[] }>> = {
  ethereum: {
    router: '0x888888888889758F76e7103c6CbF23ABbF58F946',
    routerStatic: '0x263833d47eA3fA4a30f269323aba6a107f9eB14C',
    oracle: '0x5542be50420E88dd7D5B4a3D488FA6ED82F6DAc2',
    marketFactories: [
      '0x27b1dAcd74688aF24a64BD3C9C1B143118740784', '0x1A6fCc85557BC4fB7B534ed835a03EF056552D52', '0x3d75Bd20C983edb5fD218A1b7e0024F1056c7A2F',
      '0x6fcf753f2C67b83f7B09746Bbc4FA0047b35D050', '0x6d247b1c044fA1E22e6B04fA9F71Baf99EB29A9f',
    ],
  },
};
