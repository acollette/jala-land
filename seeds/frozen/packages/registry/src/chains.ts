/**
 * The chains the desk can read and sign on. To add one: one entry here, nothing else. Everything that needs a chain
 * (clients, the front's wallet config, explorers, gas) reads this table.
 */
import type { Address } from './types.js';

export interface Chain {
  /** The key used everywhere (pool ids, URLs, the database). */
  key: string;
  id: number;
  name: string;
  /** Public endpoints, tried in order. A Node service prefers `RPC_<id>` from its environment (see @mm/chain). */
  rpcs: readonly string[];
  explorer: string;
  /** The token gas is paid in. `asset`: the registry asset whose price values it (WETH's for ETH). */
  gas: { symbol: string; decimals: number; asset: string };
  /** The asset (assets.ts key) the desk holds as cash on this chain. */
  cash: string;
  multicall3: Address;
  /** GeckoTerminal's name for the chain (display volume only). Absent: no volume shown. */
  geckoterminal?: string;
  /** The widest block range one eth_getLogs may ask of the public endpoints (absent: 10,000, the common cap). */
  logRange?: number;
  /** The policy registry B20 tokens consult (a precompile), on a chain that has them (assets.ts `policy: 'b20'`). */
  b20PolicyRegistry?: Address;
  /**
   * The desk keeps its Safe here (desk.ts): what the desk holds on this chain may be held by the Ledger's address or by
   * the Safe it owns, read as one; and the Safe 1.4.1 contracts it is made from. Absent: the Ledger's address alone
   * (owner 2026-11-21: the Safe on every chain the desk holds positions on; Arbitrum, the way to the hedge venue, stays
   * on the Ledger's address: the venue credits a deposit to the address that sent it, and a Safe cannot sign there).
   * The Safe is at the same address on each (the same factory, set-up and salt).
   */
  safe?: SafeContracts;
  /**
   * The bot's role on the desk's Safe can be set here (step 8: automatic re-centring; @mm/chain roles.ts): the Zodiac
   * Roles module's contracts and those the set-up uses. Absent: positions here are re-centred by the Ledger alone.
   */
  roles?: RolesContracts;
}

/**
 * Zodiac Roles v2 and what the role's set-up uses, each read on Base on 2026-11-23: the Roles mastercopy (Sourcify
 * "match" on 8453: contracts/Roles.sol, solc 0.8.21; 24,401 bytes), Zodiac's ModuleProxyFactory (Sourcify: a minimal
 * proxy by CREATE2 of keccak256(keccak256(initializer), saltNonce); 2,046 bytes), Safe 1.4.1's MultiSendCallOnly (Safe's
 * canonical address, Sourcify "MultiSendCallOnly"; 410 bytes) for the Safe's one set-up transaction, and the
 * deterministic CREATE2 deployer (Arachnid's, the same on every chain) that puts each pool's price guard at an address
 * fixed by its code and the pool.
 */
export interface RolesContracts { mastercopy: Address; moduleFactory: Address; multiSendCallOnly: Address; create2Deployer: Address }
const ROLES_V2: RolesContracts = {
  mastercopy: '0x9646fDAD06d3e24444381f44362a3B0eB343D337',
  moduleFactory: '0x000000000000aDdB49795b0f9bA5BC298cDda236',
  multiSendCallOnly: '0x9641d764fc13c8B624c04430C7356C1C7C8102e2',
  create2Deployer: '0x4e59b44847b379578588920ca78fbf26c0b4956c',
};

/**
 * Safe 1.4.1's canonical contracts, the same address on every chain that has them: from Safe's own deployment list
 * (github.com/safe-global/safe-deployments src/assets/v1.4.1, read 2026-11-21: safe_l2, safe_proxy_factory,
 * compatibility_fallback_handler, each "canonical" on 8453, 4663 and 42161), and each with code on Base, Robinhood Chain
 * and Arbitrum (eth_getCode 2026-11-20: 24,421, 3,054 and 5,637 bytes). The L2 singleton emits an event per execution.
 */
