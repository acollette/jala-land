/**
 * What the service needs from one chain, and its only real implementation, over an RPC URL. The service is written
 * against the interface, so its tests run without a network.
 */
import { createClient, defineChain, http, type Address, type Hex, type LocalAccount } from 'viem';
import { estimateGas, getChainId, getCode, sendTransaction, waitForTransactionReceipt } from 'viem/actions';
import { brief } from './errors.js';
import type { Call } from './policy.js';
import { trace, type Trace } from './trace.js';

export interface Receipt { status: 'success' | 'reverted'; block: bigint }

export interface ChainClient {
  /** Never throws: what cannot be simulated is a refusal. */
  simulate(from: Address, call: Call): Promise<Trace>;
  /** The code at an address; undefined when there is none. Throws when it cannot be read: unread is not empty. */
  code(address: Address): Promise<Hex | undefined>;
  estimateGas(from: Address, call: Call): Promise<bigint>;
  /** Signs with the account and sends. The nonce and the fees are the node's; the gas limit is the one given. */
  send(account: LocalAccount, call: Call, gas: bigint): Promise<Hex>;
  wait(hash: Hex): Promise<Receipt>;
}

export function rpcChain(o: { id: number; name: string; rpcUrl: string; receiptTimeoutMs: number; pollMs?: number }): ChainClient {
  const chain = defineChain({
    id: o.id,
    name: o.name,
    // Only the id matters here: nothing is shown in units.
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [o.rpcUrl] } },
  });
  const client = createClient({ chain, transport: http(o.rpcUrl), ...(o.pollMs === undefined ? {} : { pollingInterval: o.pollMs }) });

  // A URL of another chain would have the signer judge a call on a state it will not be sent to. Asked once.
  let right: Promise<void> | undefined;
  const rightChain = () => {
    right ??= getChainId(client).then((id) => {
      if (id !== o.id) throw new Error(`the RPC of chain ${o.id} answers for chain ${id}`);
    });
    right.catch(() => (right = undefined));
    return right;
  };

  return {
    async simulate(from, call) {
      try {
        await rightChain();
      } catch (e) {
        return { ok: false, reason: `the call cannot be simulated: ${brief(e)}` };
      }
      return trace(client, from, call);
    },
    async code(address) {
      await rightChain();
      return getCode(client, { address });
    },
    estimateGas: (from, call) => estimateGas(client, { account: from, to: call.to, data: call.data, value: call.value }),
    // viem checks once more that the node is on `chain` before it signs for it.
    send: (account, call, gas) => sendTransaction(client, { account, chain, to: call.to, data: call.data, value: call.value, gas }),
    async wait(hash) {
      const receipt = await waitForTransactionReceipt(client, { hash, timeout: o.receiptTimeoutMs });
      return { status: receipt.status, block: receipt.blockNumber };
    },
  };
}
