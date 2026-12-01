/**
 * The one place the judge reaches the frozen copy of the desks' code (seeds/frozen, made by `sh seeds/copy.sh frozen`
 * from mm-new and never edited): the registry of chains, assets, price sources and protocol contracts; @mm/chain's
 * clients, balances, prices and logs; the desks' return maths (packages/nav returns.ts); the concentrated-liquidity
 * maths (markets/math cl.ts). Nothing else under src/ imports seeds/frozen or @mm/*.
 */
export { AAVE_V3, ASSET_LIST, CHAINS, UNISWAP_V3, UNISWAP_V4, assetByToken, assetOf, isChainKey, type Asset, type ChainKey, type PriceSource } from '@mm/registry';
export { balanceOf, logsInRange, makeClients, readPrices, scaledPerToken, toUnits, tokenPrices, type Clients, type Price } from '@mm/chain';
export { dayReturn } from '../../seeds/frozen/packages/nav/src/returns.js';
export { amountsForLiquidity, sqrtRatioAtTick } from '../../seeds/frozen/markets/math/src/cl.js';