export interface SafeContracts { singletonL2: Address; proxyFactory: Address; fallbackHandler: Address }
const SAFE_1_4_1: SafeContracts = {
  singletonL2: '0x29fcB43b46531BcA003ddC8FCB67FFE91900C762',
  proxyFactory: '0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67',
  fallbackHandler: '0xfd0732Dc9E303f09fCEf3a7388Ad10A83459Ec99',
};

const MULTICALL3: Address = '0xcA11bde05977b3631167028862bE2a173976CA11';

export const CHAINS = {
  base: {
    key: 'base', id: 8453, name: 'Base',
    rpcs: ['https://base-rpc.publicnode.com', 'https://mainnet.base.org'],
    explorer: 'https://basescan.org', gas: { symbol: 'ETH', decimals: 18, asset: 'WETH' }, cash: 'USDC', multicall3: MULTICALL3, geckoterminal: 'base',
    // base-std StdPrecompiles.POLICY_REGISTRY_ADDRESS; on Base it answers policyExists(5) and isAuthorized (read 2026-11-16).
    b20PolicyRegistry: '0x8453000000000000000000000000000000000002',
    // A block every 0.2 s (432,000 a day, measured 2026-11-16 over the last 3M blocks): the first endpoint answers 50,000
    // blocks with a topic list and refuses 100,000; it keeps about 7.3M blocks of logs and of state (17 days at 0.2 s).
    // A refused span is halved (@mm/chain logs.ts).
    logRange: 50_000,
    safe: SAFE_1_4_1,
    roles: ROLES_V2,
  },
  // An Arbitrum Orbit chain. Its own endpoint keeps no past state; drpc's answered back to its first blocks on 2026-11-24
  // (Caravel had found none, 2026-10-30), so a past read falls through to it.
  robinhood: {
    key: 'robinhood', id: 4663, name: 'Robinhood Chain',
    rpcs: ['https://rpc.mainnet.chain.robinhood.com', 'https://robinhood.drpc.org'],
    explorer: 'https://robinhoodchain.blockscout.com', gas: { symbol: 'ETH', decimals: 18, asset: 'WETH' }, cash: 'USDG', multicall3: MULTICALL3,
    // GeckoTerminal's network "robinhood" (its list, 2026-11-24): the daily volumes of Uniswap v3 and Metric pools answered.
    geckoterminal: 'robinhood',
    // Logs are kept far back: 100,000 blocks (about 3 hours) with a topic list answered on 2026-11-15; the old desk found 1M refused.
    logRange: 100_000,
    safe: SAFE_1_4_1,
  },
  // Jala Lending's Pendle markets (owner 2026-11-24). Read 2026-11-24: the first endpoint keeps under 1,000 blocks of
  // state (older: refused); drpc's answered a year back (2.6M blocks), so a past read falls through to it.
  ethereum: {
    key: 'ethereum', id: 1, name: 'Ethereum',
    rpcs: ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org'],
    explorer: 'https://etherscan.io', gas: { symbol: 'ETH', decimals: 18, asset: 'WETH' }, cash: 'USDC', multicall3: MULTICALL3,
  },
  // Only the way to Hyperliquid (its bridge lives here).
  arbitrum: {
    key: 'arbitrum', id: 42161, name: 'Arbitrum',
    // Arbitrum's own endpoint first: publicnode's refuses a transaction's receipt since 2026-11-27 (HTTP 403, "archive
    // requests require a personal token", even for one just mined), which every send and every recorded hop reads.
    rpcs: ['https://arb1.arbitrum.io/rpc', 'https://arbitrum-one-rpc.publicnode.com'],
    explorer: 'https://arbiscan.io', gas: { symbol: 'ETH', decimals: 18, asset: 'WETH' }, cash: 'USDC', multicall3: MULTICALL3,
  },
} as const satisfies Record<string, Chain>;

export type ChainKey = keyof typeof CHAINS;
export const CHAIN_KEYS = Object.keys(CHAINS) as ChainKey[];
export const isChainKey = (k: string): k is ChainKey => Object.hasOwn(CHAINS, k);
export const chainOf = (key: ChainKey): Chain => CHAINS[key];
export const chainById = (id: number): Chain | undefined => Object.values(CHAINS).find((c) => c.id === id);
